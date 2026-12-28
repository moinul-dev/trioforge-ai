"use strict";
/* TrioForge AI — frontend. All user data (tasks, history, CSV) stays in this browser. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => Number(n || 0).toLocaleString("en-US");

let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}
async function copyText(text, label) {
  try { await navigator.clipboard.writeText(text); toast((label || "Copied") + " ✓"); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast((label || "Copied") + " ✓"); }
    catch { toast("Copy failed — select the text and copy manually."); }
    ta.remove();
  }
}
function download(name, text, type = "text/plain;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------- EN / বাংলা guidance toggle ---------- */
let uiLang = localStorage.getItem("tf-lang") || "en";
function applyLang() {
  $$("[data-en]").forEach((el) => { el.textContent = uiLang === "bn" ? el.dataset.bn : el.dataset.en; });
  $("#langToggle").textContent = uiLang === "bn" ? "English" : "বাংলা";
  document.documentElement.lang = uiLang === "bn" ? "bn" : "en";
}
$("#langToggle").addEventListener("click", () => {
  uiLang = uiLang === "bn" ? "en" : "bn";
  localStorage.setItem("tf-lang", uiLang);
  applyLang();
});

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
let tasks = store.get("tf-tasks", []);
let history = store.get("tf-history", []);
let lastAudit = store.get("tf-last-audit", null);
let lastBrief = null;
let lastGsc = null;

/* ---------- plain-English explanations for jargon ---------- */
const PLAIN = {
  https: "The padlock in the browser — visitors and Google trust secure sites.",
  status: "Whether your homepage opens normally when Google visits.",
  speed: "How fast your server starts answering. Slow = people leave.",
  robots: "A small instruction file that tells Google what it may crawl.",
  sitemap: "A list of your pages that helps Google find everything.",
  canonical: "Tells Google which copy of a page is the main one.",
  noindex: "A hidden switch that can keep your page out of Google completely.",
  viewport: "Makes your page fit phone screens properly.",
  lang: "Tells Google and screen readers which language the page is in.",
  charset: "Makes sure Bangla, emoji and special letters display correctly.",
  title: "The blue headline people see and click in Google results.",
  description: "The short text Google shows under your title — your free ad copy.",
  h1: "The main headline on the page itself.",
  headings: "Sub-headlines that break the page into easy sections.",
  words: "How much real, readable text explains your offer.",
  alt: "Short descriptions of images, for Google Images and blind visitors.",
  links: "Links from your homepage to your other important pages.",
  og: "Controls the picture and text when your link is shared on Facebook/WhatsApp.",
  schema: "Hidden labels that help Google understand your brand and products.",
  favicon: "The tiny icon next to your site name in Google and browser tabs.",
};

/* ---------- Auditor ---------- */
const auditForm = $("#auditForm"), auditUrl = $("#auditUrl"), auditBtn = $("#auditBtn");
const auditStatus = $("#auditStatus"), auditResult = $("#auditResult");
let auditFilter = "all";

$$(".chip").forEach((chip) => chip.addEventListener("click", () => {
  auditUrl.value = chip.dataset.site;
  auditForm.requestSubmit();
}));

auditForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = auditUrl.value.trim();
  if (!url) { setStatus(auditStatus, "Type your website address first — for example: your-shop.com", true); auditUrl.focus(); return; }
  auditBtn.disabled = true; auditBtn.textContent = "Checking your site…";
  setStatus(auditStatus, "Auditor is fetching your live homepage, robots.txt and sitemap…");
  try {
    const res = await fetch("/api/audit", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || "Something went wrong. Please try again.");
    lastAudit = data; store.set("tf-last-audit", data);
    history.unshift({ hostname: data.hostname, url: data.finalUrl, score: data.score, at: data.fetchedAt });
    history = history.slice(0, 60); store.set("tf-history", history);
    renderAudit(data);
    renderFixer(data);
    renderHistory();
    setStatus(auditStatus, `Done — ${data.hostname} scored ${data.score}/100. Fix code is ready in the Fixer section below.`, false, true);
    auditResult.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    setStatus(auditStatus, friendlyError(err), true);
  } finally {
    auditBtn.disabled = false; auditBtn.textContent = "Run free audit →";
  }
});
function setStatus(el, msg, isErr = false, isOk = false) {
  el.textContent = msg;
  el.className = "status" + (isErr ? " err" : isOk ? " ok" : "");
}
function friendlyError(err) {
  const m = String(err.message || err);
  if (/failed to fetch|network/i.test(m)) return "We could not connect. Check your internet and try again.";
  return m + " Tip: check the spelling, or try one of the example sites above.";
}

