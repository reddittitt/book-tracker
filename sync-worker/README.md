# Bookbumps sync Worker

This folder holds the optional private sync backend. The Bookbumps site itself stays a static GitHub Pages app and works fully without this Worker.

The Worker stores only encrypted vault blobs. Pairing keys are created in the browser and never committed to this repo.

## What you need in Cloudflare

1. A Cloudflare account that already has the `bookbumps.com` zone.
2. Workers enabled. SQLite-backed Durable Objects are used for each vault.
3. Node.js 20+ locally, then:

```bash
cd sync-worker
npm install
npx wrangler login
npx wrangler deploy
```

4. After deploy, Wrangler prints a `*.workers.dev` URL. Put that URL in Bookbumps → More → Sync server URL.

5. Optional custom domain: in the Cloudflare dashboard, add `sync.bookbumps.com` as a Worker custom domain for `bookbumps-sync`. No GitHub Pages DNS change is required. Keep the existing apex `A` records and `www` CNAME pointed at GitHub Pages.

6. If you use a custom domain, it is already covered by the default origin allowlist only for the website origin (`https://bookbumps.com`). The Worker URL itself does not need to be a website origin.

## Local backend

```bash
cd sync-worker
npm install
npx wrangler dev --port 8787
```

From the repo root:

```bash
npm run test:sync
```

## Protections

- CORS and origin checks for `https://bookbumps.com`, `https://www.bookbumps.com`, and local preview ports
- 512 KB request limit
- Per-IP rate limit of 60 requests per minute
- Vault auth via a token derived on the device
- Revision checks so two devices merge instead of silently overwriting
- Blank uploads cannot replace a non-empty vault
- `DELETE /v1/vaults/:id` removes the stored copy

No password or API secret is stored in this repository.
