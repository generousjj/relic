# Relic — Artifact Lighting Control Panel

Standalone static Web Serial control panel for the Relic / Artifact prop (Sparkle Motion Mini).

- **No backend or password required** — pure HTML, CSS, and ES module JavaScript running in the browser.
- **Browser support:** Chrome or Edge (Web Serial API).
- **Local config:** LED maps, thresholds, and brightness presets are saved in `localStorage` and pushed live over USB serial.

## Deployment

This repo is a static site ready for **Vercel** or **GitHub Pages** with no build step:

- **Vercel:** Import `generousjj/relic`, leave framework preset as `Other` (static), deploy, and attach custom domain `relic.judestjohn.com`.
- **GitHub Pages:** Enable Pages from branch `main` / root (`/`), set custom domain to `relic.judestjohn.com`, and point a `CNAME` record for `relic` at `generousjj.github.io`.

Moved from [`generousjj/talking-maxwell`](https://github.com/generousjj/talking-maxwell).