function scoreColor(s) { return s >= 85 ? "#177245" : s >= 70 ? "#5b9e2e" : s >= 50 ? "#e8871e" : "#c0392b"; }
function renderAudit(d) {
  const c = 2 * Math.PI * 52;
  const filled = (d.score / 100) * c;
  const facts = [
    ["Response time", fmt(d.responseMs) + " ms"],
    ["Page size (HTML)", fmt(Math.round(d.htmlBytes / 1024)) + " KB"],
    ["Words on homepage", fmt(d.page.wordCount)],
    ["Internal / external links", `${d.page.internalLinks} / ${d.page.externalLinks}`],
    ["Images with alt text", d.page.images ? `${d.page.imagesWithAlt} of ${d.page.images}` : "No <img> found"],
    ["Sitemap URLs", d.sitemap.found ? fmt(d.sitemap.urlCount) : "Not found"],
    ["Redirects", d.redirectChain.length ? d.redirectChain.length + " hop(s)" : "None — direct"],
    ["Schema types", d.page.schemaTypes.length ? d.page.schemaTypes.join(", ") : "None"],
  ];
  auditResult.hidden = false;
  auditResult.innerHTML = `
    <div class="score-row">
      <div class="score-ring" role="img" aria-label="SEO score ${d.score} out of 100">
        <svg width="118" height="118" viewBox="0 0 118 118">
          <circle cx="59" cy="59" r="52" fill="none" stroke="#eee5cf" stroke-width="11"/>
          <circle cx="59" cy="59" r="52" fill="none" stroke="${scoreColor(d.score)}" stroke-width="11"
            stroke-linecap="round" stroke-dasharray="${filled.toFixed(1)} ${c.toFixed(1)}"/>
        </svg>
        <div class="score-num"><b>${d.score}</b><small>/ 100</small></div>
      </div>
      <div class="score-meta">
        <p class="grade">${esc(d.grade)} — ${esc(d.hostname)}</p>
        <p class="url">${esc(d.finalUrl)} · checked ${new Date(d.fetchedAt).toLocaleString()}</p>
        <div class="count-row">
          <span class="tagx pass">✓ ${d.counts.pass} passed</span>
          <span class="tagx warn">! ${d.counts.warn} to improve</span>
          <span class="tagx fail">✕ ${d.counts.fail} to fix</span>
        </div>
        <p class="fineprint">${esc(d.note)}</p>
      </div>
    </div>
    <div class="cat-bars">${["Technical", "On-page", "Social & Schema"].map((cat) => {
      const cs = d.checks.filter((ch) => ch.category === cat);
      const earned = cs.reduce((s, ch) => s + ch.earned, 0);
      const max = cs.reduce((s, ch) => s + ch.max, 0);
      const pct = max ? Math.round((earned / max) * 100) : 0;
      return `<div class="cat-bar"><span class="cat-bar-label">${esc(cat)}</span>
        <span class="cat-bar-track"><span class="cat-bar-fill" style="width:${pct}%;background:${scoreColor(pct)}"></span></span>
        <b>${earned}/${max}</b></div>`;
    }).join("")}</div>
    <div class="fact-grid">${facts.map(([k, v]) => `<div class="fact"><small>${esc(k)}</small><b>${esc(v)}</b></div>`).join("")}</div>
    <div class="filter-row" role="group" aria-label="Filter checks">
      ${[["all", "All checks"], ["issues", "Only problems"], ["pass", "Only passed"]].map(([v, l]) =>
        `<button type="button" class="filter-btn" data-filter="${v}" aria-pressed="${auditFilter === v}">${l}</button>`).join("")}
      <button type="button" class="btn btn-ghost btn-small" id="auditTasksBtn">＋ Add problems to task board</button>
    </div>
    <div id="checkList"></div>`;
  $$(".filter-btn", auditResult).forEach((b) => b.addEventListener("click", () => {
    auditFilter = b.dataset.filter; renderAudit(d);
  }));
  $("#auditTasksBtn").addEventListener("click", () => {
    const problems = d.checks.filter((ch) => ch.status !== "pass");
    const added = addTasks(problems.map((ch) => ({
      text: `${ch.label}: ${ch.fix.split(". ")[0]}.`,
      source: d.hostname,
    })));
    toast(added ? `${added} task(s) added to your board ✓` : "Those tasks are already on your board.");
    $("#tasks").scrollIntoView({ behavior: "smooth" });
  });
  renderChecks(d);
}
function renderChecks(d) {
  const list = d.checks.filter((ch) =>
    auditFilter === "all" ? true : auditFilter === "pass" ? ch.status === "pass" : ch.status !== "pass");
  $("#checkList").innerHTML = list.length ? list.map((ch) => `
    <article class="check">
      <div class="check-top">
        <span class="badge ${ch.status}">${ch.status === "pass" ? "✓ Pass" : ch.status === "warn" ? "! Improve" : "✕ Fix"}</span>
        <b>${esc(ch.label)}</b>
        <span class="cat">${esc(ch.category)} · ${ch.earned}/${ch.max} pts</span>
      </div>
      <p class="plain">${esc(PLAIN[ch.id] || "")}</p>
      <p class="detail">${esc(ch.detail)}</p>
      ${ch.status !== "pass" ? `<p class="fix"><b>Fix:</b> ${esc(ch.fix)}</p>` : ""}
    </article>`).join("")
    : `<div class="empty-state"><p>Nothing here — nice work! 🎉</p></div>`;
}

