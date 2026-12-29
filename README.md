# Bookbumps

Bookbumps is a private, local-first reading tracker for [bookbumps.com](https://bookbumps.com). It is a static site served by GitHub Pages.

## What it tracks

- Total daily reading minutes across all books
- Book progress by current page
- Yearly books and minutes goals
- Library states: want to read, currently reading, paused, finished

Data stays in the browser unless you export a backup or turn on optional encrypted sync.

## Local use

GitHub Pages can serve this repository as-is. There is no build step.

Open `index.html` through any static server, for example:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

## Tests

```bash
npm test
cd sync-worker && npm install && cd ..
npm run test:sync
```

## Optional sync

See [sync-worker/README.md](sync-worker/README.md). Sync is off by default and expects `https://sync.bookbumps.com` after that Worker is deployed. The Worker is not required for reading, logging, import, or offline use.

## Privacy

This repository is public. Do not commit personal reading data, pairing codes, or secrets. The old advice to sync by committing `data.json` is gone, and the app does not read `data.json`.
