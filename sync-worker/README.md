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

4. After deploy, add the custom domain `sync.bookbumps.com` to the `bookbumps-sync` Worker. The app already expects that address. No GitHub Pages DNS change is required. Keep the existing apex `A` records and `www` CNAME pointed at GitHub Pages.

5. If you only have the `*.workers.dev` URL for now, open Bookbumps → More → Advanced sync settings and paste that URL.

6. The Worker URL itself does not need to be a website origin. Browser requests from `https://bookbumps.com` are allowed.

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
- 2.5 MB request limit, enough for several hundred books plus years of logs
- Per-IP rate limit of 60 requests per minute
- Vault auth via a token derived on the device
- Revision checks so two devices merge instead of silently overwriting
- Blank uploads cannot replace a non-empty vault
- `DELETE /v1/vaults/:id` removes the stored copy

No password or API secret is stored in this repository.
