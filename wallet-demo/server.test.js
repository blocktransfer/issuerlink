"use strict";
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { generateKeyPairSync, sign, verify } = require("node:crypto");
const { createServer } = require("node:net");
const test = require("node:test");
const { app, demoMemberships, digest, keyFor } = require("./server");
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function signer() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const address = Buffer.concat([Buffer.from([48]), Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url"), Buffer.alloc(2)]);
  let crc = 0;
  for (const byte of address.subarray(0, 33)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ ((crc & 32768) ? 0x1021 : 0)) & 65535;
  }
  address.writeUInt16LE(crc, 33);
  const bits = Array.from(address, x => x.toString(2).padStart(8, "0")).join("");
  return {
    address: bits.match(/.{5}/g).map(x => alphabet[parseInt(x, 2)]).join(""),
    sign: message => sign(null, digest(message), privateKey).toString("base64")
  };
}
async function fixture(t) {
  const member = signer(), guest = signer(), reader = signer(), other = signer();
  const memberships = demoMemberships(member.address, reader.address, other.address);
  const seed = createServer().listen(0, "127.0.0.1");
  await once(seed, "listening");
  const port = seed.address().port;
  await new Promise(resolve => seed.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  let now = Date.now();
  const server = app({ origin, memberships, now: () => now }).listen(port, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = (route, body, caller = origin) => fetch(origin + route, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: caller }, body: JSON.stringify(body)
  });
  const challenge = async (wallet = member) => {
    const response = await post("/challenge", { address: wallet.address });
    assert.equal(response.status, 200);
    return response.json();
  };
  return { member, guest, reader, other, memberships, origin, post, challenge, advance: amount => { now += amount; } };
}
test("official SEP-53 ASCII and Unicode verification vectors", () => {
  const key = keyFor("GBXFXNDLV4LSWA4VB7YIL5GBD7BVNR22SGBTDKMO2SBZZHDXSKZYCP7L");
  for (const [message, signature] of [
    ["Hello, World!", "fO5dbYhXUhBMhe6kId/cuVq/AfEnHRHEvsP8vXh03M1uLpi5e46yO2Q8rEBzu3feXQewcQE5GArp88u6ePK6BA=="],
    ["こんにちは、世界！", "CDU265Xs8y3OWbB/56H9jPgUss5G9A0qFuTqH2zs2YDgTm+++dIfmAEceFqB7bhfN3am59lCtDXrCtwH2k1GBA=="]
  ]) assert.equal(verify(null, digest(message), key, Buffer.from(signature, "base64")), true);
});
test("member signs exact portal message and only reads synthetic purposes", async t => {
  const { member, origin, post, challenge, advance } = await fixture(t);
  assert.equal((await fetch(origin)).status, 200);
  assert.equal((await fetch(origin + "/client.js")).status, 200);
  assert.equal((await fetch(origin + "/portfolio")).status, 401);
  const ch = await challenge();
  assert.ok(ch.message.includes("Origin: " + origin));
  assert.ok(ch.message.includes("Audience: issuerlink-wallet-portfolio-demo"));
  assert.ok(ch.message.includes(member.address) && ch.message.includes(ch.id));
  const body = { id: ch.id, signature: member.sign(ch.message) };
  const response = await post("/verify", body);
  assert.equal(response.status, 200);
  const { session } = await response.json();
  const auth = { headers: { Authorization: "Bearer " + session } };
  const portfolio = await (await fetch(origin + "/portfolio", auth)).json();
  assert.match(portfolio.issuer, /synthetic/);
  assert.deepEqual(portfolio.wallets.map(x => x.purpose), ["Treasury", "Employee grants", "Restricted holdings"]);
  assert.equal((await post("/verify", body)).status, 401);
  assert.equal((await fetch(origin + "/portfolio", { ...auth, method: "PATCH" })).status, 404);
  advance(300001);
  assert.equal((await fetch(origin + "/portfolio", auth)).status, 401);
});
test("wrong signer or audience, expired and cross-origin proofs, invalid StrKey and valid nonmember are rejected", async t => {
  const { member, guest, origin, post, challenge, advance } = await fixture(t);
  assert.equal((await post("/challenge", { address: member.address }, "http://other.invalid")).status, 403);
  assert.equal((await post("/challenge", { address: member.address.slice(0, -1) + (member.address.endsWith("A") ? "B" : "A") })).status, 400);
  const wrongSigner = await challenge();
  assert.equal((await post("/verify", { id: wrongSigner.id, signature: guest.sign(wrongSigner.message) })).status, 401);
  assert.equal((await post("/verify", { id: wrongSigner.id, signature: member.sign(wrongSigner.message) })).status, 401);
  const wrongAudience = await challenge();
  assert.equal((await post("/verify", { id: wrongAudience.id, signature: member.sign(wrongAudience.message.replace("Audience: issuerlink-wallet-portfolio-demo", "Audience: other")) })).status, 401);
  const outsider = await challenge(guest);
  assert.equal((await post("/verify", { id: outsider.id, signature: guest.sign(outsider.message) })).status, 403);
  const expired = await challenge();
  advance(120001);
  assert.equal((await post("/verify", { id: expired.id, signature: member.sign(expired.message) })).status, 401);
  assert.equal((await fetch(origin + "/portfolio")).status, 401);
});

