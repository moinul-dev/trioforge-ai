# TrioForge AI — Your 3-Agent AI SEO Team

**Live:** https://trioforge.moinulstudio.xyz · **Agensi agent skill ($15):** https://www.agensi.io/creators/moinul · **Portfolio:** https://moinulstudio.xyz · **More tools:** [MintCrawl](https://mintcrawl.moinulstudio.xyz) — any website to clean data (API + MCP)

Free homepage audit, no fake numbers. Built by Moinul Studio for website
owners worldwide. The interface is in plain English with optional Bangla
guidance. TrioForge audits its own homepage at **100/100** (all 20 checks pass).

## The 3 agents (free)

- **Auditor Agent** (`POST /api/audit`) — fetches a public homepage plus its
  `robots.txt` and `sitemap.xml` server-side and runs 20 real technical,
  on-page and social checks, scored /100 with plain-language explanations.
  SSRF-guarded: public http/https only, standard ports, private/metadata/
  encoded IPs blocked, timeout/size caps, redirect hops re-validated.
- **Fixer Agent** — turns the real audit findings into copy-paste code:
  title/meta/canonical, Open Graph, JSON-LD schema, `robots.txt` and sitemap
  starter code. You paste it into your own site; nothing is changed for you.
- **Writer Agent** (`POST /api/write`) — SEO blog brief from a keyword:
  search intent, 3 titles, meta, full H2 outline, FAQs with schema code and
  internal-link ideas, in **12 languages**. Written by Cloudflare Workers AI
  on the free daily quota; if the quota is used up you still get a
  clearly-labeled template brief.

## Pro tools (Starter / Pro)

- **Full-site audit** (`POST /api/full-audit`) — crawls your `sitemap.xml`
  (same host only) and audits up to 10 pages on Starter, 20 on Pro, with a
  site-average score and per-page problems.
- **Competitor comparison** (`POST /api/compare`, Pro) — your site vs a
  competitor, category by category and check by check.
- **Score history** (`GET/POST /api/history`) — saved to your account;
  sites not checked for 7+ days are flagged "weekly re-check due" with a
  one-tap re-check. Automatic background re-checks/email alerts are not
  live yet.
- **PDF report** — print-ready report download from the Pro tools section.
- **Accounts** (`/api/auth/*`) — email + password (PBKDF2-SHA256 hashed,
  per-user salt), HttpOnly/Secure/SameSite session cookie, stored in
  Cloudflare KV. Free tools need no account.
- **Password reset** — "Forgot password?" records a reset request (generic
  response, never reveals whether an account exists); the owner generates
  a one-time reset link in the owner-only admin (unlinked `#owner`
  route, admin key required) and sends it manually (no free
  email-sending route on this stack, and the UI says so). Tokens are
  256-bit random, stored only as SHA-256, expire in 1 hour, single-use;
  resetting invalidates every existing session.

- **Dark mode** — sun/moon toggle in the nav; first visit follows the
  device (`prefers-color-scheme`), the choice is remembered in
  `localStorage`. Owner admin is not on the public page at all: it only
  appears via the unlinked `#owner` route and still needs the admin key.

## Pricing (live)

- **Free** — homepage audit, Fixer, Writer, GSC CSV, tasks.
- **Starter** — **$19 or ৳499 / 30 days**: full-site audit (10 pages),
  score history, PDF report.
- **Pro** — **$29 or ৳999 / 30 days**: everything in Starter, competitor
  comparison, full-site audit up to 20 pages.

No card needed. Payment is manual: pay by **Binance USDT (BNB Smart Chain /
BEP20 only), Payoneer USD (contact support first — details are shared
privately, never published), or bKash / Nagad / Rocket / Upay Personal
(Send Money)**, submit the transaction ID on the site, and the plan is
activated after manual verification (usually within 24 hours). Receiving
details live in one place — `config.js` (`window.TF_PAYMENT`). Buyers
without an account get a one-time activation code.

## More features

- **Search Console CSV import** — parsed entirely in your browser (nothing
  uploaded); striking-distance (position 8–20) and low-CTR opportunities.
  Sample data is always labeled SAMPLE.
- **Tasks and a weekly plan** — `localStorage` only.
- Installable PWA, `robots.txt`, `sitemap.xml`, Open Graph/Twitter cards,
  JSON-LD structured data.

## Security

- Strict CSP (no inline scripts except a hashed JSON-LD block), HSTS,
  `X-Frame-Options: DENY`, `nosniff`, COOP/CORP, restrictive
  Permissions-Policy — on pages and API responses.
- SSRF protection on every audited URL and redirect hop; rate limits on
  audit/write/auth/payment/admin endpoints; CSRF header required on
  state-changing API calls; generic error messages; no secrets in client
  code (admin key is a Cloudflare secret env var; payment receiving
  details only in `config.js`).

## Tech

- Static frontend: `index.html`, `styles.css`, `app.js`, `pro.js`,
  `config.js` (no framework, no build step).
- `_worker.js` (Cloudflare Pages advanced-mode worker): audit, write,
  auth, full-audit, compare, history, payments, activation, admin.
- Hosted on **Cloudflare Pages** free tier with **Workers AI** (`AI`) and
  **KV** (`TF_KV`) bindings — no API key or card needed.

## Local development

```sh
python3 -m http.server 8000   # UI only; /api/* needs the worker runtime
node tests/test-pro.mjs       # auth/gating/payment/admin/SSRF/headers (mock KV)
node tests/test-worker.mjs    # audit smoke test against live sites
```

## Deploy

Deployed by the maintainer's script kept outside this repo
(`~/workspace/deploy-trioforge.py`): direct-uploads assets, attaches
`_worker.js`, sets AI + KV bindings and the `ADMIN_KEY` secret. The script
and the admin key are never committed.

## Honest limits

- Payment verification is manual (no payment gateway) — activation is not
  instant.
- Weekly re-check is a reminder + one tap, not automatic background checks
  or email alerts yet.
- Full-site audit follows your sitemap; no sitemap = homepage only.
- No direct Google Search Console OAuth yet — CSV import only.
- No auto GitHub PRs yet — the Fixer gives copy-paste code, you apply it.
- Writer briefs depend on the Workers AI free daily quota.
- No ranking or traffic promises: real checks only, sample data labeled.
