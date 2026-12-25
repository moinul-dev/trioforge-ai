// TrioForge AI — Cloudflare Pages advanced-mode worker.
// /api/audit  : real server-side SEO audit of a public URL (no fake data)
// /api/write  : Writer Agent brief via Workers AI free allocation (binding AI)
// Static site via env.ASSETS. No API keys anywhere.

const MODELS = [
  { id: "@cf/google/gemma-4-26b-a4b-it", thinkingOff: true },
  { id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", thinkingOff: false },
];

const hits = new Map();
function rateLimited(ip, max) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (arr.length >= max) { hits.set(ip, arr); return true; }
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return false;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
const cleanStr = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const cleanArr = (v, n, len) =>
  Array.isArray(v) ? v.map((x) => cleanStr(String(x ?? ""), len)).filter(Boolean).slice(0, n) : [];

/* ---------------- SSRF-safe URL validation ---------------- */
function isPrivateHost(host) {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan")) return true;
  if (h === "::1" || h.startsWith("[::") || h.startsWith("fe80:") || h.startsWith("fc") && h.includes(":")) return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (!h.includes(".")) return true; // bare intranet names
  return false;
}
function validateUrl(raw) {
  let s = cleanStr(raw, 500);
  if (!s) return { error: "Please enter a website URL." };
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  let u;
  try { u = new URL(s); } catch { return { error: "That does not look like a valid URL. Example: stranmeet.pages.dev" }; }
  if (!["http:", "https:"].includes(u.protocol)) return { error: "Only http:// and https:// URLs can be audited." };
  if (u.username || u.password) return { error: "URLs with a username/password cannot be audited." };
  if (u.port && !["80", "443"].includes(u.port)) return { error: "Only standard ports (80/443) can be audited." };
  if (isPrivateHost(u.hostname)) return { error: "Private or local addresses cannot be audited — enter a public website." };
  u.hash = "";
  return { url: u };
}

async function fetchCapped(url, { timeoutMs = 10000, maxBytes = 1500000, redirect = "follow" } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect,
      signal: ctrl.signal,
      headers: {
        "user-agent": "TrioForgeAI-Auditor/1.0 (+https://trioforge-ai.pages.dev; SEO audit requested by site visitor)",
        accept: "text/html,application/xhtml+xml,text/plain,application/xml;q=0.9,*/*;q=0.5",
      },
    });
    let text = "";
    if (res.body) {
      const reader = res.body.getReader();
      const dec = new TextDecoder("utf-8", { fatal: false });
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        text += dec.decode(value, { stream: true });
        if (total >= maxBytes) { try { await reader.cancel(); } catch {} break; }
      }
      text += dec.decode();
    } else {
      text = (await res.text()).slice(0, maxBytes);
    }
    return { res, text, bytes: text.length };
  } finally { clearTimeout(timer); }
}