/* ---------- Fixer ---------- */
function brandFromHost(host) {
  const name = host.replace(/^www\./, "").split(".")[0].replace(/[-_]+/g, " ");
  return name.replace(/\b\w/g, (c) => c.toUpperCase());
}
function trimTo(text, max) {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
}
function renderFixer(d) {
  const p = d.page, brand = brandFromHost(d.hostname);
  const h1 = p.h1[0] || "";
  let sugTitle = p.title;
  if (!sugTitle || sugTitle.length < 30) sugTitle = trimTo((h1 || brand) + (h1 && !h1.toLowerCase().includes(brand.toLowerCase()) ? ` | ${brand}` : ""), 62);
  else if (sugTitle.length > 65) sugTitle = trimTo(sugTitle, 62);
  let sugMeta = p.description;
  if (!sugMeta || sugMeta.length < 70) sugMeta = trimTo(p.excerpt || `${brand} — visit ${d.hostname} to learn more.`, 158);
  else if (sugMeta.length > 170) sugMeta = trimTo(sugMeta, 158);
  const ogImage = p.ogImage || (d.origin + "/og-image.png");
  const headBlock =
`<!-- TrioForge AI fix pack for ${d.hostname} — paste inside <head> -->
<title>${sugTitle}</title>
<meta name="description" content="${sugMeta}">
<link rel="canonical" href="${d.finalUrl}">
<meta name="viewport" content="width=device-width, initial-scale=1">`;
  const ogBlock =
`<!-- Social share preview (Facebook, WhatsApp, X) -->
<meta property="og:type" content="website">
<meta property="og:title" content="${p.ogTitle || sugTitle}">
<meta property="og:description" content="${p.ogDesc || sugMeta}">
<meta property="og:url" content="${d.finalUrl}">
<meta property="og:image" content="${ogImage}">
<meta name="twitter:card" content="summary_large_image">`;
  const schemaBlock =
`<script type="application/ld+json">
${JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", name: brand, url: d.origin + "/" },
    { "@type": "Organization", name: brand, url: d.origin + "/" },
  ],
}, null, 2)}
<\/script>`;
  const robotsBlock =
`User-agent: *
Allow: /

Sitemap: ${d.origin}/sitemap.xml`;
  const today = new Date().toISOString().slice(0, 10);
  const sitemapBlock =
`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${d.origin}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <!-- Add one <url> block per important page (about, services, blog posts…) -->
</urlset>`;
  const blocks = [
    ["Title + meta description + canonical", "Suggested from your real page text — edit the words, keep the lengths.", headBlock],
    ["Open Graph share block", p.ogImage ? "Uses your existing share image." : "Create a 1200×630 image named og-image.png at your site root, or change the URL.", ogBlock],
    ["JSON-LD schema (brand labels for Google)", "Starter WebSite + Organization schema. Add logo/sameAs links when ready.", schemaBlock],
    ["robots.txt", "Save as robots.txt at your site root. Allows all crawlers + points to your sitemap.", robotsBlock],
    ["sitemap.xml starter", "Save as sitemap.xml at your site root, add your pages, then submit it in Google Search Console.", sitemapBlock],
  ];
  $("#fixerBody").innerHTML = `
    <p class="fineprint" style="margin-bottom:14px">Built for <b>${esc(d.hostname)}</b> from its live audit (score ${d.score}/100).
    Paste each block where its note says. Nothing is changed on your site automatically.</p>` +
    blocks.map(([title, note, code], i) => `
    <div class="fix-block">
      <div class="fix-head"><b>${esc(title)}</b><small>${esc(note)}</small>
        <button type="button" class="btn btn-ghost btn-small" data-copy="${i}">Copy</button></div>
      <pre>${esc(code)}</pre>
    </div>`).join("");
  $$("[data-copy]", $("#fixerBody")).forEach((b) =>
    b.addEventListener("click", () => copyText(blocks[Number(b.dataset.copy)][2], blocks[Number(b.dataset.copy)][0] + " copied")));
}

/* ---------- Writer ---------- */
const writerForm = $("#writerForm"), writerStatus = $("#writerStatus"), writerResult = $("#writerResult");
writerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const keyword = $("#writerKeyword").value.trim();
  const lang = $("#writerLang").value;
  const site = $("#writerSite").value.trim();
  if (keyword.length < 3) { setStatus(writerStatus, "Type a keyword or topic first — for example: best budget phone in Bangladesh", true); return; }
  const btn = $("#writerBtn");
  btn.disabled = true; btn.textContent = "Writer is drafting…";
  setStatus(writerStatus, "Writer Agent is building your brief…");
  try {
    const res = await fetch("/api/write", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ keyword, lang, site }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      lastBrief = { ...data, keyword };
      renderBrief(lastBrief);
      setStatus(writerStatus, "Brief ready ✓ — written by AI, check facts before publishing.", false, true);
    } else {
      // Honest fallback: clearly-labeled template brief, never disguised as AI.
      lastBrief = { ok: true, keyword, lang, source: "template", brief: templateBrief(keyword, lang, site) };
      renderBrief(lastBrief);
      setStatus(writerStatus, (data.code === "quota"
        ? "Today's free AI quota is used up (resets 00:00 UTC), so here is a template brief instead — clearly labeled below."
        : "The AI writer is unavailable right now, so here is a template brief instead — clearly labeled below."), true);
    }
  } catch {
    lastBrief = { ok: true, keyword, lang, source: "template", brief: templateBrief(keyword, lang, site) };
    renderBrief(lastBrief);
    setStatus(writerStatus, "Connection problem — here is a template brief instead, clearly labeled below.", true);
  } finally {
    btn.disabled = false; btn.textContent = "Write brief →";
  }
});

