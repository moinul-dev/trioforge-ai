/* TrioForge AI — account, Pro tools, manual checkout, admin.
   All gating is enforced again on the server; this file only
   shows/hides UI. No secrets here. */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let me = null;

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || "GET",
      headers: { "content-type": "application/json", "x-tf-client": "web", ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || "Something went wrong."); e.code = data.code; throw e; }
    return data;
  }
  function status(el, msg, err) {
    if (!el) return;
    el.textContent = msg || "";
    el.className = "status" + (err ? " err" : msg ? " ok" : "");
  }
  const isPro = () => me && (me.plan === "starter" || me.plan === "pro");

  /* ---------- account ---------- */
  function renderAccount() {
    const box = $("#accountBox");
    if (!box) return;
    if (!me) {
      box.innerHTML = `
        <form id="authForm" class="auth-form">
          <input id="authEmail" type="email" autocomplete="email" placeholder="you@example.com" required>
          <input id="authPass" type="password" autocomplete="current-password"
                 placeholder="Password (10+ characters)" minlength="10" required>
          <button class="btn btn-primary" type="submit" data-mode="login">Log in</button>
          <button class="btn btn-ghost" type="submit" data-mode="register">Create free account</button>
        </form>
        <p class="fineprint">Free account = your plan, score history and Pro tools live here.
        Passwords are stored only as a strong hash — we never see them.</p>`;
      let mode = "login";
      box.querySelectorAll("button[data-mode]").forEach((b) =>
        b.addEventListener("click", () => { mode = b.dataset.mode; }));
      $("#authForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const st = $("#accountStatus");
        status(st, mode === "login" ? "Logging in…" : "Creating your account…");
        try {
          const d = await api("/api/auth/" + mode, { method: "POST",
            body: { email: $("#authEmail").value.trim(), password: $("#authPass").value } });
          me = d.user; renderAccount(); renderProGate();
          status(st, "Welcome, " + me.email + " — plan: " + me.plan.toUpperCase());
        } catch (err) { status(st, err.message, true); }
      });
    } else {
      const until = me.planUntil ? new Date(me.planUntil).toLocaleDateString() : null;
      box.innerHTML = `
        <div class="account-row">
          <span><b>${esc(me.email)}</b> · Plan: <b class="plan-badge">${esc(me.plan.toUpperCase())}</b>
          ${until ? "· active until " + esc(until) : ""}</span>
          <button class="btn btn-ghost btn-small" id="logoutBtn" type="button">Log out</button>
        </div>
        <form id="activateForm" class="auth-form">
          <input id="activateCode" type="text" placeholder="Activation code (TF-XXXX-XXXX)" autocomplete="off">
          <button class="btn btn-ghost" type="submit">Activate code</button>
        </form>`;
      $("#logoutBtn").addEventListener("click", async () => {
        await api("/api/auth/logout", { method: "POST", body: {} }).catch(() => {});
        me = null; renderAccount(); renderProGate();
      });
      $("#activateForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const st = $("#accountStatus");
        try {
          const d = await api("/api/activate", { method: "POST",
            body: { code: $("#activateCode").value.trim() } });
          me = d.user; renderAccount(); renderProGate();
          status(st, "Activated! Your plan is now " + me.plan.toUpperCase() + ".");
        } catch (err) { status(st, err.message, true); }
      });
    }
    const badge = $("#planBadge");
    if (badge) badge.textContent = me ? me.plan.toUpperCase() + " plan" : "Free · login for Pro";
  }

  function renderProGate() {
    const lock = $("#proLock");
    if (lock) lock.hidden = !!isPro();
    document.querySelectorAll("[data-pro]").forEach((el) => {
      el.classList.toggle("locked", !isPro());
    });
  }

  /* ---------- Pro tools ---------- */
  function gateMsg(err, el) {
    if (err.code === "login") status(el, "Log in above first, then run this.", true);
    else if (err.code === "upgrade") status(el, "This is a paid feature — pick Starter or Pro in Pricing below.", true);
    else status(el, err.message, true);
  }
  const fullForm = $("#fullAuditForm");
  if (fullForm) fullForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const st = $("#fullStatus"), out = $("#fullResult");
    status(st, "Crawling your sitemap and auditing each page — this can take a minute…");
    out.hidden = true;
    try {
      const d = await api("/api/full-audit", { method: "POST",
        body: { url: $("#fullUrl").value.trim() } });
      status(st, `Done — ${d.pagesAudited} page(s), average score ${d.average}/100.`);
      out.innerHTML = `<div class="pro-summary">Homepage <b>${d.homeScore}/100</b> ·
        Site average <b>${d.average}/100</b> · ${d.pagesAudited} pages audited</div>` +
        d.pages.map((p) => `<div class="pro-row">
          <span class="pro-score">${p.score === null ? "—" : p.score}</span>
          <span class="pro-url">${esc(p.url)}${p.error ? " · " + esc(p.error) : ""}
          ${p.problems && p.problems.length ? `<br><small>Fix: ${esc(p.problems.join(", "))}</small>` : ""}</span>
        </div>`).join("") + `<p class="fineprint">${esc(d.note)}</p>`;
      out.hidden = false;
      loadHistory();
    } catch (err) { gateMsg(err, st); }
  });

  const cmpForm = $("#compareForm");
  if (cmpForm) cmpForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const st = $("#compareStatus"), out = $("#compareResult");
    status(st, "Auditing both sites side by side…");
    out.hidden = true;
    try {
      const d = await api("/api/compare", { method: "POST", body: {
        urlA: $("#cmpA").value.trim(), urlB: $("#cmpB").value.trim() } });
      const win = d.winner === "tie" ? "It's a tie." :
        (d.winner === "a" ? d.a.hostname : d.b.hostname) + " is ahead.";
      status(st, "Done. " + win);
      const col = (x, label) => `<div class="cmp-col"><h4>${esc(label)}</h4>
        <div class="cmp-score">${x.score}<small>/100 · ${esc(x.grade)}</small></div>
        <p>${esc(x.hostname)} · ${x.responseMs} ms</p>
        ${x.categories.map((c) => `<div class="pro-row"><span>${esc(c.category)}</span>
          <b>${c.earned}/${c.max}</b></div>`).join("")}</div>`;
      const rows = d.a.checks.map((c, i) => {
        const o = d.b.checks[i];
        return `<div class="pro-row cmp-check"><span>${esc(c.label)}</span>
          <b class="${c.earned > o.earned ? "win" : ""}">${c.earned}/${c.max}</b>
          <b class="${o.earned > c.earned ? "win" : ""}">${o.earned}/${o.max}</b></div>`;
      }).join("");
      out.innerHTML = `<div class="cmp-grid">${col(d.a, "Your site")}${col(d.b, "Competitor")}</div>${rows}`;
      out.hidden = false;
    } catch (err) { gateMsg(err, st); }
  });

  async function loadHistory() {
    const out = $("#historyResult");
    if (!out || !isPro()) return;
    try {
      const d = await api("/api/history");
      if (!d.history.length) { out.innerHTML = "<p class='fineprint'>No saved scores yet — run a full-site audit.</p>"; return; }
      const byHost = {};
      d.history.forEach((h) => { (byHost[h.hostname] = byHost[h.hostname] || []).push(h); });
      out.innerHTML = Object.entries(byHost).map(([host, rows]) => {
        const latest = rows[0];
        const due = Date.now() - new Date(latest.at).getTime() > 7 * 24 * 3600 * 1000;
        return `<div class="pro-row"><span><b>${esc(host)}</b> — latest ${latest.score}/100
          (${new Date(latest.at).toLocaleDateString()})${due ? " · <b>weekly re-check due</b>" : ""}
          <br><small>${rows.slice(0, 8).map((r) =>
            new Date(r.at).toLocaleDateString() + ": " + r.score).join(" → ")}</small></span>
          <button class="btn btn-ghost btn-small" data-recheck="${esc(latest.url)}" type="button">Re-check now</button></div>`;
      }).join("");
      out.querySelectorAll("[data-recheck]").forEach((b) => b.addEventListener("click", () => {
        $("#fullUrl").value = b.dataset.recheck;
        fullForm.requestSubmit();
      }));
    } catch (err) { /* history is best-effort UI */ }
  }
  const histBtn = $("#historyBtn");
  if (histBtn) histBtn.addEventListener("click", async () => {
    if (!isPro()) { gateMsg({ code: me ? "upgrade" : "login" }, $("#historyStatus")); return; }
    status($("#historyStatus"), "Loading your saved scores…");
    await loadHistory();
    status($("#historyStatus"), "");
  });

  const pdfBtn = $("#pdfReportBtn");
  if (pdfBtn) pdfBtn.addEventListener("click", () => {
    if (!isPro()) { gateMsg({ code: me ? "upgrade" : "login" }, $("#historyStatus")); return; }
    document.body.classList.add("printing-report");
    window.print();
    setTimeout(() => document.body.classList.remove("printing-report"), 500);
  });

  /* ---------- checkout (manual payment) ---------- */
  const PAY = window.TF_PAYMENT || {};
  const ready = (v) => v && !String(v).startsWith("PLACEHOLDER");
  const METHODS = [
    ["binance-usdt", "Binance USDT (international)", () =>
      ready(PAY.binanceUsdtAddress)
        ? `Send USDT to this Binance address on network <b>${esc(PAY.binanceNetwork)}</b> only:<br><code>${esc(PAY.binanceUsdtAddress)}</code><br>Wrong network = lost funds. Then paste the transaction ID (TxID) below.`
        : "Binance USDT details are being set up — email " + esc(PAY.supportEmail) + " and we will send them."],
    ["payoneer", "Payoneer USD (international)", () =>
      ready(PAY.payoneerEmail)
        ? `Send USD to Payoneer: <b>${esc(PAY.payoneerEmail)}</b><br>${esc(PAY.payoneerAccountDetails)}<br>Then paste the payment reference below.`
        : "Payoneer details are being set up — email " + esc(PAY.supportEmail) + " and we will send them."],
    ["bkash", "bKash (Bangladesh)", () => mfs("bKash", PAY.bkashNumber)],
    ["nagad", "Nagad (Bangladesh)", () => mfs("Nagad", PAY.nagadNumber)],
    ["rocket", "Rocket (Bangladesh)", () => mfs("Rocket", PAY.rocketNumber)],
    ["upay", "Upay (Bangladesh)", () => mfs("Upay", PAY.upayNumber)],
  ];
  function mfs(name, num) {
    return ready(num)
      ? `${name} <b>Send Money</b> to <code>${esc(num)}</code>, then paste the transaction ID (TrxID) below.`
      : name + " number is being set up — email " + esc(PAY.supportEmail) + " and we will send it.";
  }
  let chosenPlan = "starter";
  function openCheckout(plan) {
    chosenPlan = plan;
    const price = plan === "pro" ? "$29 / ৳999" : "$19 / ৳499";
    $("#checkoutTitle").textContent =
      "Buy " + (plan === "pro" ? "Pro" : "Starter") + " — " + price + " for 30 days";
    $("#checkoutBox").hidden = false;
    $("#checkoutBox").scrollIntoView({ behavior: "smooth", block: "center" });
    renderMethod();
  }
  function renderMethod() {
    const sel = $("#payMethod");
    const m = METHODS.find((x) => x[0] === sel.value) || METHODS[0];
    $("#payInstructions").innerHTML = m[2]();
  }
  document.querySelectorAll("[data-buy]").forEach((b) =>
    b.addEventListener("click", () => openCheckout(b.dataset.buy)));
  const payMethod = $("#payMethod");
  if (payMethod) {
    payMethod.innerHTML = METHODS.map((m) => `<option value="${m[0]}">${esc(m[1])}</option>`).join("");
    payMethod.addEventListener("change", renderMethod);
  }
  const payForm = $("#payForm");
  if (payForm) payForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const st = $("#payStatus");
    status(st, "Sending your payment details for checking…");
    try {
      const d = await api("/api/pay/submit", { method: "POST", body: {
        plan: chosenPlan, method: $("#payMethod").value,
        txid: $("#payTxid").value.trim(), email: $("#payEmail").value.trim() } });
      status(st, d.message);
      payForm.reset(); renderMethod();
    } catch (err) { status(st, err.message, true); }
  });

  /* ---------- admin (owner only; key never stored) ---------- */
  const adminForm = $("#adminForm");
  if (adminForm) adminForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const st = $("#adminStatus"), out = $("#adminResult");
    const key = $("#adminKey").value;
    status(st, "Loading payments…");
    try {
      const d = await api("/api/admin/payments", { headers: { "x-admin-key": key } });
      status(st, d.payments.length + " payment(s) found.");
      out.innerHTML = d.payments.map((p) => `<div class="pro-row">
        <span><b>${esc(p.plan)}</b> · ${esc(p.amount)} · ${esc(p.method)}<br>
        ${esc(p.email)} · TxID <code>${esc(p.txid)}</code><br>
        <small>${esc(p.at)} · status: <b>${esc(p.status)}</b></small></span>
        ${p.status === "pending" ? `<span>
          <button class="btn btn-primary btn-small" data-approve="${esc(p.id)}" type="button">Approve</button>
          <button class="btn btn-ghost btn-small" data-reject="${esc(p.id)}" type="button">Reject</button></span>` : ""}
      </div>`).join("") || "<p class='fineprint'>No payments yet.</p>";
      const decide = async (id, action) => {
        try {
          const r = await api("/api/admin/" + action, { method: "POST",
            headers: { "x-admin-key": key }, body: { id } });
          status(st, action === "approve"
            ? (r.activationCode
                ? "Approved. Buyer has no account yet — send them this activation code: " + r.activationCode
                : "Approved — plan activated on the buyer's account.")
            : "Rejected.");
          adminForm.requestSubmit();
        } catch (err) { status(st, err.message, true); }
      };
      out.querySelectorAll("[data-approve]").forEach((b) =>
        b.addEventListener("click", () => decide(b.dataset.approve, "approve")));
      out.querySelectorAll("[data-reject]").forEach((b) =>
        b.addEventListener("click", () => decide(b.dataset.reject, "reject")));
    } catch (err) { status(st, err.message, true); }
  });

  /* ---------- init ---------- */
  api("/api/auth/me").then((d) => {
    me = d.user; renderAccount(); renderProGate(); loadHistory();
  }).catch(() => { renderAccount(); renderProGate(); });
})();
