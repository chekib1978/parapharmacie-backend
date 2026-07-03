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

function buildUrl(path) {
  return `${SUPABASE_REST}${path}`;
}

async function proxyFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...supabaseHeaders, ...options.headers },
  });
  const body = response.status === 204 ? null : await response.json();
  return { status: response.status, body, headers: Object.fromEntries(response.headers) };
}

app.all('/rest/v1/*', async (req, res) => {
  try {
    const path = req.path.replace('/rest/v1', '') + (req._parsedUrl.search || '');
    const url = buildUrl(path);

    const fetchOptions = { method: req.method };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      fetchOptions.body = JSON.stringify(req.body);
    }

    const result = await proxyFetch(url, fetchOptions);
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('Proxy error:', err.message);
    res.status(502).json({ error: 'Upstream request failed', detail: err.message });
  }
});

app.post('/rest/v1/rpc/:functionName', async (req, res) => {
  try {
    const { functionName } = req.params;
    const url = `${SUPABASE_URL}/rest/v1/rpc/${functionName}`;
    const result = await proxyFetch(url, { method: 'POST', body: JSON.stringify(req.body || {}) });
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error('RPC error:', err.message);
    res.status(502).json({ error: 'RPC call failed', detail: err.message });
  }
});

app.get('/', (req, res) => {
  res.json({ status: 'ok', name: 'parapharmacie-backend', version: '1.0.0' });
});

app.listen(PORT, () => {
  console.log(`Backend démarré sur le port ${PORT}`);
  if (!SUPABASE_KEY) console.warn('ATTENTION: SUPABASE_SERVICE_KEY non défini !');
});
