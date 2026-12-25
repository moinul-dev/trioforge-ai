# TrioForge AI — Your 3-Agent AI SEO Team

**Live:** https://trioforge-ai.pages.dev

Free MVP, no login, no fake numbers. Built by Moinul Studio for website owners
worldwide. The interface is in plain English with optional Bangla guidance.
TrioForge audits its own homepage at **100/100** (all 20 checks pass).

## The 3 agents

- **Auditor Agent** (`POST /api/audit`) — fetches a public homepage plus its
  `robots.txt` and `sitemap.xml` server-side and runs 20 real technical,
  on-page and social checks, scored /100 with plain-language explanations.
  SSRF-guarded: public http/https only, standard ports, timeout/size caps,
  redirect hops re-validated.
- **Fixer Agent** — turns the real audit findings into copy-paste code:
  title/meta/canonical, Open Graph, JSON-LD schema, `robots.txt` and sitemap
  starter code. You paste it into your own site; nothing is changed for you.
- **Writer Agent** (`POST /api/write`) — SEO blog brief from a keyword:
  search intent, 3 titles, meta, full H2 outline, FAQs with schema code and
  internal-link ideas, in **12 languages** (English, Bangla, Hindi, Urdu,
  Spanish, Portuguese, French, German, Arabic, Indonesian, Turkish,
  Vietnamese). Written by Cloudflare Workers AI on the free daily quota; if
  the quota is used up you still get a clearly-labeled template brief.

## More features

- **Search Console CSV import** — export Performance → Queries from Google
  Search Console and drop the CSV in; it is parsed entirely in your browser
  (nothing is uploaded) and surfaces striking-distance (position 8–20) and
  low-CTR opportunities. Built-in sample data is always labeled SAMPLE.
- **Tasks, history and a weekly plan** — stored in `localStorage` only;
  your data never leaves your browser.
- **Markdown report export** and print/PDF.
- Installable PWA (`manifest.webmanifest`), `robots.txt`, `sitemap.xml`,
  Open Graph/Twitter cards and JSON-LD structured data.

## Planned pricing (not live yet)

The MVP is free and takes no card. Planned paid plans, waitlist by email
from the site's Pricing section:

- **Starter** — $19/month or ৳499
- **Pro** — $29/month or ৳999

## Tech

- Static frontend: `index.html`, `styles.css`, `app.js` (no framework,
  no build step).
- `POST /api/audit`, `POST /api/write`, `GET /api/health` in `_worker.js`
  (Cloudflare Pages advanced-mode worker).
- Hosted on **Cloudflare Pages** (free tier, direct upload) with a
  **Workers AI** binding (`AI`) on the free daily allocation — no API key
  or card needed. Writer models are tried in order with a labeled template
  fallback when the free quota is exhausted.

## Local development

No build step. Serve the folder with any static server for the UI, e.g.:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

The `/api/*` endpoints need the Cloudflare worker runtime (Workers AI
binding), so audit/write only work on the deployed site or under
`wrangler pages dev` with an AI binding configured.

Worker smoke test (audits a couple of live sites, checks SSRF rejection and
`/api/health`):

```sh
node tests/test-worker.mjs
```

## Deploy

Deployed by the maintainer's script kept outside this repo:

```sh
python3 ~/workspace/deploy-trioforge.py
```

It direct-uploads the static assets to Cloudflare Pages (skipping `qa/`,
`tests/` and dotfiles), attaches `_worker.js`, and sets the Workers AI
binding on the production/preview configs. The deploy script is not in
this repo because it contains account-specific configuration.

## Honest limits

- No direct Google Search Console OAuth yet — CSV import only.
- No auto GitHub PRs yet — the Fixer gives copy-paste code, you apply it.
- The audit covers the homepage (plus robots/sitemap), not a full-site crawl.
- Writer briefs depend on the Workers AI free daily quota; past that you
  get the labeled template fallback.
- Paid plans are planned/waitlist only — nothing is charged.
- No ranking or traffic promises: real checks only, sample data labeled.
