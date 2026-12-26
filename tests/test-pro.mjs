import worker from "../_worker.js";
const store = new Map();
const KV = {
  get: async (k) => store.get(k) ?? null,
  put: async (k, v) => { store.set(k, v); },
  delete: async (k) => { store.delete(k); },
};
const env = { TF_KV: KV, ADMIN_KEY: "test-admin-key-123",
  ASSETS: { fetch: async () => new Response("<html>static</html>", { status: 200,
    headers: { "content-type": "text/html" } }) } };
let pass = 0, fail = 0;
const check = (name, cond, extra = "") => {
  console.log((cond ? "PASS " : "FAIL ") + name + (extra ? " — " + extra : ""));
  cond ? pass++ : fail++;
};
async function call(path, { method = "POST", body, cookie, headers = {} } = {}) {
  const r = await worker.fetch(new Request("https://trioforge-ai.pages.dev" + path, {
    method, headers: { "content-type": "application/json", "x-tf-client": "web",
      ...(cookie ? { cookie } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined }), env);
  const d = await r.json().catch(() => ({}));
  return { status: r.status, d, headers: r.headers };
}
// SSRF blocks
for (const u of ["http://127.0.0.1/admin", "http://169.254.169.254/latest/meta-data/",
                 "http://2130706433/", "http://0x7f000001/", "http://metadata.google.internal/",
                 "http://10.0.0.5/", "https://example.com:8080/"]) {
  const r = await call("/api/audit", { body: { url: u } });
  check("SSRF block " + u, r.status === 400, r.d.error);
}
// register + login + cookie flags
let r = await call("/api/auth/register", { body: { email: "Buyer@Example.com", password: "long-password-1" } });
check("register", r.status === 200 && r.d.user.plan === "free", JSON.stringify(r.d));
const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
check("cookie HttpOnly+Secure+SameSite", /HttpOnly/.test(r.headers.get("set-cookie")) &&
  /Secure/.test(r.headers.get("set-cookie")) && /SameSite=Lax/.test(r.headers.get("set-cookie")));
r = await call("/api/auth/register", { body: { email: "buyer@example.com", password: "long-password-1" } });
check("duplicate register 409", r.status === 409);
r = await call("/api/auth/login", { body: { email: "buyer@example.com", password: "wrong-password" } });
check("wrong password 401 generic", r.status === 401 && !/exist/i.test(r.d.error));
r = await call("/api/auth/login", { body: { email: "nobody@example.com", password: "long-password-1" } });
check("unknown email same 401", r.status === 401);
// CSRF: no x-tf-client header
{
  const res = await worker.fetch(new Request("https://trioforge-ai.pages.dev/api/auth/login",
    { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "buyer@example.com", password: "long-password-1" }) }), env);
  check("CSRF header required", res.status === 403);
}
// gating
r = await call("/api/full-audit", { body: { url: "example.com" } });
check("full-audit no login 401", r.status === 401);
r = await call("/api/full-audit", { body: { url: "example.com" }, cookie });
check("full-audit free plan 402", r.status === 402);
r = await call("/api/compare", { body: { urlA: "example.com", urlB: "example.org" }, cookie });
check("compare free plan 402", r.status === 402);
// payment submit + admin approve (existing account)
r = await call("/api/pay/submit", { cookie, body: { plan: "pro", method: "bkash", txid: "TRX123456", email: "buyer@example.com" } });
check("pay submit", r.status === 200 && !!r.d.id, JSON.stringify(r.d));
const payId = r.d.id;
r = await call("/api/admin/payments", { method: "GET", headers: { "x-admin-key": "wrong" } });
check("admin wrong key 401", r.status === 401);
r = await call("/api/admin/payments", { method: "GET", headers: { "x-admin-key": "test-admin-key-123" } });
check("admin list", r.status === 200 && r.d.payments.length === 1);
r = await call("/api/admin/approve", { headers: { "x-admin-key": "test-admin-key-123" }, body: { id: payId } });
check("admin approve activates account", r.status === 200 && !r.d.activationCode);
r = await call("/api/auth/me", { method: "GET", cookie });
check("plan now pro", r.d.user.plan === "pro" && r.d.user.planUntil > Date.now());
// pro tools real fetch
r = await call("/api/full-audit", { cookie, body: { url: "trioforge-ai.pages.dev" } });
check("full-audit pro works", r.status === 200 && r.d.ok && r.d.pagesAudited >= 1,
  "pages=" + r.d.pagesAudited + " avg=" + r.d.average);
r = await call("/api/compare", { cookie, body: { urlA: "trioforge-ai.pages.dev", urlB: "example.com" } });
check("compare pro works", r.status === 200 && r.d.ok && !!r.d.winner,
  r.d.a?.score + " vs " + r.d.b?.score);
r = await call("/api/history", { method: "GET", cookie });
check("history saved", r.status === 200 && r.d.history.length >= 1);
// guest payment -> activation code -> redeem once
r = await call("/api/pay/submit", { body: { plan: "starter", method: "binance-usdt", txid: "0xabc123", email: "guest@example.com" } });
const guestPay = r.d.id;
r = await call("/api/admin/approve", { headers: { "x-admin-key": "test-admin-key-123" }, body: { id: guestPay } });
check("guest approve gives code", r.status === 200 && /^TF-/.test(r.d.activationCode || ""), r.d.activationCode);
const code = r.d.activationCode;
r = await call("/api/auth/register", { body: { email: "guest@example.com", password: "long-password-2" } });
const cookie2 = (r.headers.get("set-cookie") || "").split(";")[0];
r = await call("/api/activate", { cookie: cookie2, body: { code } });
check("code redeem", r.status === 200 && r.d.user.plan === "starter");
r = await call("/api/activate", { cookie: cookie2, body: { code } });
check("code one-time only", r.status === 400);
// security headers on page + api
{
  const res = await worker.fetch(new Request("https://trioforge-ai.pages.dev/"), env);
  const h = res.headers;
  check("CSP", (h.get("content-security-policy") || "").includes("frame-ancestors 'none'"));
  check("HSTS", (h.get("strict-transport-security") || "").includes("max-age=31536000"));
  check("X-Frame DENY", h.get("x-frame-options") === "DENY");
  check("nosniff", h.get("x-content-type-options") === "nosniff");
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