test("owner adds and edits metadata; readers, other issuers, revoked and moved memberships cannot write", async t => {
  const { member, guest, reader, other, memberships, origin, post, challenge } = await fixture(t);
  const login = async wallet => {
    const ch = await challenge(wallet);
    const r = await post("/verify", { id: ch.id, signature: wallet.sign(ch.message) });
    assert.equal(r.status, 200);
    return (await r.json()).session;
  };
  const owner = await login(member), readerToken = await login(reader), otherToken = await login(other);
  const change = (token, data, id) => fetch(origin + "/portfolio/wallets" + (id ? "/" + id : ""), {
    method: id ? "PATCH" : "POST",
    headers: { "Content-Type": "application/json", Origin: origin, ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(data)
  });
  const read = token => fetch(origin + "/portfolio", { headers: { Authorization: "Bearer " + token } });
  const input = { address: guest.address, label: "Demo reserve", purpose: "Operating reserve" };
  assert.equal((await change(undefined, input)).status, 401);
  assert.equal((await change(readerToken, input)).status, 403);
  const created = await change(owner, input);
  assert.equal(created.status, 201);
  const row = await created.json();
  assert.equal((await change(owner, input)).status, 409);
  assert.equal((await change(owner, { ...input, issuer: "second" })).status, 400);
  assert.equal((await change(owner, { ...input, purpose: "unknown" })).status, 400);
  assert.equal((await change(owner, { ...input, address: "not-a-Stellar-key" })).status, 400);
  const replacement = { label: "Demo treasury II", purpose: "Treasury" };
  assert.equal((await change(otherToken, replacement, row.id)).status, 404);
  assert.equal((await change(readerToken, replacement, row.id)).status, 403);
  assert.equal((await change(owner, { ...replacement, address: other.address }, row.id)).status, 400);
  assert.equal((await change(owner, replacement, row.id)).status, 200);
  const readerView = await (await read(readerToken)).json();
  assert.equal(readerView.canEdit, false);
  assert.deepEqual(readerView.wallets.find(x => x.id === row.id), { id: row.id, ...replacement, address: guest.address });
  assert.deepEqual((await (await read(otherToken)).json()).wallets, []);
  const denied = await challenge(guest);
  assert.equal((await post("/verify", { id: denied.id, signature: guest.sign(denied.message) })).status, 403);
  memberships.set(member.address, { issuer: "second", permissions: new Set(["portfolio:read", "portfolio:write"]) });
  assert.equal((await change(owner, replacement, row.id)).status, 401);
  memberships.delete(member.address);
  assert.equal((await change(owner, replacement, row.id)).status, 401);
  assert.equal((await read(owner)).status, 401);
});

test("portal assets expose no issuer data before sign-in and logout revokes the session", async t => {
  const { member, origin, post, challenge } = await fixture(t);
  const portal = await fetch(origin + "/portal");
  assert.equal(portal.status, 200);
  assert.match(portal.headers.get("content-security-policy"), /script-src 'self'/);
  assert.match(portal.headers.get("content-security-policy"), /style-src 'self'/);
  const html = await portal.text();
  assert.match(html, /id="portfolio"[^>]*hidden/);
  assert.match(html, /Illustrative fixture/);
  assert.doesNotMatch(html, /Example Issuer \(synthetic\)/);
  assert.match((await fetch(origin + "/portal.css")).headers.get("content-type"), /^text\/css/);
  assert.equal((await fetch(origin + "/portal-logo.png")).status, 200);
  assert.equal((await fetch(origin + "/portfolio")).status, 401);

  const ch = await challenge();
  const { session } = await (await post("/verify", { id: ch.id, signature: member.sign(ch.message) })).json();
  const headers = { Authorization: "Bearer " + session };
  const logout = caller => fetch(origin + "/logout", {
    method: "POST", headers: { ...headers, Origin: caller, "Content-Type": "application/json" }, body: "{}"
  });
  assert.equal((await logout("http://other.invalid")).status, 403);
  assert.equal((await fetch(origin + "/portfolio", { headers })).status, 200);
  assert.equal((await logout(origin)).status, 200);
  assert.equal((await fetch(origin + "/portfolio", { headers })).status, 401);
});

test("multi-issuer roster requires an allowed scope and does not cross issuer roles", async t => {
  const { member, reader, memberships, origin, post, challenge } = await fixture(t);
  memberships.set(member.address, [
    memberships.get(member.address),
    { issuer: "second", permissions: new Set(["portfolio:read", "investors:read"]) }
  ]);
  async function login(wallet) {
    const ch = await challenge(wallet);
    const response = await post("/verify", { id: ch.id, signature: wallet.sign(ch.message) });
    assert.equal(response.status, 200);
    return (await response.json()).session;
  }
  const token = await login(member), single = await login(reader);
  const get = (route, bearer, issuer) => fetch(origin + route, {
    headers: { Authorization: "Bearer " + bearer, ...(issuer ? { "X-IssuerLink-Issuer": issuer } : {}) }
  });
  assert.equal((await fetch(origin + "/investors")).status, 401);
  assert.equal((await get("/investors", token)).status, 403);
  assert.equal((await get("/investors", token, "fake")).status, 403);
  assert.equal((await get("/investors", single, "second")).status, 403);
  const result = await (await get("/issuers", token)).json();
  assert.deepEqual(result.issuers.map(row => row.id), ["example", "second"]);
  const example = await (await get("/investors", token, "example")).json();
  const second = await (await get("/investors", token, "second")).json();
  assert.deepEqual(example.investors.map(row => row.id), ["EX-001", "EX-002"]);
  assert.deepEqual(second.investors.map(row => row.id), ["SE-001"]);
  assert.equal((await (await get("/portfolio", token, "example")).json()).canEdit, true);
  assert.equal((await (await get("/portfolio", token, "second")).json()).canEdit, false);
  const denied = await fetch(origin + "/portfolio/wallets", {
    method: "POST", headers: {
      Origin: origin, "Content-Type": "application/json", Authorization: "Bearer " + token,
      "X-IssuerLink-Issuer": "second"
    },
    body: JSON.stringify({ address: member.address, label: "Wrong issuer", purpose: "Treasury" })
  });
  assert.equal(denied.status, 403);
  memberships.get(member.address)[1].permissions.delete("investors:read");
  assert.equal((await get("/investors", token, "second")).status, 403);
  assert.equal((await get("/portfolio", token, "second")).status, 200);
  memberships.set(reader.address, [memberships.get(reader.address), memberships.get(member.address)[1]]);
  assert.equal((await get("/portfolio", single, "second")).status, 403);
  memberships.get(member.address).pop();
  assert.equal((await get("/portfolio", token, "second")).status, 403);
});

test("consideration and issuance drafts remain scoped, exact, and human-reviewed", async t => {
  const { member, other, reader, origin, post, challenge } = await fixture(t);
  async function login(wallet) {
    const ch = await challenge(wallet);
    return (await (await post("/verify", { id: ch.id, signature: wallet.sign(ch.message) })).json()).session;
  }
  const [owner, stranger, viewer] = await Promise.all([member, other, reader].map(login));
  const send = (token, method = "GET", path = "", body, issuer = "example") => fetch(origin + "/issuance-drafts" + path, {
    method, headers: { Authorization: "Bearer " + token, "X-IssuerLink-Issuer": issuer, Origin: origin, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const input = { quantity: "9007199254740993", consideration: [
    { type: "Fiat", currency: "USD", amount: "999999999999.99" },
    { type: "Other", currency: "", amount: "1.125" }
  ] };
  assert.equal((await fetch(origin + "/issuance-drafts")).status, 401);
  assert.equal((await send(stranger)).status, 403);
  assert.equal((await send(viewer, "POST", "", input)).status, 403);
  for (const bad of [{ ...input, quantity: "1.5" }, { ...input, issuer: "second" },
    { ...input, consideration: [{ type: "Fiat", currency: "USD", amount: "1e3" }] }]) {
    assert.equal((await send(owner, "POST", "", bad)).status, 400);
  }
  const created = await send(owner, "POST", "", input);
  assert.equal(created.status, 201);
  const draft = await created.json();
  assert.equal(draft.status, "draft");
  assert.equal(draft.quantity, input.quantity);
  assert.equal(draft.consideration[0].amount, input.consideration[0].amount);
  assert.deepEqual((await (await send(stranger, "GET", "", undefined, "second")).json()).drafts, []);
  const path = "/" + draft.id;
  assert.equal((await send(stranger, "POST", path + "/submit", {}, "second")).status, 404);
  assert.equal((await send(owner, "POST", path + "/review", { confirmed: true })).status, 409);
  assert.equal((await send(owner, "POST", path + "/submit", {})).status, 200);
  assert.equal((await send(viewer, "POST", path + "/review", { confirmed: true })).status, 403);
  assert.equal((await send(owner, "POST", path + "/review", { confirmed: false })).status, 400);
  const reviewed = await send(owner, "POST", path + "/review", { confirmed: true });
  assert.equal(reviewed.status, 200);
  const result = await reviewed.json();
  assert.equal(result.status, "reviewed");
  assert.deepEqual(result.timeline.map(step => step.event), [
    "Consideration recorded in demo", "Issuance draft created", "Submitted for human review", "Marked reviewed in demo"
  ]);
  assert.equal((await send(owner, "POST", path + "/review", { confirmed: true })).status, 409);
});


test("Activity shell and exact local assets load without exposing issuer data", async t => {
  const { origin } = await fixture(t);
  const page = await fetch(origin + "/portal");
  const html = await page.text();
  assert.match(html, /id="portfolio"[^>]*hidden/);
  assert.match(html, /id="activity"[^>]*hidden/);
  assert.match(html, /href="#activity"/);
  assert.doesNotMatch(html, /stellar\.expert|figma\.com\/api\/mcp/);
  assert.match(page.headers.get("content-security-policy"), /img-src 'self'/);
  const script = await fetch(origin + "/activity.js");
  assert.match(script.headers.get("content-type"), /text\/javascript/);
  assert.match(await script.text(), /Synthetic|demonstration/);
  const assets = [
    "imgImage2.png", "imgXDiamondFill.svg", "imgBarChartSteps.svg", "imgHddRack.svg",
    "imgWallet.svg", "imgCalendarEvent.svg", "imgBuildings.svg", "imgVector.svg",
    "imgEllipse1.svg", "imgGroup222.svg", "imgGroup223.svg", "imgBoxArrowBg45.svg", "imgBoxArrow45.svg"
  ];
  for (const asset of assets) {
    const response = await fetch(origin + "/portal-assets/" + asset);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^image\//);
    assert.ok((await response.arrayBuffer()).byteLength > 0);
  }
  assert.equal((await fetch(origin + "/portal-assets/unknown.svg")).status, 404);
  assert.equal((await fetch(origin + "/portfolio")).status, 401);
});

test("synthetic meetings are read-only and isolated to the authorized issuer", async t => {
  const { member, reader, memberships, origin, post, challenge } = await fixture(t);
  const exampleGrant = memberships.get(member.address);
  memberships.set(member.address, [exampleGrant, { issuer: "second", permissions: new Set(["portfolio:read"]) }]);
  async function login(wallet) {
    const ch = await challenge(wallet);
    return (await (await post("/verify", { id: ch.id, signature: wallet.sign(ch.message) })).json()).session;
  }
  const token = await login(member), readerToken = await login(reader);
  const get = (bearer, issuer) => fetch(origin + "/meetings", {
    headers: { Authorization: "Bearer " + bearer, ...(issuer ? { "X-IssuerLink-Issuer": issuer } : {}) }
  });
  assert.equal((await fetch(origin + "/meetings")).status, 401);
  assert.equal((await get(token)).status, 403);
  assert.equal((await get(readerToken, "second")).status, 403);
  assert.equal((await get(token, "missing")).status, 403);
  const example = await (await get(token, "example")).json();
  assert.equal(example.meetings.filter(row => row.period === "upcoming").length, 2);
  assert.equal(example.meetings.filter(row => row.period === "archive").length, 4);
  assert.deepEqual(await (await get(token, "second")).json(), { meetings: [] });
  const deniedWrite = await fetch(origin + "/meetings", {
    method: "POST", headers: { Origin: origin, Authorization: "Bearer " + token, "X-IssuerLink-Issuer": "example", "Content-Type": "application/json" }, body: "{}"
  });
  assert.equal(deniedWrite.status, 404);
  memberships.set(member.address, [exampleGrant]);
  assert.equal((await get(token, "second")).status, 403);
});

test("Settings remains a hidden read-only view backed by the authenticated portfolio", async t => {
  const { origin } = await fixture(t);
  const html = await (await fetch(origin + "/portal")).text();
  assert.match(html, /href="#settings"/);
  assert.match(html, /id="settings"[^>]*hidden/);
  assert.match(html, /id="settings-issuer"><\/dd>/);
  assert.match(html, /id="settings-wallet-purposes"[^>]*><\/ul>/);
  assert.doesNotMatch(html, /Demo Issuer \(synthetic\)|read-only portfolio access|fixture account/i);
  assert.equal((await fetch(origin + "/portfolio")).status, 401);
  assert.equal((await fetch(origin + "/settings")).status, 404);
  assert.equal((await fetch(origin + "/settings", { method: "POST" })).status, 404);
});

test("Filings are synthetic, issuer-scoped and read-only", async t => {
  const { origin, member, reader, memberships, challenge, post } = await fixture(t);
  const grant = memberships.get(member.address);
  const second = { issuer: "second", permissions: new Set(["portfolio:read"]) };
  memberships.set(member.address, [grant, second]);
  async function login(wallet) {
    const ch = await challenge(wallet);
    return (await (await post("/verify", { id: ch.id, signature: wallet.sign(ch.message) })).json()).session;
  }
  const token = await login(member), readerToken = await login(reader);
  const get = (token, scope, method = "GET") => fetch(origin + "/filings", {
    method, headers: { Authorization: "Bearer " + token, ...(scope ? { "X-IssuerLink-Issuer": scope } : {}) }
  });
  assert.equal((await fetch(origin + "/filings")).status, 401);
  assert.equal((await get(token)).status, 403);
  assert.equal((await get(readerToken, "second")).status, 403);
  assert.equal((await get(token, "unknown")).status, 403);
  const { filings } = await (await get(token, "example")).json();
  assert.deepEqual(filings.map(row => row.status), ["draft", "archived"]);
  for (const row of filings) assert.deepEqual(Object.keys(row).sort(), ["form", "status", "title"]);
  assert.deepEqual(await (await get(token, "second")).json(), { filings: [] });
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) assert.equal((await get(token, "example", method)).status, 404);
  memberships.set(member.address, [grant]);
  assert.equal((await get(token, "second")).status, 403);
});

test("Issuer records link from the portal and remain synthetic, scoped, and read-only", async t => {
  const { origin, member, reader, memberships, challenge, post } = await fixture(t);
  const grant = memberships.get(member.address);
  const second = { issuer: "second", permissions: new Set(["portfolio:read"]) };
  memberships.set(member.address, [grant, second]);
  async function login(wallet) {
    const ch = await challenge(wallet);
    return (await (await post("/verify", { id: ch.id, signature: wallet.sign(ch.message) })).json()).session;
  }
  const authenticated = await login(member);
  const readOnly = await login(reader);
  const page = await (await fetch(origin + "/portal")).text();
  const navigation = await (await fetch(origin + "/activity.js")).text();
  for (const [view, title] of [
    ["dividends", "Cash distribution example"],
    ["insider-trading", "Reporting example"],
    ["restricted-shares", "Holding restriction example"]
  ]) {
    assert.ok(page.includes('href="#' + view + '"'));
    assert.ok(page.includes('id="' + view + '" aria-labelledby="' + view + '-title" hidden'));
    assert.ok(navigation.includes('["#' + view + '"'));
    assert.ok(!page.includes(title));
    const url = origin + "/issuer-records/" + view;
    const get = (token, scope, method = "GET") => fetch(url, {
      method, headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(scope ? { "X-IssuerLink-Issuer": scope } : {})
      }
    });
    assert.equal((await get()).status, 401);
    assert.equal((await get(authenticated)).status, 403);
    assert.equal((await get(readOnly, "second")).status, 403);
    assert.deepEqual(await (await get(authenticated, "second")).json(), { records: [] });
    for (const token of [authenticated, readOnly]) {
      const { records } = await (await get(token, "example")).json();
      assert.equal(records.length, 1);
      assert.equal(records[0].title, title);
      assert.deepEqual(Object.keys(records[0]).sort(), ["detail", "status", "title"]);
    }
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      assert.equal((await get(authenticated, "example", method)).status, 404);
    }
  }
  memberships.set(member.address, [grant]);
  assert.equal((await fetch(origin + "/issuer-records/dividends", { headers: {
    Authorization: "Bearer " + authenticated, "X-IssuerLink-Issuer": "second"
  } })).status, 403);
});