/* ---------------- HTML parsing helpers (regex, capped input) ---------------- */
const decodeEntities = (s) =>
  String(s || "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return ""; } });
const stripTags = (s) => decodeEntities(String(s || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

function metaContent(html, key, attr = "name") {
  const re = new RegExp(`<meta[^>]+${attr}\\s*=\\s*["']${key}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0] || "";
  const m = tag.match(/content\s*=\s*["']([^"']*)["']/i) || tag.match(/content\s*=\s*([^\s>]+)/i);
  return m ? decodeEntities(m[1]).trim() : "";
}
function metaContentAny(html, key) {
  return metaContent(html, key, "name") || metaContent(html, key, "property");
}

/* ---------------- Auditor Agent ---------------- */
async function handleAudit(request) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (rateLimited("audit:" + ip, 30)) return json({ error: "Too many audits in a short time. Please wait a few minutes." }, 429);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const v = validateUrl(body.url);
  if (v.error) return json({ error: v.error }, 400);

  // Follow redirects manually so every hop is re-validated.
  let current = v.url;
  const chain = [];
  let page = null;
  const t0 = Date.now();
  try {
    for (let hop = 0; hop <= 5; hop++) {
      const r = await fetchCapped(current.toString(), { redirect: "manual", timeoutMs: 12000 });
      const loc = r.res.headers.get("location");
      if ([301, 302, 303, 307, 308].includes(r.res.status) && loc) {
        chain.push({ url: current.toString(), status: r.res.status });
        const next = new URL(loc, current);
        const nv = validateUrl(next.toString());
        if (nv.error) return json({ error: "This site redirects to an address that cannot be audited." }, 400);
        current = nv.url;
        if (hop === 5) return json({ error: "Too many redirects (more than 5). Check the site's redirect setup." }, 502);
        continue;
      }
      page = r;
      break;
    }
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/abort/i.test(msg)) return json({ error: "The site took too long to respond (12s timeout). It may be slow or blocking bots — try again in a minute." }, 504);
    return json({ error: "Could not reach that website. Check the spelling, or the site may be down / blocking automated visits." }, 502);
  }
  const responseMs = Date.now() - t0;
  const html = page.text || "";
  const status = page.res.status;
  const contentType = page.res.headers.get("content-type") || "";
  if (status >= 400) {
    return json({ error: `The site answered with HTTP ${status}. Fix that first — Google cannot index an error page.` }, 502);
  }
  if (html && !/html|xml|text/i.test(contentType) && !/^\s*<!doctype html|^\s*<html/i.test(html)) {
    return json({ error: "That URL did not return a web page (HTML), so there is nothing to audit." }, 422);
  }

  // robots.txt + sitemap.xml in parallel (best-effort, never fatal)
  const origin = current.origin;
  const [robotsR, sitemapR] = await Promise.allSettled([
    fetchCapped(origin + "/robots.txt", { timeoutMs: 6000, maxBytes: 200000 }),
    fetchCapped(origin + "/sitemap.xml", { timeoutMs: 6000, maxBytes: 500000 }),
  ]);
  const robots = robotsR.status === "fulfilled" ? robotsR.value : null;
  const sitemap = sitemapR.status === "fulfilled" ? sitemapR.value : null;
  const robotsOk = !!(robots && robots.res.status === 200 && /user-agent/i.test(robots.text));
  const robotsDisallowAll = robotsOk && /user-agent:\s*\*[^]*?disallow:\s*\/\s*($|\n)/i.test(robots.text);
  const robotsSitemapLine = robotsOk ? (robots.text.match(/sitemap:\s*(\S+)/i)?.[1] || "") : "";
  const sitemapOk = !!(sitemap && sitemap.res.status === 200 && /<(urlset|sitemapindex)[\s>]/i.test(sitemap.text));
  const sitemapUrls = sitemapOk ? (sitemap.text.match(/<loc>/gi) || []).length : 0;

  // Parse the page
  const title = stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "");
  const description = metaContent(html, "description");
  const canonicalTag = html.match(/<link[^>]+rel\s*=\s*["']canonical["'][^>]*>/i)?.[0] || "";
  const canonical = decodeEntities(canonicalTag.match(/href\s*=\s*["']([^"']*)["']/i)?.[1] || "");
  const robotsMeta = metaContent(html, "robots").toLowerCase();
  const viewport = metaContent(html, "viewport");
  const lang = (html.match(/<html[^>]+lang\s*=\s*["']([^"']+)["']/i)?.[1] || "").trim();
  const charset = /<meta[^>]+charset/i.test(html);
  const ogTitle = metaContentAny(html, "og:title");
  const ogDesc = metaContentAny(html, "og:description");
  const ogImage = metaContentAny(html, "og:image");
  const twitterCard = metaContentAny(html, "twitter:card");
  const favicon = /<link[^>]+rel\s*=\s*["'][^"']*icon[^"']*["']/i.test(html);
  const hreflang = (html.match(/hreflang\s*=/gi) || []).length;

  const h1s = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripTags(m[1])).filter(Boolean);
  const h2Count = (html.match(/<h2[\s>]/gi) || []).length;
  const h3Count = (html.match(/<h3[\s>]/gi) || []).length;

  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  const imgWithAlt = imgTags.filter((t) => /alt\s*=\s*["'][^"']+["']/i.test(t)).length;

  const hrefs = [...html.matchAll(/<a\b[^>]+href\s*=\s*["']([^"']+)["']/gi)].map((m) => decodeEntities(m[1]));
  let internal = 0, external = 0;
  for (const h of hrefs) {
    if (/^(#|mailto:|tel:|javascript:)/i.test(h)) continue;
    try {
      const u = new URL(h, current);
      if (!/^https?:$/.test(u.protocol)) continue;
      if (u.hostname === current.hostname) internal++; else external++;
    } catch {}
  }

  const jsonLdBlocks = [...html.matchAll(/<script[^>]+type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const schemaTypes = [];
  let schemaValid = 0;
  for (const b of jsonLdBlocks) {
    try {
      const parsed = JSON.parse(b[1].trim());
      schemaValid++;
      const items = Array.isArray(parsed) ? parsed : [parsed, ...(parsed["@graph"] || [])];
      for (const it of items) if (it && it["@type"]) schemaTypes.push(String(it["@type"]));
    } catch {}
  }

  const bodyText = stripTags(
    html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
  );
  const wordCount = bodyText ? bodyText.split(/\s+/).length : 0;
  const firstPara = stripTags(html.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || "");
  const excerpt = (firstPara.length >= 60 ? firstPara : bodyText).slice(0, 400);

  /* Checks: [id, category, label, maxPoints, status, earned, detail, fix] */
  const C = [];
  const add = (id, cat, label, max, status, earned, detail, fix) =>
    C.push({ id, category: cat, label, max, status, earned, detail, fix });

  add("https", "Technical", "HTTPS secure connection", 6,
    current.protocol === "https:" ? "pass" : "fail",
    current.protocol === "https:" ? 6 : 0,
    current.protocol === "https:" ? "Page loads over HTTPS." : "Page loads over plain HTTP.",
    "Install a free SSL certificate (Cloudflare/Let's Encrypt) and redirect HTTP → HTTPS. Google prefers secure sites and browsers warn visitors without it.");
  add("status", "Technical", "Page reachable (HTTP 200)", 6, status === 200 ? "pass" : "warn", status === 200 ? 6 : 3,
    `Server answered HTTP ${status}${chain.length ? ` after ${chain.length} redirect(s)` : ""}.`,
    "Keep the homepage answering 200 directly; long redirect chains waste crawl budget.");
  add("speed", "Technical", "Server response time", 6,
    responseMs < 800 ? "pass" : responseMs < 2000 ? "warn" : "fail",
    responseMs < 800 ? 6 : responseMs < 2000 ? 3 : 0,
    `Homepage HTML arrived in about ${responseMs} ms (measured from Cloudflare's edge).`,
    "Slow first response hurts rankings and visitors leave. Use edge hosting/CDN, compress images, and cut heavy scripts.");
  add("robots", "Technical", "robots.txt", 6,
    robotsDisallowAll ? "fail" : robotsOk ? "pass" : "warn",
    robotsDisallowAll ? 0 : robotsOk ? 6 : 2,
    robotsDisallowAll ? "robots.txt blocks ALL crawlers (Disallow: /) — Google cannot crawl this site!"
      : robotsOk ? `robots.txt found${robotsSitemapLine ? " and points to a sitemap" : " (no Sitemap: line inside)"}.`
      : "No valid robots.txt found at /robots.txt.",
    "Add a robots.txt that allows crawling and lists your sitemap. The Fixer Agent below generates one for you.");
  add("sitemap", "Technical", "sitemap.xml", 7,
    sitemapOk ? "pass" : "fail", sitemapOk ? 7 : 0,
    sitemapOk ? `sitemap.xml found with ${sitemapUrls} URL entr${sitemapUrls === 1 ? "y" : "ies"}.` : "No valid sitemap.xml found at /sitemap.xml.",
    "A sitemap tells Google every page you want indexed. Generate one, put it at /sitemap.xml, and submit it in Search Console.");
  add("canonical", "Technical", "Canonical URL", 4,
    canonical ? "pass" : "warn", canonical ? 4 : 1,
    canonical ? `Canonical set to ${canonical}` : "No canonical link tag found.",
    "Add <link rel=\"canonical\"> pointing to the preferred URL so duplicate versions don't split your ranking signals.");
  add("noindex", "Technical", "Indexable (no noindex)", 5,
    /noindex/.test(robotsMeta) ? "fail" : "pass", /noindex/.test(robotsMeta) ? 0 : 5,
    /noindex/.test(robotsMeta) ? "This page has a noindex directive — Google will keep it OUT of search results." : "No noindex directive; Google may index this page.",
    "Remove noindex unless you deliberately want this page hidden from Google.");
  add("viewport", "Technical", "Mobile viewport", 5,
    viewport ? "pass" : "fail", viewport ? 5 : 0,
    viewport ? "Viewport meta tag present — page can adapt to phones." : "No viewport meta tag — the page will look zoomed-out and tiny on phones.",
    "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">. Google indexes the mobile version first.");
  add("lang", "Technical", "Page language (lang)", 2,
    lang ? "pass" : "warn", lang ? 2 : 0,
    lang ? `<html lang="${lang}"> is set.${hreflang ? ` ${hreflang} hreflang alternate(s) found for other languages/countries.` : ""}` : "No lang attribute on <html>.",
    "Set <html lang=\"en\"> (or \"bn\") so search engines and screen readers know the language.");
  add("charset", "Technical", "Character encoding", 1, charset ? "pass" : "warn", charset ? 1 : 0,
    charset ? "Charset declared." : "No charset meta found — Bangla/emoji text may break.",
    "Add <meta charset=\"UTF-8\"> as the first tag in <head>.");

  add("title", "On-page", "Title tag", 9,
    !title ? "fail" : title.length >= 30 && title.length <= 65 ? "pass" : "warn",
    !title ? 0 : title.length >= 30 && title.length <= 65 ? 9 : 5,
    !title ? "No <title> tag found." : `“${title}” (${title.length} characters).`,
    "Aim for 30–65 characters: main keyword first, brand at the end. This is the blue headline people click in Google.");
  add("description", "On-page", "Meta description", 8,
    !description ? "fail" : description.length >= 70 && description.length <= 170 ? "pass" : "warn",
    !description ? 0 : description.length >= 70 && description.length <= 170 ? 8 : 4,
    !description ? "No meta description — Google will invent one from page text." : `${description.length} characters: “${description.slice(0, 160)}${description.length > 160 ? "…" : ""}”`,
    "Write 70–170 characters that sell the click: what the visitor gets + a reason to choose you.");
  add("h1", "On-page", "Exactly one H1 heading", 7,
    h1s.length === 1 ? "pass" : h1s.length === 0 ? "fail" : "warn",
    h1s.length === 1 ? 7 : h1s.length === 0 ? 0 : 3,
    h1s.length ? `${h1s.length} H1 found: “${h1s[0].slice(0, 90)}”` : "No H1 heading found.",
    "One clear H1 per page, containing the main topic/keyword. Use H2/H3 for sub-sections.");
  add("headings", "On-page", "Heading structure (H2/H3)", 4,
    h2Count >= 2 ? "pass" : h2Count === 1 ? "warn" : "fail",
    h2Count >= 2 ? 4 : h2Count === 1 ? 2 : 0,
    `${h2Count} H2 and ${h3Count} H3 headings found.`,
    "Break content into H2 sections with keyword-rich headings — easier for Google and readers to scan.");
  add("words", "On-page", "Readable content depth", 5,
    wordCount >= 300 ? "pass" : wordCount >= 120 ? "warn" : "fail",
    wordCount >= 300 ? 5 : wordCount >= 120 ? 3 : 1,
    `About ${wordCount} words of visible text on the homepage.`,
    "Thin pages struggle to rank. Explain what you offer, who it's for, and answer common questions (Writer Agent can draft this).");
  add("alt", "On-page", "Image alt text", 4,
    imgTags.length === 0 ? "warn" : imgWithAlt === imgTags.length ? "pass" : imgWithAlt >= imgTags.length / 2 ? "warn" : "fail",
    imgTags.length === 0 ? 2 : Math.round(4 * (imgWithAlt / imgTags.length)),
    imgTags.length === 0 ? "No <img> tags found (images may be CSS backgrounds or JS-rendered)."
      : `${imgWithAlt} of ${imgTags.length} images have alt text.`,
    "Alt text helps Google Images traffic and accessibility. Describe each image in a few honest words.");
  add("links", "On-page", "Internal links", 4,
    internal >= 5 ? "pass" : internal >= 1 ? "warn" : "fail",
    internal >= 5 ? 4 : internal >= 1 ? 2 : 0,
    `${internal} internal and ${external} external links on the homepage.`,
    "Link to your important pages with descriptive anchor text — it spreads ranking strength and helps discovery.");

  const ogCount = [ogTitle, ogDesc, ogImage].filter(Boolean).length;
  add("og", "Social & Schema", "Open Graph tags (Facebook/WhatsApp share)", 5,
    ogCount === 3 ? "pass" : ogCount >= 1 ? "warn" : "fail",
    ogCount === 3 ? 5 : ogCount >= 1 ? 2 : 0,
    ogCount === 3 ? "og:title, og:description and og:image all present."
      : `Only ${ogCount}/3 Open Graph tags found${ogImage ? "" : " (no og:image — shares will have no picture)"}.`,
    "Without OG tags, shared links look broken and get fewer clicks. The Fixer Agent generates the full block.");
  add("schema", "Social & Schema", "Structured data (JSON-LD schema)", 5,
    schemaValid > 0 ? "pass" : "fail", schemaValid > 0 ? 5 : 0,
    schemaValid > 0 ? `${schemaValid} valid JSON-LD block(s): ${[...new Set(schemaTypes)].join(", ") || "type not declared"}.`
      : jsonLdBlocks.length ? "JSON-LD found but it does not parse as valid JSON." : "No JSON-LD structured data found.",
    "Schema helps Google understand your brand/product and can unlock rich results. The Fixer Agent generates a starter block.");
  add("favicon", "Social & Schema", "Favicon", 1, favicon ? "pass" : "warn", favicon ? 1 : 0,
    favicon ? "Favicon declared." : "No favicon link found.",
    "Google shows your favicon next to search results — a missing one looks unfinished.");

  const maxTotal = C.reduce((s, c) => s + c.max, 0);
  const earned = C.reduce((s, c) => s + c.earned, 0);
  const score = Math.round((earned / maxTotal) * 100);

  return json({
    ok: true,
    auditedUrl: v.url.toString(),
    finalUrl: current.toString(),
    hostname: current.hostname,
    origin,
    status, redirectChain: chain, responseMs,
    htmlBytes: page.bytes,
    score,
    grade: score >= 85 ? "Strong" : score >= 70 ? "Good" : score >= 50 ? "Needs work" : "Critical",
    counts: {
      pass: C.filter((c) => c.status === "pass").length,
      warn: C.filter((c) => c.status === "warn").length,
      fail: C.filter((c) => c.status === "fail").length,
      total: C.length,
    },
    page: {
      title, description, canonical, lang, h1: h1s, h2Count, h3Count,
      wordCount, excerpt, ogTitle, ogDesc, ogImage, twitterCard,
      images: imgTags.length, imagesWithAlt: imgWithAlt,
      internalLinks: internal, externalLinks: external,
      schemaTypes: [...new Set(schemaTypes)], hreflang,
    },
    robots: { found: robotsOk, disallowAll: robotsDisallowAll, sitemapLine: robotsSitemapLine },
    sitemap: { found: sitemapOk, urlCount: sitemapUrls },
    checks: C,
    fetchedAt: new Date().toISOString(),
    note: "Real checks on the live homepage HTML, robots.txt and sitemap.xml. This is not a ranking or traffic measurement.",
  });
}

/* ---------------- Writer Agent (Workers AI) ---------------- */
async function handleWrite(request, env) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!env.AI || typeof env.AI.run !== "function") {
    return json({ error: "AI is not configured on this deployment.", code: "unavailable" }, 503);
  }
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (rateLimited("write:" + ip, 10)) return json({ error: "Too many briefs in a short time. Please wait a few minutes.", code: "rate" }, 429);
  let body;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const keyword = cleanStr(body.keyword, 160);
  const site = cleanStr(body.site, 120);
  const LANGS = { en: "English", bn: "Bangla (Bengali script)", hi: "Hindi (Devanagari script)",
    ur: "Urdu (Nastaliq script)", es: "Spanish", pt: "Portuguese", fr: "French", de: "German",
    ar: "Arabic", id: "Indonesian (Bahasa Indonesia)", tr: "Turkish", vi: "Vietnamese" };
  const lang = LANGS[body.lang] ? body.lang
    : (/[\u0980-\u09FF]/.test(keyword) ? "bn" : "en");
  if (keyword.length < 3) return json({ error: "Please enter a keyword or topic (at least 3 characters)." }, 400);
  const langName = LANGS[lang];

  const system =
    "You are the Writer Agent of TrioForge AI, an SEO content strategist. " +
    "You do NOT browse the web and you have NO keyword-volume or ranking data — never invent search volumes, " +
    "statistics, prices or citations. Write practical, specific briefs a human can turn into a helpful article. " +
    "Reply with ONLY a valid JSON object, no markdown fences, no commentary.";
  const user =
    `Create an SEO blog brief in ${langName} for this keyword/topic: "${keyword}"\n` +
    (site ? `The article will be published on: ${site}\n` : "") +
    `Every text value must be in ${langName} (keep the keyword itself natural).\n` +
    `Return exactly this JSON shape:\n` +
    `{"intent":"1-2 sentences: what the searcher really wants and the best article angle",` +
    `"titles":["3 SEO title options, each under 65 characters, keyword included naturally"],` +
    `"metaDescription":"70-160 characters, sells the click",` +
    `"slug":"short-url-slug-in-english",` +
    `"outline":[{"h2":"section heading","points":["2-3 short bullet points of what to cover"]}],` +
    `"faqs":[{"q":"real question a searcher asks","a":"direct 1-2 sentence answer"}],` +
    `"internalLinks":["3 suggestions: anchor text -> what kind of page on the site it should link to"],` +
    `"wordTarget":"recommended article length with a one-line reason"}\n` +
    `Outline: 5-6 sections. FAQs: 4. Do not promise rankings or traffic.`;

  let lastErr = "";
  for (const model of MODELS) {
    try {
      const input = {
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        max_tokens: 1400, temperature: 0.5,
      };
      if (model.thinkingOff) input.chat_template_kwargs = { enable_thinking: false };
      const r = await env.AI.run(model.id, input);
      const msg = r && r.choices && r.choices[0] && r.choices[0].message;
      const text = (msg && msg.content) || r.response || "";
      const t = String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      const start = t.indexOf("{"), end = t.lastIndexOf("}");
      if (start < 0 || end <= start) { lastErr = "unparseable"; continue; }
      const p = JSON.parse(t.slice(start, end + 1));
      const brief = {
        intent: cleanStr(p.intent, 800),
        titles: cleanArr(p.titles, 3, 140),
        metaDescription: cleanStr(p.metaDescription, 300),
        slug: cleanStr(p.slug, 120).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, ""),
        outline: (Array.isArray(p.outline) ? p.outline : []).slice(0, 7).map((o) => ({
          h2: cleanStr(o && o.h2, 200), points: cleanArr(o && o.points, 4, 300),
        })).filter((o) => o.h2),
        faqs: (Array.isArray(p.faqs) ? p.faqs : []).slice(0, 5).map((f) => ({
          q: cleanStr(f && f.q, 300), a: cleanStr(f && f.a, 600),
        })).filter((f) => f.q && f.a),
        internalLinks: cleanArr(p.internalLinks, 4, 300),
        wordTarget: cleanStr(p.wordTarget, 300),
      };
      if (!brief.titles.length || brief.outline.length < 3) { lastErr = "incomplete"; continue; }
      return json({ ok: true, keyword, lang, source: "ai", model: model.id.replace("@cf/", ""), brief });
    } catch (e) {
      lastErr = String((e && e.message) || e);
      if (/429|quota|neuron|allocation|capacity|3040/i.test(lastErr)) {
        return json({ error: "Today's free AI quota is used up (resets 00:00 UTC).", code: "quota" }, 503);
      }
    }
  }
  return json({ error: "The AI could not finish this brief.", code: "failed", detail: lastErr.slice(0, 160) }, 502);
}

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/audit") return handleAudit(request);
    if (url.pathname === "/api/write") return handleWrite(request, env);
    if (url.pathname === "/api/health") {
      return json({ ok: true, ai: !!(env.AI && env.AI.run), service: "TrioForge AI" });
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found." }, 404);
    let res = await env.ASSETS.fetch(request);
    if (res.status === 404 && request.method === "GET" && !/\.[a-z0-9]+$/i.test(url.pathname)) {
      res = await env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
    }
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v);
    if (url.pathname === "/" || url.pathname.endsWith(".html")) headers.set("cache-control", "no-cache");
    else if (/\.(css|js|png|svg|webmanifest)$/.test(url.pathname)) headers.set("cache-control", "public, max-age=3600");
    return new Response(res.body, { status: res.status, headers });
  },
};
