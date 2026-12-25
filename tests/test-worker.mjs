import worker from "../_worker.js";
const env = { ASSETS: { fetch: async () => new Response("static", {status:200}) } };
async function audit(url){
  const r = await worker.fetch(new Request("https://trioforge-ai.pages.dev/api/audit",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url})}), env);
  const d = await r.json();
  console.log(url, "HTTP", r.status, d.ok ? `score=${d.score} pass=${d.counts.pass} warn=${d.counts.warn} fail=${d.counts.fail} ms=${d.responseMs} title="${d.page.title}" sitemap=${d.sitemap.found}/${d.sitemap.urlCount} robots=${d.robots.found}` : "ERROR: "+d.error);
  if(d.ok) console.log("  problems:", d.checks.filter(c=>c.status!=="pass").map(c=>c.id+":"+c.status).join(", ")||"none");
  return d;
}
await audit("stranmeet.pages.dev");
await audit("cubesolve-01p.pages.dev");
await audit("http://127.0.0.1/admin");
await audit("not a url !!!");
await audit("https://this-domain-should-not-exist-xyz123.com");
const h = await worker.fetch(new Request("https://trioforge-ai.pages.dev/api/health"), env);
console.log("health", h.status, await h.text());
