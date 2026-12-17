"use strict";
const byId = (id) => document.getElementById(id);
let challengeId, session, portfolio;
async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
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
  byId("wallets").replaceChildren(...portfolio.wallets.map(({ purpose, label, address }) => {
    const row = document.createElement("li");
    row.textContent = purpose + ": " + label + (address ? " (" + address + ")" : "");
    return row;
  }));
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
