# Checkout Simulation Dev Setup

## Run locally

```bash
pnpm install
pnpm dev:server
pnpm dev
```

Or run both together:

```bash
pnpm dev:all
```

Then open:

- http://localhost:3000/checkout/start

## Default backend simulation env vars

- `PORT=4242`
- `CHECKOUT_FAILURE_RATE=0.1`
- `CHECKOUT_DELAY_MS=250`
- `REQUIRE_3DS_RATE=0.3`
- `BASE_URL=http://localhost:4242`
- `CORS_ORIGINS=http://localhost:3000`
# news-website-demo
