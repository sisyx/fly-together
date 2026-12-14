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

## Docker Compose

From this directory, start the frontend and sibling Go API together:

```bash
docker compose up --build -d
```

Open `http://localhost:3000`. Set `WEB_PORT` to change the host port, for example `WEB_PORT=8080 docker compose up --build -d`. Nginx serves the built frontend and forwards API, media, upload, and WebSocket requests to the Go service. The browser uses the same origin for all requests, so leave `VITE_API_URL` unset for this deployment.

The API stores data in `../fly-together-server`. Its existing `uploads/`, `covers/`, and `saved-tracks.json` are available in the container and remain on the host after containers are removed. The Compose build requires both repositories to be siblings with these directory names.