function templateBrief(keyword, lang, site) {
  const k = keyword;
  const bn = lang === "bn";
  const slug = k.toLowerCase().replace(/[^a-z0-9\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 60) || "blog-post";
  if (bn) return {
    intent: `যারা “${k}” লিখে খুঁজছেন, তারা সহজ ভাষায় নির্ভরযোগ্য উত্তর চান। সেরা অ্যাঙ্গেল: ধাপে ধাপে গাইড + সাধারণ ভুলগুলো।`,
    titles: [`${k} — সম্পূর্ণ গাইড (সহজ বাংলায়)`, `${k}: যা যা জানা দরকার`, `${k} নিয়ে সাধারণ ভুল ও সমাধান`],
    metaDescription: trimTo(`${k} নিয়ে সহজ বাংলায় সম্পূর্ণ গাইড — ধাপে ধাপে নিয়ম, টিপস আর সাধারণ প্রশ্নের উত্তর এক জায়গায়।`, 158),
    slug,
    outline: [
      { h2: `${k} কী এবং কেন দরকার`, points: ["সহজ সংজ্ঞা ২–৩ লাইনে", "কার জন্য উপকারী"] },
      { h2: "ধাপে ধাপে নিয়ম", points: ["প্রতিটা ধাপ আলাদা করে", "স্ক্রিনশট/উদাহরণ দিলে ভালো"] },
      { h2: "সাধারণ ভুলগুলো", points: ["নতুনরা যেখানে আটকায়", "প্রতিটার সমাধান"] },
      { h2: "টিপস ও সেরা অভ্যাস", points: ["অভিজ্ঞদের পরামর্শ", "কী এড়িয়ে চলবে"] },
      { h2: "শেষ কথা", points: ["মূল পয়েন্টের সারাংশ", "পরের পদক্ষেপ"] },
    ],
    faqs: [
      { q: `${k} শুরু করতে কী লাগবে?`, a: "মূল প্রয়োজনগুলো তালিকা করে সহজ ভাষায় উত্তর দাও।" },
      { q: `${k} করতে কত সময় লাগে?`, a: "বাস্তবসম্মত সময়ের ধারণা দাও, অতিরঞ্জিত প্রতিশ্রুতি নয়।" },
      { q: "নতুনদের জন্য কি এটা কঠিন?", a: "সৎ উত্তর দাও এবং সহজ শুরুর পথ দেখাও।" },
    ],
    internalLinks: ["তোমার মূল সার্ভিস/হোমপেজে লিংক দাও", "সম্পর্কিত আরেকটা ব্লগ পোস্টে লিংক দাও", "যোগাযোগ পেজে লিংক দাও"],
    wordTarget: "১,২০০–১,৮০০ শব্দ — বিষয়টা পুরোপুরি কভার করতে যথেষ্ট, অপ্রয়োজনীয় লম্বা নয়।",
  };
  return {
    intent: `People searching “${k}” want a clear, trustworthy answer they can act on. Best angle: a step-by-step guide plus the mistakes to avoid.`,
    titles: [`${cap(k)}: The Complete Beginner-Friendly Guide`, `${cap(k)} — What You Need to Know`, `${cap(k)}: Common Mistakes and How to Avoid Them`],
    metaDescription: trimTo(`Everything about ${k} in one clear guide — step-by-step instructions, practical tips and answers to common questions.`, 158),
    slug,
    outline: [
      { h2: `What is ${k} and why it matters`, points: ["Plain definition in 2–3 lines", "Who it helps and when"] },
      { h2: "Step-by-step: how to do it", points: ["One numbered step at a time", "Add a real example or screenshot"] },
      { h2: "Common mistakes to avoid", points: ["Where beginners get stuck", "The fix for each one"] },
      { h2: "Pro tips and best practices", points: ["Advice from experience", "What to skip entirely"] },
      { h2: "Final thoughts", points: ["Recap the key points", "One clear next step for the reader"] },
    ],
    faqs: [
      { q: `What do I need to get started with ${k}?`, a: "List the real requirements in plain words." },
      { q: `How long does ${k} take?`, a: "Give an honest time range — no exaggerated promises." },
      { q: `Is ${k} hard for beginners?`, a: "Answer honestly and show the easiest starting path." },
    ],
    internalLinks: [
      `Link to your main service/homepage${site ? " on " + site : ""} with descriptive anchor text`,
      "Link to one related blog post on your site",
      "Link to your contact page at the end",
    ],
    wordTarget: "1,200–1,800 words — enough to cover the topic fully without padding.",
  };
}
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function faqSchema(faqs) {
  return `<script type="application/ld+json">\n${JSON.stringify({
    "@context": "https://schema.org", "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  }, null, 2)}\n<\/script>`;
}
function briefMarkdown(b) {
  const br = b.brief;
  return `# Blog brief: ${b.keyword}\nSource: ${b.source === "ai" ? "AI-written (check facts)" : "Template brief"}\n\n` +
    `## Search intent\n${br.intent}\n\n## Title options\n${br.titles.map((t) => "- " + t).join("\n")}\n\n` +
    `## Meta description\n${br.metaDescription}\n\n## URL slug\n/${br.slug}/\n\n## Outline\n` +
    br.outline.map((o) => `### ${o.h2}\n${o.points.map((p) => "- " + p).join("\n")}`).join("\n\n") +
    `\n\n## FAQs\n${br.faqs.map((f) => `**Q: ${f.q}**\nA: ${f.a}`).join("\n\n")}\n\n## FAQ schema code\n\`\`\`html\n${faqSchema(br.faqs)}\n\`\`\`\n\n` +
    `## Internal links\n${br.internalLinks.map((l) => "- " + l).join("\n")}\n\n## Length\n${br.wordTarget}\n`;
}
function renderBrief(b) {
  const br = b.brief;
  writerResult.hidden = false;
  writerResult.innerHTML = `
  <article class="brief">
    <span class="source-tag ${b.source === "template" ? "template" : ""}">${b.source === "ai" ? "✦ AI-written brief — check facts before publishing" : "Template brief (not AI-written)"}</span>
    <h3>What the searcher wants</h3><p>${esc(br.intent)}</p>
    <h3>Title options <small>(pick one, under 65 characters)</small></h3>
    <ol>${br.titles.map((t) => `<li><b>${esc(t)}</b> <small>(${t.length} chars)</small></li>`).join("")}</ol>
    <h3>Meta description</h3><p>${esc(br.metaDescription)} <small>(${br.metaDescription.length} chars)</small></p>
    <h3>URL slug</h3><p><code>/${esc(br.slug)}/</code></p>
    <h3>Outline</h3>
    ${br.outline.map((o) => `<p style="margin-top:10px"><b>H2 · ${esc(o.h2)}</b></p><ul>${o.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`).join("")}
    <h3>FAQs</h3>
    ${br.faqs.map((f) => `<p style="margin-top:8px"><b>Q: ${esc(f.q)}</b><br>A: ${esc(f.a)}</p>`).join("")}
    <div class="fix-block" style="margin-top:14px">
      <div class="fix-head"><b>FAQ schema code</b><small>Paste in the article page — helps Google show your Q&amp;As.</small>
      <button type="button" class="btn btn-ghost btn-small" id="faqCopyBtn">Copy</button></div>
      <pre>${esc(faqSchema(br.faqs))}</pre>
    </div>
    <h3>Internal links to add</h3>
    <ul>${br.internalLinks.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
    <h3>Recommended length</h3><p>${esc(br.wordTarget)}</p>
    <div class="export-row">
      <button type="button" class="btn btn-ghost" id="briefCopyBtn">Copy whole brief (Markdown)</button>
      <button type="button" class="btn btn-ghost" id="briefDlBtn">⬇ Download brief (.md)</button>
      <button type="button" class="btn btn-ghost" id="briefTaskBtn">＋ Add “write this article” to tasks</button>
    </div>
  </article>`;
  $("#faqCopyBtn").addEventListener("click", () => copyText(faqSchema(br.faqs), "FAQ schema copied"));
  $("#briefCopyBtn").addEventListener("click", () => copyText(briefMarkdown(b), "Brief copied"));
  $("#briefDlBtn").addEventListener("click", () => download(`brief-${br.slug || "article"}.md`, briefMarkdown(b), "text/markdown;charset=utf-8"));
  $("#briefTaskBtn").addEventListener("click", () => {
    const added = addTasks([{ text: `Write article: “${br.titles[0] || b.keyword}” (/${br.slug}/)`, source: "Writer" }]);
    toast(added ? "Added to your task board ✓" : "Already on your board.");
  });
}

/* ---------- Search Console CSV ---------- */
const SAMPLE_CSV =
`Query,Clicks,Impressions,CTR,Position
SAMPLE free video downloader,42,3100,1.35%,11.2
SAMPLE download facebook video,18,1450,1.24%,9.8
SAMPLE video downloader app,9,980,0.92%,14.6
SAMPLE how to save reels offline,25,760,3.29%,7.4
SAMPLE mp4 downloader online,3,640,0.47%,18.1
SAMPLE best free downloader 2026,12,410,2.93%,12.9
SAMPLE save2offline,88,210,41.9%,1.3
SAMPLE offline video saver,5,520,0.96%,16.4`;

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", inQ = false;
  const s = String(text).replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQ) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cell += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === "," || ch === "\t" || ch === ";") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}
