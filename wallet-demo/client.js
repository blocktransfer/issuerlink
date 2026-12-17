"use strict";
const byId = (id) => document.getElementById(id);
let challengeId, session, portfolio;
async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path.startsWith("/portfolio")) resetPortal();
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
  session = undefined;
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
  await loadPortfolio();
  byId("dashboard-title")?.focus();
  byId("status").textContent = "Synthetic portfolio loaded. Changes are temporary.";
}));
function headers() {
  return { Authorization: "Bearer " + session };
}
function updateFields() {
  const selected = portfolio.wallets.find(wallet => wallet.id === byId("wallet-choice").value);
  byId("wallet-address-label").hidden = byId("wallet-address").hidden = !!selected;
  byId("wallet-address").value = "";
  byId("wallet-label").value = selected?.label || "";
  byId("wallet-purpose").value = selected?.purpose || "Treasury";
}
async function loadPortfolio() {
  portfolio = await request("/portfolio", { headers: headers() });
  byId("issuer").textContent = portfolio.issuer;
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
  session = challengeId = portfolio = undefined;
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
byId("sign-out")?.addEventListener("click", async () => {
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
});
