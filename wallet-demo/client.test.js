"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const test = require("node:test");
const { createContext, runInContext } = require("node:vm");

function fixture(fetch) {
  const ids = [...readFileSync(__dirname + "/portal.html", "utf8").matchAll(/\bid="([^"]+)"/g)]
    .map(match => match[1]);
  function element() {
    return {
      value: "", textContent: "", hidden: false, children: [],
      replaceChildren(...children) { this.children = children; },
      setAttribute() {}, addEventListener() {}, focus() {}
    };
  }
  const nodes = new Map(ids.map(id => [id, element()]));
  const context = createContext({
    fetch,
    document: { getElementById: id => nodes.get(id) ?? null, createElement: element },
    window: { addEventListener() {} }
  });
  runInContext(readFileSync(__dirname + "/client.js", "utf8"), context);
  return { nodes, run: script => runInContext(script, context) };
}

function expired() {
  return { ok: false, status: 401, json: async () => ({ error: "Sign in again" }) };
}

test("a delayed unauthorized response cannot sign out a replacement session", async () => {
  let respond;
  const { nodes, run } = fixture(() => new Promise(resolve => { respond = resolve; }));
  run('session = "old"; issuer = "first";');
  const response = run('request("/filings", { headers: headers() })');
  run('session = "new"; issuer = "second";');
  nodes.get("issuer").textContent = "Second issuer";
  respond(expired());
  await assert.rejects(response, /Sign in again/);
  assert.equal(run("session"), "new");
  assert.equal(nodes.get("issuer").textContent, "Second issuer");
});

for (const exit of ["current session expiry", "explicit sign-out", "issuer switch"]) {
  test(exit + " clears issuance records and unsaved consideration", async () => {
    const { nodes, run } = fixture(async () => exit === "current session expiry" ? expired() : {
      ok: true, status: 200, json: async () => ({})
    });
    nodes.get("issuance-records").replaceChildren("Prior issuer record");
    nodes.get("consideration-rows").replaceChildren("Unsaved consideration");
    nodes.get("issuance-quantity").value = "300";
    run('session = "current"; issuer = "first";');
    if (exit === "current session expiry") {
      await assert.rejects(run('request("/portfolio", { headers: headers() })'), /Sign in again/);
      assert.equal(run("session"), undefined);
    } else if (exit === "explicit sign-out") {
      await run("signOut()");
      assert.equal(run("session"), undefined);
    } else {
      await run("showIssuerChooser()");
      assert.equal(run("session"), "current");
    }
    assert.equal(nodes.get("issuance").hidden, true);
    assert.equal(nodes.get("offerings-nav").hidden, true);
    assert.equal(nodes.get("issuance-fields").hidden, true);
    assert.equal(nodes.get("issuance-records").children.length, 0);
    assert.equal(nodes.get("consideration-rows").children.length, 0);
    assert.equal(nodes.get("issuance-quantity").value, "");
  });
}

test("reselecting the same issuer does not apply its previous pending response", async () => {
  let respond;
  const { nodes, run } = fixture(() => new Promise(resolve => { respond = resolve; }));
  run('session = "current"; issuer = "first";');
  const response = run("loadIssuances()");
  await run('showIssuerChooser(); issuer = "first";');
  respond({ ok: true, status: 200, json: async () => ({ drafts: [], canWrite: true }) });
  await response;
  assert.equal(nodes.get("issuance").hidden, true);
  assert.equal(nodes.get("issuance-fields").hidden, true);
});

test("a delayed unauthorized reply from an earlier visit cannot reset the same issuer", async () => {
  let respond;
  const { nodes, run } = fixture(() => new Promise(resolve => { respond = resolve; }));
  run('session = "current"; issuer = "first";');
  const response = run('request("/issuer-records/dividends", { headers: headers() })');
  run('showIssuerChooser(); issuer = "first";');
  nodes.get("issuer").textContent = "Current workspace";
  respond(expired());
  await assert.rejects(response, /Sign in again/);
  assert.equal(run("session"), "current");
  assert.equal(nodes.get("issuer").textContent, "Current workspace");
});

test("an unauthorized reply for the current issuer-records visit clears the workspace", async () => {
  const { nodes, run } = fixture(async () => expired());
  run('session = "current"; issuer = "first";');
  nodes.get("issuance-quantity").value = "300";
  await assert.rejects(run('request("/issuer-records/restricted-shares", { headers: headers() })'), /Sign in again/);
  assert.equal(run("session"), undefined);
  assert.equal(nodes.get("issuance-quantity").value, "");
  assert.equal(nodes.get("portfolio").hidden, true);
});
