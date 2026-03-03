# news-website-demo

Vite + React frontend (`/client`) with a lightweight checkout simulation backend for SDK testing.

## Local Development

Install dependencies:

```bash
pnpm install
```

Run frontend + backend together:

```bash
pnpm dev:all
```

Or run each one separately:

```bash
pnpm dev:client
pnpm dev:server
```

Local URLs:

- Frontend: `http://localhost:3000`
- Simulation API: `http://localhost:4242`

In local dev, Vite proxies `/api/*` to `http://localhost:4242`.

## Simulation API

Endpoints:

- `POST /api/checkout/start`
  - Response: `{ checkoutId, amount, currency, status: "created", nextUrl }`
- `POST /api/checkout/confirm`
  - Request: `{ checkoutId, cardToken?, simulate3ds? }`
  - Response: `{ status: "paid" | "failed" | "requires_3ds", redirectUrl? }`
- `POST /api/events`
  - Stores SDK/debug event payloads in memory
- `GET /api/events`
  - Returns stored events (latest first)

Environment variables:

- `CORS_ORIGINS` (default: `http://localhost:3000`)
- `CHECKOUT_FAILURE_RATE` (default: `0.1`)
- `CHECKOUT_DELAY_MS` (default: `250`)
- `REQUIRE_3DS_RATE` (default: `0.3`)
- `VITE_BACKEND_BASE_URL` (default: empty string, same-origin)

## Vercel Deployment

`vercel.json` is configured to:

- Build with `pnpm run build`
- Use `dist/public` as output directory
- Keep `/api/*` on serverless functions
- Rewrite non-API SPA routes to `/index.html`

For production simulation behavior, set Vercel env vars as needed:

- `CORS_ORIGINS`
- `CHECKOUT_FAILURE_RATE`
- `CHECKOUT_DELAY_MS`
- `REQUIRE_3DS_RATE`

## GitHub Pages Deployment

Vite base path is automatic:

- `GITHUB_PAGES=true` => base `/news-website-demo/`
- otherwise => base `/`

Workflow file: `.github/workflows/pages.yml`

- Installs with `pnpm`
- Builds with `GITHUB_PAGES=true`
- Uploads `dist/public`
- Deploys via `actions/deploy-pages`

Published URL format:

- `https://<github-user>.github.io/news-website-demo/`

Note: GitHub Pages is static hosting. To use checkout/event APIs from Pages, point `VITE_BACKEND_BASE_URL` to a deployed backend (for example your Vercel URL).