function analyseGsc(text, isSample) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("That CSV looks empty. Export Performance → Queries from Search Console and try again.");
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const find = (...names) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const qi = find("quer", "keyword", "page", "url");
  const ci = find("click"), ii = find("impression"), ti = find("ctr"), pi = find("position");
  if (qi < 0 || ci < 0 || ii < 0 || pi < 0) {
    throw new Error("We could not find the expected columns (Query, Clicks, Impressions, CTR, Position). In Search Console: Performance → Export → CSV, then upload the Queries file.");
  }
  const num = (v) => parseFloat(String(v || "").replace(/[%,\s]/g, "")) || 0;
  const data = rows.slice(1).map((r) => ({
    query: (r[qi] || "").trim(),
    clicks: num(r[ci]), impressions: num(r[ii]),
    ctr: ti >= 0 ? num(r[ti]) : (num(r[ii]) ? (num(r[ci]) / num(r[ii])) * 100 : 0),
    position: num(r[pi]),
  })).filter((d) => d.query && d.impressions > 0);
  if (!data.length) throw new Error("No usable rows found — every row needs a query and impressions above 0.");

  const striking = data.filter((d) => d.position >= 8 && d.position <= 20)
    .sort((a, b) => b.impressions - a.impressions).slice(0, 10);
  const lowCtr = data.filter((d) => d.impressions >= 100 && d.ctr < 2 && d.position <= 20)
    .sort((a, b) => b.impressions - a.impressions).slice(0, 10);
  const top = [...data].sort((a, b) => b.clicks - a.clicks).slice(0, 5);
  const totals = data.reduce((t, d) => ({ clicks: t.clicks + d.clicks, impressions: t.impressions + d.impressions }), { clicks: 0, impressions: 0 });
  return { data, striking, lowCtr, top, totals, isSample };
}
function gscTable(title, note, rows, emptyMsg) {
  return `<h3 style="margin-top:18px">${esc(title)}</h3><p class="fineprint">${esc(note)}</p>` +
    (rows.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Query</th><th class="num">Clicks</th><th class="num">Impressions</th><th class="num">CTR</th><th class="num">Avg. position</th></tr></thead>
      <tbody>${rows.map((d) => `<tr><td>${esc(d.query)}</td><td class="num">${fmt(d.clicks)}</td>
        <td class="num">${fmt(d.impressions)}</td><td class="num">${d.ctr.toFixed(2)}%</td>
        <td class="num">${d.position.toFixed(1)}</td></tr>`).join("")}</tbody></table></div>`
      : `<div class="empty-state"><p>${esc(emptyMsg)}</p></div>`);
}
function renderGsc(g) {
  lastGsc = g;
  const box = $("#gscResult");
  box.hidden = false;
  box.innerHTML = `
    ${g.isSample ? `<p class="sample-banner">SAMPLE DATA — invented numbers for trying the tool. Upload your real Search Console CSV for your own opportunities.</p>` : ""}
    <div class="fact-grid">
      <div class="fact"><small>Queries analysed</small><b>${fmt(g.data.length)}</b></div>
      <div class="fact"><small>Total clicks (in file)</small><b>${fmt(g.totals.clicks)}</b></div>
      <div class="fact"><small>Total impressions (in file)</small><b>${fmt(g.totals.impressions)}</b></div>
      <div class="fact"><small>Striking-distance chances</small><b>${g.striking.length}</b></div>
    </div>
    ${gscTable("🎯 Striking distance — almost on page 1 (position 8–20)",
      "These already rank near page 1. Improve the page (better title, more depth, internal links) and a small push can bring real clicks.",
      g.striking, "No keywords in position 8–20 in this file yet. Keep publishing — new pages usually appear here first.")}
    ${gscTable("👀 Seen a lot, clicked rarely (high impressions, CTR under 2%)",
      "Google shows you, but people choose someone else. Rewrite the title and meta description to sell the click.",
      g.lowCtr, "No high-impression low-CTR queries found — your titles are doing their job.")}
    ${gscTable("🏆 Your current winners (most clicks)",
      "Protect these: keep the pages fresh and link from them to your striking-distance pages.",
      g.top, "No clicks in this file yet.")}
    <button type="button" class="btn btn-primary" id="gscTasksBtn">＋ Turn top opportunities into tasks</button>`;
  $("#gscTasksBtn").addEventListener("click", () => {
    const items = [
      ...g.striking.slice(0, 5).map((d) => ({
        text: `Push “${d.query}” from position ${d.position.toFixed(1)} to page 1: improve its page + add internal links (${fmt(d.impressions)} impressions waiting).`,
        source: g.isSample ? "GSC SAMPLE" : "Search Console",
      })),
      ...g.lowCtr.slice(0, 3).map((d) => ({
        text: `Rewrite title/meta for “${d.query}” — ${fmt(d.impressions)} impressions but only ${d.ctr.toFixed(2)}% CTR.`,
        source: g.isSample ? "GSC SAMPLE" : "Search Console",
      })),
    ];
    const added = addTasks(items);
    toast(added ? `${added} task(s) added ✓` : "Those tasks are already on your board.");
    $("#tasks").scrollIntoView({ behavior: "smooth" });
  });
}
function handleGscText(text, isSample) {
  try {
    const g = analyseGsc(text, isSample);
    renderGsc(g);
    setStatus($("#gscStatus"), isSample
      ? "Sample analysed — this is how your real data will look."
      : `Analysed ${fmt(g.data.length)} queries from your file. Nothing was uploaded — it was read in your browser.`, false, true);
  } catch (err) {
    setStatus($("#gscStatus"), String(err.message || err), true);
  }
}
$("#gscSampleBtn").addEventListener("click", () => handleGscText(SAMPLE_CSV, true));
$("#gscSampleDl").addEventListener("click", () => download("trioforge-sample-gsc.csv", SAMPLE_CSV, "text/csv;charset=utf-8"));
$("#gscPasteBtn").addEventListener("click", () => {
  const v = $("#gscPaste").value.trim();
  if (!v) { setStatus($("#gscStatus"), "Paste your CSV rows first, or tap “Try with sample data”.", true); return; }
  handleGscText(v, false);
});
const gscFile = $("#gscFile"), gscDrop = $("#gscDrop");
gscFile.addEventListener("change", () => { if (gscFile.files[0]) readGscFile(gscFile.files[0]); });
["dragover", "dragenter"].forEach((ev) => gscDrop.addEventListener(ev, (e) => { e.preventDefault(); gscDrop.classList.add("drag"); }));
["dragleave", "drop"].forEach((ev) => gscDrop.addEventListener(ev, (e) => { e.preventDefault(); gscDrop.classList.remove("drag"); }));
gscDrop.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) readGscFile(f); });
function readGscFile(f) {
  if (f.size > 5 * 1024 * 1024) { setStatus($("#gscStatus"), "That file is over 5 MB — export a shorter date range from Search Console.", true); return; }
  f.text().then((t) => handleGscText(t, false))
    .catch(() => setStatus($("#gscStatus"), "Could not read that file. Make sure it is the CSV export from Search Console.", true));
}

/* ---------- Tasks, weekly plan, history ---------- */
function addTasks(items) {
  let added = 0;
  for (const it of items) {
    const key = (it.source + "|" + it.text).toLowerCase();
    if (tasks.some((t) => (t.source + "|" + t.text).toLowerCase() === key)) continue;
    tasks.unshift({ id: Date.now() + Math.random(), text: it.text, source: it.source || "Manual", done: false, at: new Date().toISOString() });
    added++;
  }
  if (added) { store.set("tf-tasks", tasks); renderTasks(); }
  return added;
}
function renderTasks() {
  const box = $("#taskList");
  if (!tasks.length) {
    box.innerHTML = `<div class="empty-state"><p><b>No tasks yet.</b></p>
      <p>Run an audit above and tap “Add problems to task board” — your first week plans itself.</p></div>`;
  } else {
    box.innerHTML = tasks.map((t) => `
      <div class="task ${t.done ? "done" : ""}">
        <input type="checkbox" data-task="${t.id}" ${t.done ? "checked" : ""} aria-label="Mark done: ${esc(t.text)}">
        <div class="t-body"><span class="t-src">${esc(t.source)}</span><br><span class="t-text">${esc(t.text)}</span></div>
        <button type="button" class="t-del" data-del="${t.id}" aria-label="Delete task">✕</button>
      </div>`).join("");
    $$("[data-task]", box).forEach((cb) => cb.addEventListener("change", () => {
      const t = tasks.find((x) => String(x.id) === cb.dataset.task);
      if (t) { t.done = cb.checked; store.set("tf-tasks", tasks); renderTasks(); }
    }));
    $$("[data-del]", box).forEach((b) => b.addEventListener("click", () => {
      tasks = tasks.filter((x) => String(x.id) !== b.dataset.del);
      store.set("tf-tasks", tasks); renderTasks();
    }));
  }
  renderWeeklyPlan();
}
function renderWeeklyPlan() {
  const open = tasks.filter((t) => !t.done);
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const perDay = Math.max(1, Math.ceil(open.length / 5));
  $("#weeklyPlan").innerHTML = days.map((day, i) => {
    let content;
    if (i < 5) {
      const slice = open.slice(i * perDay, (i + 1) * perDay);
      content = slice.length ? slice.map((t) => esc(t.text)).join("<br>") : `<span class="rest">Free — write or improve one article.</span>`;
    } else if (i === 5) content = `<span class="rest">Re-run the audit and compare your score.</span>`;
    else content = `<span class="rest">Rest. SEO compounds while you sleep. 🌿</span>`;
    return `<div class="plan-day"><b>${day}</b><span>${content}</span></div>`;
  }).join("") + (open.length ? `<p class="fineprint">${open.length} open task(s), spread across the week — about ${perDay} per weekday.</p>`
    : `<p class="fineprint">No open tasks. Run an audit to fill your week.</p>`);
}
$("#addTaskForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("#addTaskInput").value.trim();
  if (!v) return;
  addTasks([{ text: v, source: "Manual" }]);
  $("#addTaskInput").value = "";
});
$("#clearDoneBtn").addEventListener("click", () => {
  const before = tasks.length;
  tasks = tasks.filter((t) => !t.done);
  store.set("tf-tasks", tasks); renderTasks();
  toast(before === tasks.length ? "No finished tasks to clear." : "Finished tasks cleared ✓");
});

function renderHistory() {
  const box = $("#historyBox");
  if (!history.length) {
    box.innerHTML = `<div class="empty-state"><p>No audits yet in this browser.<br>Your score trend will appear here.</p></div>`;
    return;
  }
  const latestHost = history[0].hostname;
  const trend = history.filter((h) => h.hostname === latestHost).slice(0, 12).reverse();
  let spark = "";
  if (trend.length > 1) {
    const w = 320, hgt = 64, pad = 8;
    const pts = trend.map((h, i) => [
      pad + (i / (trend.length - 1)) * (w - pad * 2),
      hgt - pad - (h.score / 100) * (hgt - pad * 2),
    ]);
    spark = `<svg class="spark" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}" role="img"
      aria-label="Score trend for ${esc(latestHost)}: ${trend.map((h) => h.score).join(", ")}">
      <polyline fill="none" stroke="#14532d" stroke-width="2.5" stroke-linejoin="round"
        points="${pts.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ")}"/>
      ${pts.map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.5" fill="#e8871e"/>`).join("")}
    </svg><p class="fineprint">Score trend for ${esc(latestHost)} (oldest → newest, real audits only).</p>`;
  }
  box.innerHTML = spark + history.slice(0, 8).map((h) => `
    <div class="history-row"><span class="h-score">${h.score}/100</span>
      <b>${esc(h.hostname)}</b><small>${new Date(h.at).toLocaleString()}</small></div>`).join("");
}

/* ---------- Export ---------- */
function reportMarkdown() {
  let md = `# TrioForge AI — SEO report\nGenerated ${new Date().toLocaleString()}\n`;
  if (lastAudit) {
    const d = lastAudit;
    md += `\n## Audit: ${d.hostname} — ${d.score}/100 (${d.grade})\nURL: ${d.finalUrl}\nChecked: ${new Date(d.fetchedAt).toLocaleString()}\n` +
      `Passed ${d.counts.pass} · Improve ${d.counts.warn} · Fix ${d.counts.fail}\n\n` +
      d.checks.map((c) => `- [${c.status === "pass" ? "x" : " "}] **${c.label}** (${c.status}, ${c.earned}/${c.max}) — ${c.detail}${c.status !== "pass" ? `\n  Fix: ${c.fix}` : ""}`).join("\n") + "\n";
  } else md += `\n## Audit\nNo audit run yet.\n`;
  if (lastGsc) {
    md += `\n## Search Console opportunities${lastGsc.isSample ? " (SAMPLE DATA)" : ""}\n` +
      `Queries analysed: ${lastGsc.data.length} · Clicks: ${lastGsc.totals.clicks} · Impressions: ${lastGsc.totals.impressions}\n\n` +
      `### Striking distance (position 8–20)\n` +
      (lastGsc.striking.map((d) => `- ${d.query} — pos ${d.position.toFixed(1)}, ${d.impressions} impressions, CTR ${d.ctr.toFixed(2)}%`).join("\n") || "- none") +
      `\n\n### High impressions, low CTR\n` +
      (lastGsc.lowCtr.map((d) => `- ${d.query} — ${d.impressions} impressions, CTR ${d.ctr.toFixed(2)}%`).join("\n") || "- none") + "\n";
  }
  if (lastBrief) md += `\n## Writer brief\n\n${briefMarkdown(lastBrief)}\n`;
  md += `\n## Tasks\n` + (tasks.length
    ? tasks.map((t) => `- [${t.done ? "x" : " "}] (${t.source}) ${t.text}`).join("\n")
    : "- No tasks yet.") + `\n\n---\nTrioForge AI — real checks only, no fake numbers. https://trioforge.moinulstudio.xyz/\n`;
  return md;
}
$("#exportMdBtn").addEventListener("click", () => download("trioforge-seo-report.md", reportMarkdown(), "text/markdown;charset=utf-8"));
$("#copyMdBtn").addEventListener("click", () => copyText(reportMarkdown(), "Report copied"));
$("#printBtn").addEventListener("click", () => window.print());

/* ---------- init ---------- */
applyLang();
renderTasks();
renderHistory();
if (lastAudit && lastAudit.checks) { renderAudit(lastAudit); renderFixer(lastAudit); }
