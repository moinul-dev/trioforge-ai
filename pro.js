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
      <div class="auth-wrap"><div class="auth-card">
        <div class="auth-brand">
          <span class="brand-mark" aria-hidden="true"><i class="dot d1"></i><i class="dot d2"></i><i class="dot d3"></i></span>
          <h3 id="authTitle">Welcome back</h3>
          <p id="authSub">Log in to your TrioForge account</p>
        </div>
        <div class="auth-tabs" role="tablist" aria-label="Log in or create account">
          <button type="button" role="tab" data-mode="login" aria-selected="true">Log in</button>
          <button type="button" role="tab" data-mode="register" aria-selected="false">Create account</button>
        </div>
        <form id="authForm" class="auth-form">
          <div class="auth-field">
            <label for="authEmail">Email</label>
            <input id="authEmail" type="email" autocomplete="email" placeholder="you@example.com" required>
          </div>
          <div class="auth-field">
            <label for="authPass">Password</label>
            <input id="authPass" type="password" autocomplete="current-password"
                   placeholder="Password (10+ characters)" minlength="10" required>
          </div>
          <button class="btn btn-primary" type="submit" id="authSubmit">Log in</button>
        </form>
        <p class="auth-alt"><button class="link-btn" id="forgotLink" type="button">Forgot password?</button></p>
        <p class="fineprint" style="text-align:center">Free account = your plan, score history and Pro tools live here.
        Passwords are stored only as a strong hash — we never see them.</p>
      </div></div>`;
      let mode = "login";
      box.querySelectorAll("button[data-mode]").forEach((b) =>
        b.addEventListener("click", () => {
          mode = b.dataset.mode;
          box.querySelectorAll("button[data-mode]").forEach((x) =>
            x.setAttribute("aria-selected", x === b ? "true" : "false"));
          $("#authTitle").textContent = mode === "login" ? "Welcome back" : "Create your free account";
          $("#authSub").textContent = mode === "login"
            ? "Log in to your TrioForge account"
            : "Free forever — upgrade to Starter/Pro anytime";
          $("#authSubmit").textContent = mode === "login" ? "Log in" : "Create free account";
          $("#authPass").autocomplete = mode === "login" ? "current-password" : "new-password";
        }));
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
      $("#forgotLink").addEventListener("click", renderForgot);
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

  function renderForgot() {
    const box = $("#accountBox");
    box.innerHTML = `
      <div class="auth-wrap"><div class="auth-card">
        <div class="auth-brand">
          <span class="brand-mark" aria-hidden="true"><i class="dot d1"></i><i class="dot d2"></i><i class="dot d3"></i></span>
          <h3>Forgot your password?</h3>
          <p>Enter your account email and we will send you a reset link.</p>
        </div>
        <form id="forgotForm" class="auth-form">
          <div class="auth-field">
            <label for="forgotEmail">Email</label>
            <input id="forgotEmail" type="email" autocomplete="email"
                   placeholder="Your account email" required>
          </div>
          <button class="btn btn-primary" type="submit">Request password reset</button>
          <button class="btn btn-ghost" id="forgotBack" type="button">Back to log in</button>
        </form>
        <p class="fineprint" style="text-align:center">We send reset links manually (usually within 24 hours) —
        the link works once and expires 1 hour after it is created.</p>
      </div></div>`;
    $("#forgotBack").addEventListener("click", renderAccount);
    $("#forgotForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const st = $("#accountStatus");
      status(st, "Recording your request…");
      try {
        const d = await api("/api/auth/forgot", { method: "POST",
          body: { email: $("#forgotEmail").value.trim() } });
        status(st, d.message);
      } catch (err) { status(st, err.message, true); }
    });
  }

  function renderReset(token) {
    const box = $("#accountBox");
    box.innerHTML = `
      <div class="auth-wrap"><div class="auth-card">
        <div class="auth-brand">
          <span class="brand-mark" aria-hidden="true"><i class="dot d1"></i><i class="dot d2"></i><i class="dot d3"></i></span>
          <h3>Set a new password</h3>
          <p>Choose a strong password for your TrioForge account.</p>
        </div>
        <form id="resetForm" class="auth-form">
          <div class="auth-field">
            <label for="resetPass">New password</label>
            <input id="resetPass" type="password" autocomplete="new-password"
                   placeholder="New password (10+ characters)" minlength="10" required>
          </div>
          <div class="auth-field">
            <label for="resetPass2">Repeat new password</label>
            <input id="resetPass2" type="password" autocomplete="new-password"
                   placeholder="Repeat new password" minlength="10" required>
          </div>
          <button class="btn btn-primary" type="submit">Set new password</button>
        </form>
        <p class="fineprint" style="text-align:center">This link works once. After resetting, you will be logged
        out everywhere and can log in with the new password.</p>
      </div></div>`;
    $("#resetForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const st = $("#accountStatus");
      if ($("#resetPass").value !== $("#resetPass2").value) {
        status(st, "The two passwords do not match.", true); return;
      }
      status(st, "Setting your new password…");
      try {
        const d = await api("/api/auth/reset", { method: "POST",
          body: { token, password: $("#resetPass").value } });
        me = null; renderAccount(); renderProGate();
        status(st, d.message);
      } catch (err) {
        status(st, err.message, true);
        if (/not valid|already used|expired/.test(err.message)) renderForgot();
      }
    });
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
    ["binance-usdt", "Binance USDT — BNB Smart Chain (BEP20)", () =>
      ready(PAY.binanceUsdtAddress)
        ? `Send <b>USDT</b> to this Binance address — network <b>BNB Smart Chain (BEP20) only</b>:<br><code>${esc(PAY.binanceUsdtAddress)}</code><br>⚠️ Wrong network (TRC20/ERC20/etc.) = funds lost forever. Double-check the network before sending. Then paste the transaction ID (TxID) below.`
        : "Binance USDT details are being set up — email " + esc(PAY.supportEmail) + " and we will send them."],
    ["payoneer", "Payoneer USD (international) — contact first", () =>
      `Payoneer payment details are shared privately, not published here. ` +
      `Email <b>${esc(PAY.supportEmail)}</b> first and we will send you the Payoneer ` +
      `USD payment details. After paying, come back and paste the payment reference below.`],
    ["bkash", "bKash Personal (Bangladesh)", () => mfs("bKash", PAY.bkashNumber)],
    ["nagad", "Nagad Personal (Bangladesh)", () => mfs("Nagad", PAY.nagadNumber)],
    ["rocket", "Rocket Personal (Bangladesh)", () => mfs("Rocket", PAY.rocketNumber)],
    ["upay", "Upay Personal (Bangladesh)", () => mfs("Upay", PAY.upayNumber)],
  ];
  function mfs(name, num) {
    return ready(num)
      ? `${name} <b>Personal</b> account — <b>Send Money</b> to <code>${esc(num)}</code>, then paste the transaction ID (TrxID) below.`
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

  /* ---------- admin (owner only; key never stored) ----------
     Not in the public page at all: the section is built only when the
     owner opens the unlinked #owner route (or ?owner=1). The server
     still requires the admin key for every /api/admin/* call. */
  function mountAdmin() {
    if ($("#admin")) return;
    const sec = document.createElement("section");
    sec.className = "panel";
    sec.id = "admin";
    sec.innerHTML = `
    <h2>Owner admin</h2>
    <p class="lede-sm">For the site owner only: review manual payments, approve activation,
    and send password-reset links to users who requested one.</p>
    <form id="adminForm" class="auth-form">
      <input id="adminKey" type="password" placeholder="Admin key" autocomplete="off" required>
      <button class="btn btn-ghost" type="submit">Load payments</button>
    </form>
    <p id="adminStatus" class="status" role="status" aria-live="polite"></p>
    <div id="adminResult"></div>`;
    $("main").appendChild(sec);
    bindAdmin();
    sec.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function adminRoute() {
    if (location.hash === "#owner" ||
        new URLSearchParams(location.search).get("owner") === "1") mountAdmin();
  }
  window.addEventListener("hashchange", adminRoute);
  adminRoute();
  function bindAdmin() {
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
      // password-reset requests
      const rr = await api("/api/admin/reset-requests", { headers: { "x-admin-key": key } })
        .catch(() => ({ resetRequests: [] }));
      out.innerHTML += `<h3>Password reset requests</h3>` +
        (rr.resetRequests.map((q) => `<div class="pro-row">
          <span><b>${esc(q.email)}</b><br><small>${esc(q.at)} · status: <b>${esc(q.status)}</b></small></span>
          <span><button class="btn btn-primary btn-small" data-resetlink="${esc(q.email)}"
            type="button">Generate reset link</button></span>
        </div>`).join("") || "<p class='fineprint'>No reset requests.</p>") +
        `<form id="resetLinkForm" class="auth-form">
           <input id="resetLinkEmail" type="email" placeholder="Account email for a reset link">
           <button class="btn btn-ghost" type="submit">Generate link</button>
         </form><p id="resetLinkOut" class="fineprint"></p>`;
      const genLink = async (email) => {
        try {
          const r = await api("/api/admin/reset-link", { method: "POST",
            headers: { "x-admin-key": key }, body: { email } });
          $("#resetLinkOut").innerHTML =
            "Send this link to <b>" + esc(r.email) + "</b> yourself (email/WhatsApp). " +
            "It works once and expires in " + r.expiresInMinutes + " minutes:<br><code>" +
            esc(r.link) + "</code>";
          status(st, "Reset link created for " + r.email);
        } catch (err) { status(st, err.message, true); }
      };
      out.querySelectorAll("[data-resetlink]").forEach((b) =>
        b.addEventListener("click", () => genLink(b.dataset.resetlink)));
      $("#resetLinkForm").addEventListener("submit", (e) => {
        e.preventDefault(); genLink($("#resetLinkEmail").value.trim());
      });
    } catch (err) { status(st, err.message, true); }
  });
  }

  /* ---------- init ---------- */
  const resetToken = new URLSearchParams(location.search).get("reset");
  if (resetToken) {
    history.replaceState(null, "", location.pathname + "#pro"); // keep token out of history/referrer
    renderReset(resetToken); renderProGate();
    status($("#accountStatus"), "Set a new password for your account.");
  } else {
    api("/api/auth/me").then((d) => {
      me = d.user; renderAccount(); renderProGate(); loadHistory();
    }).catch(() => { renderAccount(); renderProGate(); });
  }
})();
