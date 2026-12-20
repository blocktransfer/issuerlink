"use strict";
const byId = (id) => document.getElementById(id);
let challengeId, session, portfolio, issuer, issuers = [], issuerGeneration = 0;
const recordViews = new Set(["dividends", "insider-trading", "restricted-shares"]);
const recordRequests = new Map();
const activeRecordView = () => location.hash.slice(1);
async function request(path, options) {
  const issuedSession = session, issuedIssuer = issuer, issuedGeneration = issuerGeneration;
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && issuedSession && issuedSession === session && issuedIssuer === issuer && issuedGeneration === issuerGeneration && ["/portfolio", "/issuers", "/investors", "/issuance-drafts", "/meetings", "/filings", "/issuer-records/"].some(route => path.startsWith(route))) resetPortal();
    throw Error(data.error);
  }
  return data;
}
const post = (path, data) => request(path, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
});
async function click(progress, action) {
  byId("request").disabled = byId("verify").disabled = true;
  byId("status").textContent = progress;
  try { await action(); }
  catch (error) { byId("status").textContent = error.message; }
  finally { byId("request").disabled = byId("verify").disabled = false; }
}
byId("request").addEventListener("click", () => click("Requesting a challenge…", async () => {
  resetIssuerRecords();
  session = issuer = undefined;
  issuers = [];
  byId("issuer-choice-panel").hidden = true;
  byId("portfolio").hidden = byId("proof").hidden = true;
  const result = await post("/challenge", { address: byId("address").value.trim() });
  challengeId = result.id;
  byId("message").value = result.message;
  byId("signature").value = "";
  byId("proof").hidden = false;
  byId("message").focus();
  byId("status").textContent = "Sign the message with your wallet within two minutes.";
}));
byId("verify").addEventListener("click", () => click("Verifying the signature…", async () => {
  const signature = byId("signature").value.trim();
  byId("signature").value = "";
  byId("proof").hidden = true;
  ({ session } = await post("/verify", { id: challengeId, signature }));
  ({ issuers } = await request("/issuers", { headers: headers() }));
  if (issuers.length > 1) {
    showIssuerChooser();
    byId("status").textContent = "";
  } else {
    await openIssuer(issuers[0].id);
  }
}));
function headers() {
  return { Authorization: "Bearer " + session, ...(issuer ? { "X-IssuerLink-Issuer": issuer } : {}) };
}
function showIssuerChooser() {
  const previousIssuer = issuer;
  issuerGeneration++;
  issuer = undefined;
  resetIssuance();
  resetMeetings();
  resetFilings();
  resetIssuerRecords();
  renderSettings();
  byId("portfolio").hidden = true;
  if (byId("auth")) byId("auth").hidden = true;
  byId("investor-rows")?.replaceChildren();
  const choice = byId("issuer-choice");
  choice.replaceChildren(...issuers.map(({ id, name }) => new Option(name, id)));
  if (previousIssuer) choice.value = previousIssuer;
  byId("issuer-choice-panel").hidden = false;
  choice.focus();
}
async function openIssuer(id) {
  resetIssuerRecords();
  issuer = id;
  const generation = ++issuerGeneration;
  if (!await loadPortfolio()) return;
  await loadIssuances(true);
  if (generation !== issuerGeneration) return;
  if (location.hash === "#meetings") await loadMeetings();
  if (location.hash === "#filings") await loadFilings();
  if (generation !== issuerGeneration) return;
  byId("issuer-choice-panel").hidden = true;
  const viewTitle = { "#activity": "activity-title", "#meetings": "meetings-title", "#settings": "settings-title", "#filings": "filings-title" }[location.hash];
  byId(viewTitle ?? (recordViews.has(activeRecordView()) ? activeRecordView() + "-title" : "dashboard-title"))?.focus();
  void loadIssuerRecords();
  byId("status").textContent = "Synthetic portfolio loaded. Changes are temporary.";
}
byId("issuer-open").addEventListener("click", async () => {
  const button = byId("issuer-open");
  button.disabled = true;
  try { await openIssuer(byId("issuer-choice").value); }
  catch (error) { byId("status").textContent = error.message; }
  finally { button.disabled = false; }
});
byId("issuer-switch")?.addEventListener("click", () => {
  if (!byId("wallet-save").disabled) showIssuerChooser();
});
function updateFields() {
  const selected = portfolio.wallets.find(wallet => wallet.id === byId("wallet-choice").value);
  byId("wallet-address-label").hidden = byId("wallet-address").hidden = !!selected;
  byId("wallet-address").value = "";
  byId("wallet-label").value = selected?.label || "";
  byId("wallet-purpose").value = selected?.purpose || "Treasury";
}
async function loadPortfolio() {
  const token = session, scope = issuer, generation = issuerGeneration;
  const scopedHeaders = headers();
  const data = await request("/portfolio", { headers: scopedHeaders });
  let investors = [];
  const hasRoster = Boolean(byId("investor-rows")) && data.canReadInvestors;
  if (hasRoster) ({ investors } = await request("/investors", { headers: scopedHeaders }));
  if (token !== session || scope !== issuer || generation !== issuerGeneration) return false;
  portfolio = data;
  renderSettings(portfolio);
  byId("issuer").textContent = portfolio.issuer;
  if (byId("investor-rows")) {
    byId("investors").hidden = byId("investor-nav").hidden = !hasRoster;
    byId("investor-empty").hidden = investors.length !== 0;
    byId("investor-rows").replaceChildren(...investors.map(({ name, id, type }) => {
      const row = document.createElement("tr");
      for (const value of [name, id, type]) {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }));
    byId("issuer-switch").hidden = issuers.length < 2;
  }
  if (byId("auth")) {
    byId("auth").hidden = true;
    byId("role").textContent = portfolio.canEdit ? "Portfolio editor" : "Read-only portfolio access";
    byId("wallet-count").textContent = String(portfolio.wallets.length) + " tracked wallets";
  }
  byId("wallets").replaceChildren(...portfolio.wallets.map(({ purpose, label, address }) => {
    const row = document.createElement("li");
    row.textContent = purpose + ": " + label + (address ? " (" + address + ")" : "");
    return row;
  }));
  if (!portfolio.wallets.length) {
    const empty = document.createElement("li");
    empty.textContent = "No wallets are tracked for this demo issuer.";
    byId("wallets").append(empty);
  }
  byId("wallet-choice").replaceChildren(new Option("Add a new test wallet", ""), ...portfolio.wallets.map(wallet => new Option(wallet.label, wallet.id)));
  byId("portfolio").hidden = false;
  byId("management").hidden = !portfolio.canEdit;
  updateFields();
  return true;
}
byId("wallet-choice").addEventListener("change", updateFields);
byId("wallet-save").addEventListener("click", async () => {
  const button = byId("wallet-save");
  button.disabled = true;
  try {
    const selected = byId("wallet-choice").value;
    const body = { label: byId("wallet-label").value, purpose: byId("wallet-purpose").value };
    if (!selected) body.address = byId("wallet-address").value.trim();
    await request("/portfolio/wallets" + (selected ? "/" + encodeURIComponent(selected) : ""), {
      method: selected ? "PATCH" : "POST",
      headers: { ...headers(), "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    await loadPortfolio();
    byId("status").textContent = "Wallet metadata saved for this server session.";
  } catch (error) {
    byId("status").textContent = error.message;
  } finally {
    button.disabled = false;
  }
});


function resetPortal() {
  issuerGeneration++;
  resetIssuance();
  resetMeetings();
  resetFilings();
  resetIssuerRecords();
  renderSettings();
  session = challengeId = portfolio = issuer = undefined;
  issuers = [];
  byId("issuer-choice-panel").hidden = true;
  byId("issuer-choice").replaceChildren();
  byId("investor-rows")?.replaceChildren();
  byId("portfolio").hidden = byId("proof").hidden = true;
  byId("management").hidden = true;
  byId("wallets").replaceChildren();
  byId("wallet-choice").replaceChildren();
  for (const id of ["message", "signature", "wallet-label", "wallet-address"]) byId(id).value = "";
  if (byId("auth")) {
    for (const id of ["issuer", "role", "wallet-count"]) byId(id).textContent = "";
    byId("auth").hidden = false;
    byId("address").value = "";
    byId("address").focus();
  }
}
async function signOut() {
  if (byId("wallet-save").disabled) return;
  const authorization = headers();
  resetPortal();
  try {
    await request("/logout", {
      method: "POST", headers: { ...authorization, "Content-Type": "application/json" }, body: "{}"
    });
    byId("status").textContent = "Signed out.";
  } catch {
    byId("status").textContent = "Signed out of this browser view. The server session expires automatically.";
  }
}
byId("sign-out")?.addEventListener("click", signOut);
byId("issuer-sign-out").addEventListener("click", signOut);

function addConsideration() {
  const rows = byId("consideration-rows");
  if (rows.children.length >= 6) return;
  const row = document.createElement("fieldset");
  const legend = document.createElement("legend");
  legend.textContent = "Consideration item";
  const type = document.createElement("select");
  type.setAttribute("aria-label", "Consideration type");
  for (const value of ["Fiat", "Security", "Other", "Custom"]) type.add(new Option(value, value));
  const amount = document.createElement("input");
  amount.setAttribute("aria-label", "Consideration amount");
  amount.inputMode = "decimal";
  amount.maxLength = 20;
  const currency = document.createElement("select");
  currency.setAttribute("aria-label", "Fiat currency");
  for (const value of ["USD", "EUR", "GBP", "CAD"]) currency.add(new Option(value, value));
  type.addEventListener("change", () => { currency.hidden = type.value !== "Fiat"; });
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "secondary";
  remove.textContent = "Remove consideration";
  remove.addEventListener("click", () => {
    if (rows.children.length > 1) row.remove();
  });
  row.readValues = () => ({ type: type.value, amount: amount.value.trim(), currency: type.value === "Fiat" ? currency.value : "" });
  row.append(legend, type, amount, currency, remove);
  rows.append(row);
}
function resetIssuance() {
  const panel = byId("issuance");
  if (!panel) return;
  panel.hidden = byId("offerings-nav").hidden = byId("issuance-fields").hidden = true;
  byId("issuance-records").replaceChildren();
  byId("consideration-rows").replaceChildren();
  byId("issuance-quantity").value = "";
}

async function loadIssuances(reset = false) {
  const panel = byId("issuance");
  if (!panel) return;
  const token = session, scope = issuer, generation = issuerGeneration;
  if (reset) {
    resetIssuance();
    addConsideration();
  }
  const data = await request("/issuance-drafts", { headers: headers() });
  if (token !== session || scope !== issuer || generation !== issuerGeneration) return;
  const labels = { draft: "Draft", "awaiting-review": "Awaiting human review", reviewed: "Reviewed in demo" };
  byId("issuance-fields").hidden = !data.canWrite;
  byId("issuance-records").replaceChildren(...data.drafts.map(record => {
    const item = document.createElement("li");
    const summary = document.createElement("strong");
    summary.textContent = record.quantity + " proposed shares · " + labels[record.status];
    const values = document.createElement("p");
    values.textContent = record.consideration.map(row => [row.type, row.amount, row.currency].filter(Boolean).join(" ")).join(" · ");
    const timeline = document.createElement("ol");
    for (const step of record.timeline) {
      const line = document.createElement("li");
      line.textContent = step.event + " · " + new Date(step.at).toLocaleString();
      timeline.append(line);
    }
    item.append(summary, values, timeline);
    const review = record.status === "awaiting-review" && data.canReview;
    if ((record.status === "draft" && data.canWrite) || review) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = review ? "Confirm demo review" : "Submit for human review";
      button.addEventListener("click", () => {
        if (token !== session || scope !== issuer || generation !== issuerGeneration) return;
        if (review && !window.confirm("Mark this synthetic draft reviewed? No shares or funds will move.")) return;
        void saveIssuance("/issuance-drafts/" + record.id + "/" + (review ? "review" : "submit"), review ? { confirmed: true } : {}, button);
      });
      item.append(button);
    }
    return item;
  }));
  panel.hidden = byId("offerings-nav").hidden = false;
}
async function saveIssuance(path, body, button) {
  const token = session, scope = issuer, generation = issuerGeneration;
  button.disabled = true;
  try {
    await request(path, {
      method: "POST", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    if (token !== session || scope !== issuer || generation !== issuerGeneration) return;
    await loadIssuances(path === "/issuance-drafts");
    if (token === session && scope === issuer && generation === issuerGeneration) byId("status").textContent = "Demo record updated. No shares or funds moved.";
  } catch (error) {
    if (token === session && scope === issuer && generation === issuerGeneration) byId("status").textContent = error.message;
  } finally { button.disabled = false; }
}
byId("consideration-add")?.addEventListener("click", addConsideration);
byId("issuance-save")?.addEventListener("click", () => {
  void saveIssuance("/issuance-drafts", {
    quantity: byId("issuance-quantity").value.trim(),
    consideration: [...byId("consideration-rows").children].map(row => row.readValues())
  }, byId("issuance-save"));
});

let meetingRows, meetingPeriod = "upcoming", meetingPage = 0, meetingRequest = 0;
const meetingsPageSize = 3;
function resetMeetings() {
  meetingRequest++;
  meetingRows = undefined;
  meetingPeriod = "upcoming";
  meetingPage = 0;
  renderMeetings();
}

function renderMeetings() {
  const status = byId("meeting-status");
  if (!status) return;
  const upcoming = meetingPeriod === "upcoming";
  const rows = (meetingRows ?? []).filter(row => row.period === meetingPeriod);
  const pages = Math.ceil(rows.length / meetingsPageSize);
  byId("meeting-upcoming").setAttribute("aria-pressed", String(upcoming));
  byId("meeting-archive").setAttribute("aria-pressed", String(!upcoming));
  byId("meeting-pagination").hidden = pages < 2;
  byId("meeting-previous").disabled = meetingPage === 0;
  byId("meeting-next").disabled = meetingPage >= pages - 1;
  byId("meeting-page").textContent = pages ? "Page " + (meetingPage + 1) + " of " + pages : "";
  status.textContent = meetingRows === undefined ? "Loading demo meetings…" :
    rows.length ? "" : upcoming ? "No upcoming demo meetings for this issuer." : "No archived demo meetings for this issuer.";
  const page = rows.slice(meetingPage * meetingsPageSize, (meetingPage + 1) * meetingsPageSize);
  byId("meeting-records").replaceChildren(...page.map(row => {
    const li = document.createElement("li"), date = document.createElement("time"), title = document.createElement("span");
    date.dateTime = row.date;
    date.textContent = row.date;
    title.textContent = row.title;
    li.append(date, title);
    return li;
  }));
}

async function loadMeetings() {
  if (!byId("meeting-status") || !session || !issuer || meetingRows !== undefined) return;
  const token = session, scope = issuer, requestId = ++meetingRequest;
  try {
    const data = await request("/meetings", { headers: headers() });
    if (token !== session || scope !== issuer || requestId !== meetingRequest) return;
    meetingRows = data.meetings;
    renderMeetings();
  } catch (error) {
    if (token === session && scope === issuer && requestId === meetingRequest) byId("meeting-status").textContent = error.message;
  }
}

if (byId("meetings")) {
  window.addEventListener("hashchange", () => { if (location.hash === "#meetings") void loadMeetings(); });
  for (const period of ["upcoming", "archive"]) byId("meeting-" + period).addEventListener("click", () => {
    meetingPeriod = period;
    meetingPage = 0;
    renderMeetings();
    void loadMeetings();
  });
  byId("meeting-previous").addEventListener("click", () => { if (meetingPage > 0) { meetingPage--; renderMeetings(); } });
  byId("meeting-next").addEventListener("click", () => {
    const count = meetingRows.filter(row => row.period === meetingPeriod).length;
    if ((meetingPage + 1) * meetingsPageSize < count) { meetingPage++; renderMeetings(); }
  });
}


function renderSettings(data) {
  const name = byId("settings-issuer");
  if (!name) return;
  name.textContent = data?.issuer ?? "";
  byId("settings-role").textContent = !data ? "" : data.canEdit ? "Portfolio editor" : "Read-only portfolio access";
  const counts = new Map();
  for (const { purpose } of data?.wallets ?? []) counts.set(purpose, (counts.get(purpose) ?? 0) + 1);
  byId("settings-wallet-empty").hidden = !data || counts.size > 0;
  byId("settings-wallet-purposes").replaceChildren(...[...counts].sort(([a], [b]) => a.localeCompare(b)).map(([purpose, count]) => {
    const row = document.createElement("li");
    row.textContent = purpose + ": " + count;
    return row;
  }));
}

let filingRows, filingFilter = "all", filingRequest = 0;
function resetFilings() {
  filingRequest++;
  filingRows = undefined;
  filingFilter = "all";
  renderFilings();
}

function renderFilings() {
  const status = byId("filing-status");
  if (!status) return;
  const rows = (filingRows ?? []).filter(row => filingFilter === "all" || row.status === filingFilter);
  for (const filter of ["all", "draft", "archived"]) byId("filing-" + filter).setAttribute("aria-pressed", String(filter === filingFilter));
  status.textContent = filingRows === undefined ? "Loading demo filings…" :
    rows.length ? "" : filingFilter === "all" ? "No demo filings for this issuer." : "No demo filings match this filter.";
  byId("filing-records").replaceChildren(...rows.map(({ form, title, status: filingStatus }) => {
    const row = document.createElement("li");
    const label = document.createElement("strong");
    const text = document.createElement("span");
    label.textContent = form;
    text.textContent = title + " · " + (filingStatus === "draft" ? "Draft" : "Archived");
    row.append(label, text);
    return row;
  }));
}

async function loadFilings() {
  if (!byId("filing-status") || !session || !issuer || filingRows !== undefined) return;
  const token = session, scope = issuer, requestId = ++filingRequest;
  try {
    const data = await request("/filings", { headers: headers() });
    if (token !== session || scope !== issuer || requestId !== filingRequest) return;
    filingRows = data.filings;
    renderFilings();
  } catch (error) {
    if (token === session && scope === issuer && requestId === filingRequest) byId("filing-status").textContent = error.message;
  }
}

if (byId("filings")) {
  window.addEventListener("hashchange", () => { if (location.hash === "#filings") void loadFilings(); });
  for (const filter of ["all", "draft", "archived"]) byId("filing-" + filter).addEventListener("click", () => {
    filingFilter = filter;
    renderFilings();
    void loadFilings();
  });
}

function resetIssuerRecords() {
  recordRequests.clear();
  for (const view of recordViews) {
    byId(view + "-records")?.replaceChildren();
    const status = byId(view + "-status");
    if (status) status.textContent = "";
  }
}

async function loadIssuerRecords(view = activeRecordView()) {
  if (!recordViews.has(view) || !session || !issuer || byId("portfolio").hidden) return;
  const status = byId(view + "-status"), list = byId(view + "-records");
  if (!status || !list) return;
  const token = session, scope = issuer, requestId = Symbol();
  recordRequests.set(view, requestId);
  const isCurrent = () => token === session && scope === issuer && recordRequests.get(view) === requestId;
  list.replaceChildren();
  status.textContent = "Loading demo records…";
  try {
    const { records } = await request("/issuer-records/" + view, { headers: headers() });
    if (!isCurrent()) return;
    list.replaceChildren(...records.map(record => {
      const row = document.createElement("li");
      const label = document.createElement("strong");
      const detail = document.createElement("span");
      label.textContent = record.title + " · " + record.status;
      detail.textContent = record.detail;
      row.append(label, detail);
      return row;
    }));
    status.textContent = records.length ? "" : "No demo records for this issuer.";
  } catch {
    if (isCurrent()) status.textContent = "Could not load records. Try Refresh records.";
  }
}

if ([...recordViews].some(view => byId(view))) {
  window.addEventListener("hashchange", () => { void loadIssuerRecords(); });
  for (const view of recordViews) byId(view + "-refresh")?.addEventListener("click", () => { void loadIssuerRecords(view); });
}
