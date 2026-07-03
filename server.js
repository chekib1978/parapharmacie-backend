const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://jvyvilqdnbjavxbwysdb.supabase.co').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const SUPABASE_REST = `${SUPABASE_URL}/rest/v1`;

const corsOrigin = process.env.CORS_ORIGIN || '*';
app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '10mb' }));

const supabaseHeaders = {
  'apikey': SUPABASE_KEY,
  'Authorization': `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
};

const TTL = {
  default: 10 * 1000,
  long: 120 * 1000,
  medium: 600 * 1000,
};

const MEDIUM_TTL_TABLES = /web_orders|web_order_items|sales|sale_items|purchases|purchase_items|products|customers|stock_operations/;
const LONG_TTL_TABLES = /company_settings|web_categories|backoffice_users|mutuelles|suppliers/;

const INVALIDATION_CASCADE = {
  web_orders: ['web_orders', 'web_order_items'],
  web_order_items: ['web_orders', 'web_order_items'],
  sales: ['sales', 'sale_items'],
  sale_items: ['sales', 'sale_items'],
  purchases: ['purchases', 'purchase_items'],
  purchase_items: ['purchases', 'purchase_items'],
  products: ['products'],
  customers: ['customers'],
  customer_payments: ['customer_payments', 'customers'],
  stock_operations: ['stock_operations'],
  fridge_sales: ['fridge_sales'],
  supplier_returns: ['supplier_returns', 'supplier_return_items'],
  supplier_return_items: ['supplier_returns', 'supplier_return_items'],
  mutuelle_bordereaux: ['mutuelle_bordereaux', 'mutuelle_bordereau_lignes', 'customers'],
  mutuelle_bordereau_lignes: ['mutuelle_bordereaux', 'mutuelle_bordereau_lignes', 'customers'],
};

const cache = new Map();
const stats = { hits: 0, misses: 0, invalidated: 0, cached: 0 };
const MAX_CACHE_SIZE = 50 * 1024 * 1024;
let cacheSize = 0;

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of cache) {
    if (now > entry.expiry) {
      cacheSize -= entry.size;
      cache.delete(key);
    }
  }
}, 60 * 1000);

function getCacheTTL(url) {
  const pathname = url.replace(SUPABASE_REST, '');
  if (LONG_TTL_TABLES.test(pathname)) return TTL.long;
  if (MEDIUM_TTL_TABLES.test(pathname)) return TTL.medium;
  return TTL.default;
}

function getTableFromUrl(url) {
  const path = url.replace(SUPABASE_REST, '').split('?')[0].replace(/^\//, '');
  return path.split('/')[0];
}

function invalidateTable(tableName) {
  const tables = INVALIDATION_CASCADE[tableName] || [tableName];
  for (const [key, entry] of cache) {
    if (tables.some(t => entry.table === t)) {
      cacheSize -= entry.size;
      cache.delete(key);
    }
  }
  stats.invalidated += tables.length;
}

function parseTableFromBody(body) {
  if (!body) return null;
  const url = body?.url || '';
  return getTableFromUrl(url);
}

function buildUrl(path) {
  return `${SUPABASE_REST}${path}`;
}

async function proxyFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...supabaseHeaders, ...options.headers },
  });
  const body = response.status === 204 ? null : await response.json();
  return { status: response.status, body };
}

app.all('/rest/v1/*', async (req, res) => {
  try {
    const path = req.path.replace('/rest/v1', '') + (req._parsedUrl.search || '');
    const url = buildUrl(path);
    const isWrite = !['GET', 'HEAD'].includes(req.method);

    if (isWrite) {
      const table = getTableFromUrl(url);
      const fetchOptions = { method: req.method, body: JSON.stringify(req.body) };
      const result = await proxyFetch(url, fetchOptions);
      invalidateTable(table);
      return res.status(result.status).json(result.body);
    }

    const cacheKey = url;
    const cached = cache.get(cacheKey);
    if (cached && Date.now() < cached.expiry) {
      stats.hits++;
      return res.set('X-Cache', 'HIT').json(cached.body);
    }

    stats.misses++;
    const result = await proxyFetch(url, { method: req.method });
    if (result.status === 200 && result.body !== null) {
      const bodyStr = JSON.stringify(result.body);
      const size = Buffer.byteLength(bodyStr, 'utf8');
      const table = getTableFromUrl(url);
      const ttl = getCacheTTL(url);

      if (size < 500 * 1024) {
        while (cacheSize + size > MAX_CACHE_SIZE && cache.size > 0) {
          const oldest = cache.entries().next().value;
          if (oldest) {
            cacheSize -= oldest[1].size;
            cache.delete(oldest[0]);
          } else break;
        }
        cache.set(cacheKey, { body: result.body, size, table, expiry: Date.now() + ttl });
        cacheSize += size;
        stats.cached++;
      }
    }
    res.set('X-Cache', 'MISS').status(result.status).json(result.body);
  } catch (err) {
    console.error('Proxy error:', err.message);
    res.status(502).json({ error: 'Upstream request failed', detail: err.message });
  }
});

app.post('/rest/v1/rpc/:functionName', async (req, res) => {
  try {
    const { functionName } = req.params;
    const isRead = functionName.startsWith('get_');
    const cacheKey = `rpc:${functionName}:${JSON.stringify(req.body)}`;

    if (isRead) {
      const cached = cache.get(cacheKey);
      if (cached && Date.now() < cached.expiry) {
        stats.hits++;
        return res.set('X-Cache', 'HIT').json(cached.body);
      }
      stats.misses++;
    }

    const url = `${SUPABASE_URL}/rest/v1/rpc/${functionName}`;
    const result = await proxyFetch(url, { method: 'POST', body: JSON.stringify(req.body || {}) });

    if (isRead && result.status === 200 && result.body !== null) {
      const size = Buffer.byteLength(JSON.stringify(result.body), 'utf8');
      if (size < 500 * 1024) {
        cache.set(cacheKey, { body: result.body, size, table: 'rpc', expiry: Date.now() + TTL.medium });
        cacheSize += size;
        stats.cached++;
      }
    }

    res.set('X-Cache', 'MISS').status(result.status).json(result.body);
  } catch (err) {
    console.error('RPC error:', err.message);
    res.status(502).json({ error: 'RPC call failed', detail: err.message });
  }
});

app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    name: 'parapharmacie-backend',
    version: '1.0.0',
    cache: {
      entries: cache.size,
      sizeKB: Math.round(cacheSize / 1024),
      maxKB: Math.round(MAX_CACHE_SIZE / 1024),
    },
    stats,
  });
});

app.get('/admin/cache/flush', (req, res) => {
  const auth = req.headers['x-admin-key'];
  if (auth !== process.env.ADMIN_KEY && auth !== 'flush') {
    return res.status(401).json({ error: 'unauthorized' });
  }
  cache.clear();
  cacheSize = 0;
  stats.hits = 0;
  stats.misses = 0;
  stats.invalidated = 0;
  stats.cached = 0;
  res.json({ flushed: true, entries: 0 });
});

app.listen(PORT, () => {
  console.log(`Backend démarré sur le port ${PORT}`);
  if (!SUPABASE_KEY) console.warn('ATTENTION: SUPABASE_SERVICE_KEY non défini !');
});
