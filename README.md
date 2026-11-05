# Fly Together frontend

Plain HTML, CSS, and JavaScript. Vite serves and bundles the browser modules; no UI framework is used.

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. The development server proxies the API, media, and `/ws` to `http://localhost:3001`.

For a separate deployment, set the Go API origin while building and host `dist/` on a static server:

```bash
VITE_API_URL=https://api.example.com npm run build
```

See `.env.example` for the setting. The API origin must be reachable from users' browsers.
