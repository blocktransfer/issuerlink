"use strict";
const byId = (id) => document.getElementById(id);
let challengeId;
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
  const { session } = await post("/verify", { id: challengeId, signature });
  const portfolio = await request("/portfolio", { headers: { Authorization: "Bearer " + session } });
  byId("issuer").textContent = portfolio.issuer;
  byId("wallets").replaceChildren(...portfolio.wallets.map(({ purpose, label }) => {
    const row = document.createElement("li");
    row.textContent = purpose + ": " + label;
    return row;
  }));
  byId("portfolio").hidden = false;
  byId("status").textContent = "Read-only synthetic portfolio loaded. Reload to sign in again.";
}));
