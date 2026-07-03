# Déploiement du Backend Node.js sur Render

## Étape 1 : Préparer le code

1. Ouvre https://render.com et crée un compte (gratuit)
2. Clique sur **"New +"** → **"Web Service"**
3. Connecte GitHub ou choisis **"Upload from folder"**

## Étape 2 : Déploiement

1. Sélectionne le dossier `server/` de ce projet
2. Configure :
   - **Name** : `parapharmacie-backend`
   - **Runtime** : `Node`
   - **Build Command** : `npm install`
   - **Start Command** : `npm start`
3. Ajoute les variables d'environnement :

| Variable | Valeur |
|----------|--------|
| `SUPABASE_URL` | `https://jvyvilqdnbjavxbwysdb.supabase.co` |
| `SUPABASE_SERVICE_KEY` | `ta_clé_service_role_supabase` |
| `CORS_ORIGIN` | `*` |

4. Clique sur **"Create Web Service"**

## Étape 3 : Récupérer l'URL

Une fois déployé, Render te donne une URL du style :
```
https://parapharmacie-backend.onrender.com
```

## Étape 4 : Activer sur ton site

**Méthode simple :** Ouvre la console navigateur (F12) sur ton site et tape :

```javascript
localStorage.setItem('backend_url', 'https://parapharmacie-backend.onrender.com')
location.reload()
```

**Méthode permanente :** Modifie `admin.html` et `index.html` en ajoutant avant `app.js` :

```html
<script>
  localStorage.setItem('backend_url', 'https://parapharmacie-backend.onrender.com');
</script>
```

## Pour revenir au mode direct Supabase

```javascript
localStorage.removeItem('backend_url')
location.reload()
```

## Obtenir la clé service_role Supabase

1. Dashboard Supabase → Settings → API
2. Section `service_role` (attention : ne pas confondre avec `anon public`)
3. Copie la clé `service_role` (commence par `eyJ...`)
