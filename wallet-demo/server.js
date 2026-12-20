"use strict";
const { createHash, createPublicKey, randomBytes, verify } = require("node:crypto");
const { createServer } = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const { demoIssuanceStore } = require("./issuance");
const audience = "issuerlink-wallet-portfolio-demo";
function keyFor(address) {
  if (typeof address !== "string" || !/^G[A-Z2-7]{55}$/.test(address)) throw Error("Invalid Stellar public key");
  let bits = 0, n = 0;
  const bytes = [];
  for (const c of address) {
    bits = (bits << 5) | alphabet.indexOf(c);
    n += 5;
    if (n >= 8) { n -= 8; bytes.push((bits >>> n) & 255); }
  }
  let crc = 0;
  for (const byte of bytes.slice(0, 33)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ ((crc & 32768) ? 0x1021 : 0)) & 65535;
  }
  if (bytes[0] !== 48 || bytes[33] !== (crc & 255) || bytes[34] !== (crc >>> 8)) throw Error("Invalid Stellar public key");
  return createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(bytes.slice(1, 33))]), type: "spki", format: "der" });
}
function digest(message) {
  return createHash("sha256").update("Stellar Signed Message:\n").update(message, "utf8").digest();
}
const demoRecords = new Map([
  ["/issuer-records/dividends", { title: "Cash distribution example", status: "Scheduled", detail: "Illustrative record date: 2030-06-15. No payout is scheduled." }],
  ["/issuer-records/insider-trading", { title: "Reporting example", status: "Needs review", detail: "Fictional internal review item. No trade is submitted or cleared." }],
  ["/issuer-records/restricted-shares", { title: "Holding restriction example", status: "Restricted", detail: "Fictional restriction record. No restriction is released." }],
]);
const purposes = new Set(["Treasury", "Employee grants", "Restricted holdings", "Operating reserve"]);
function demoMemberships(member, reader, otherMember, multi = false) {
  const map = new Map();
  for (const [address, issuer, owner] of [[member, "example", true], [reader, "example", false], [otherMember, "second", true]]) {
    if (address === undefined && (!owner || issuer === "second")) continue;
    keyFor(address);
    if (map.has(address)) throw Error("Demo members must be distinct");
    map.set(address, { issuer, permissions: new Set(owner ? ["portfolio:read", "portfolio:write", "investors:read", "issuance:write", "issuance:review"] : ["portfolio:read", "investors:read"]) });
  }
  if (multi) map.set(member, [
    map.get(member),
    { issuer: "second", permissions: new Set(["portfolio:read", "investors:read"]) }
  ]);
  return map;
}
const investorFixtures = new Map([
  ["example", [{ name: "Sample account A", id: "EX-001", type: "Individual" }, { name: "Sample account B", id: "EX-002", type: "Joint" }]],
  ["second", [{ name: "Sample account C", id: "SE-001", type: "Trust" }]]
]);

function demoPortfolioStore() {
  const walletsByIssuer = new Map([
    ["example", [{ id: "demo-treasury", purpose: "Treasury", label: "Example treasury" }, { id: "demo-grants", purpose: "Employee grants", label: "Example grant pool" }, { id: "demo-restricted", purpose: "Restricted holdings", label: "Example restricted pool" }]],
    ["second", []]
  ]);
  return {
    list(issuer) { return walletsByIssuer.get(issuer).map(row => ({ ...row })); },
    add(issuer, wallet) { walletsByIssuer.get(issuer).push({ ...wallet }); },
    update(issuer, id, metadata) {
      const row = walletsByIssuer.get(issuer).find(wallet => wallet.id === id);
      if (!row) return undefined;
      Object.assign(row, metadata);
      return { ...row };
    }
  };
}
function app({ origin, member, reader, otherMember, multi = false, now = Date.now, memberships = demoMemberships(member, reader, otherMember, multi), portfolioStore = demoPortfolioStore(), issuanceStore = demoIssuanceStore() }) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)) throw Error("Loopback HTTP only");
  const titles = new Map([["example", "Example Issuer (synthetic)"], ["second", "Second Issuer (synthetic)"]]);
  const grantsFor = address => {
    const grants = memberships.get(address);
    return (Array.isArray(grants) ? grants : [grants])
      .filter(grant => titles.has(grant?.issuer) && grant.permissions.has("portfolio:read"));
  };
  const challenges = new Map(), sessions = new Map();
  const token = () => randomBytes(32).toString("hex");
  const html = fs.readFileSync(path.join(__dirname, "index.html"));
  const script = fs.readFileSync(path.join(__dirname, "client.js"));
  const assets = new Map([
    ["/", [html, "text/html; charset=utf-8"]],
    ["/client.js", [script, "text/javascript; charset=utf-8"]],
    ["/portal", [fs.readFileSync(path.join(__dirname, "portal.html")), "text/html; charset=utf-8"]],
    ["/portal.css", [fs.readFileSync(path.join(__dirname, "portal.css")), "text/css; charset=utf-8"]],
    ["/portal-logo.png", [fs.readFileSync(path.join(__dirname, "../public/favicon-32x32.png")), "image/png"]]
  ]);
  assets.set("/activity.js", [fs.readFileSync(path.join(__dirname, "activity.js")), "text/javascript; charset=utf-8"]);
  for (const name of ["imgImage2.png", "imgXDiamondFill.svg", "imgBarChartSteps.svg", "imgHddRack.svg", "imgWallet.svg", "imgCalendarEvent.svg", "imgBuildings.svg", "imgVector.svg", "imgEllipse1.svg", "imgGroup222.svg", "imgGroup223.svg", "imgBoxArrowBg45.svg", "imgBoxArrow45.svg"]) {
    assets.set("/portal-assets/" + name, [fs.readFileSync(path.join(__dirname, "assets", name)), name.endsWith(".png") ? "image/png" : "image/svg+xml"]);
  }
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const send = (status, response) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(response));
    };
    if (req.headers.host !== new URL(origin).host) return send(403, { error: "Unexpected host" });
    if (req.method === "GET" && assets.has(req.url)) {
      const [asset, type] = assets.get(req.url);
      res.writeHead(200, { "Content-Type": type });
      return res.end(asset);
    }
    const time = now();
    for (const map of [challenges, sessions]) for (const [id, row] of map) if (row.expires <= time) map.delete(id);
    const auth = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || "");
    const session = auth && sessions.get(auth[1]);
    const grants = session ? grantsFor(session.address).filter(grant => session.issuers.has(grant.issuer)) : [];
    const requested = req.headers["x-issuerlink-issuer"];
    const scope = requested === undefined && session?.issuers.size === 1 ? session.issuers.values().next().value : requested;
    const current = grants.find(grant => grant.issuer === scope);
    if (req.method === "GET" && req.url === "/issuers") {
      if (!session) return send(401, { error: "Sign in to view the issuer list" });
      if (!grants.length) return send(403, { error: "No issuer access" });
      return send(200, { issuers: grants.map(grant => ({ id: grant.issuer, name: titles.get(grant.issuer) })) });
    }
    if (req.method === "GET" && demoRecords.has(req.url)) {
      if (!session) return send(401, { error: "Sign in to view issuer records" });
      if (!current?.permissions.has("portfolio:read")) return send(403, { error: "No issuer record access" });
      return send(200, { records: current.issuer === "example" ? [demoRecords.get(req.url)] : [] });
    }
    if (req.method === "GET" && req.url === "/filings") {
      if (!session) return send(401, { error: "Sign in to view filings" });
      if (!current) return send(403, { error: "No issuer filing access" });
      const filings = current.issuer === "example" ? [
        { form: "10-Q", title: "Quarterly report example", status: "draft" },
        { form: "8-K", title: "Current report example", status: "archived" }
      ] : [];
      return send(200, { filings });
    }
    if (req.method === "GET" && req.url === "/meetings") {
      if (!session) return send(401, { error: "Sign in to view meetings" });
      if (!current) return send(403, { error: "No issuer meeting access" });
      const demoMeetings = [[14, "Upcoming annual meeting"], [35, "Upcoming governance briefing"], [-12, "Annual meeting archive"], [-45, "Governance briefing archive"], [-90, "Investor briefing archive"], [-130, "Quarterly update archive"]];
      const meetings = current.issuer === "example" ? demoMeetings.map(([offset, title]) => ({
        title, date: new Date(time + offset * 86_400_000).toISOString().slice(0, 10), period: offset > 0 ? "upcoming" : "archive"
      })) : [];
      return send(200, { meetings });
    }
    if (req.method === "GET" && req.url === "/investors") {
      if (!session) return send(401, { error: "Sign in to view investors" });
      if (!current?.permissions.has("investors:read")) return send(403, { error: "No issuer investor access" });
      return send(200, { investors: investorFixtures.get(current.issuer) });
    }
    const issuanceRoute = /^\/issuance-drafts(?:\/([a-f0-9]{64})\/(submit|review))?$/.exec(req.url);
    const issuanceRead = req.method === "GET" && issuanceRoute && !issuanceRoute[1];
    const issuanceWrite = req.method === "POST" && issuanceRoute;
    const issuancePermission = issuanceRoute?.[2] === "review" ? "issuance:review" : "issuance:write";
    if (issuanceRead || issuanceWrite) {
      if (!session) return send(401, { error: "Sign in to view issuance drafts" });
      if (!current) return send(403, { error: "No issuer issuance access" });
      if (issuanceRead) return send(200, {
        drafts: issuanceStore.list(current.issuer),
        canWrite: current.permissions.has("issuance:write"),
        canReview: current.permissions.has("issuance:review")
      });
      if (!current.permissions.has(issuancePermission)) return send(403, { error: "No issuer issuance permission" });
    }
    const route = /^\/portfolio\/wallets(?:\/([a-z0-9-]{1,64}))?$/.exec(req.url);
    const read = req.method === "GET" && req.url === "/portfolio";
    const create = req.method === "POST" && route && !route[1];
    const edit = req.method === "PATCH" && route && route[1];
    if (read || create || edit) {
      if (!session || (requested === undefined && grants.length === 0)) return send(401, { error: "Sign in to view the portfolio" });
      if (!current) return send(403, { error: "No issuer portfolio access" });
      if (read) return send(200, { issuer: titles.get(current.issuer), canEdit: current.permissions.has("portfolio:write"), canReadInvestors: current.permissions.has("investors:read"), wallets: portfolioStore.list(current.issuer) });
      if (!current.permissions.has("portfolio:write")) return send(403, { error: "Portfolio access is read-only" });
    } else if (!issuanceWrite && (req.method !== "POST" || !["/challenge", "/verify", "/logout"].includes(req.url))) {
      return send(404, { error: "Not found" });
    }
    if (req.headers.origin !== origin || req.headers["content-type"] !== "application/json") return send(403, { error: "Unexpected request origin or content type" });
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2048) { send(413, { error: "Request too large" }); return; }
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (!body || Object.getPrototypeOf(body) !== Object.prototype) throw Error();
      if (issuanceWrite) {
        if (session.expires <= now() || sessions.get(auth[1]) !== session || !grantsFor(session.address).includes(current) ||
            !current.permissions.has(issuancePermission)) return send(403, { error: "No issuer issuance permission" });
        const time = new Date(now()).toISOString();
        const [status, record] = issuanceRoute[1]
          ? issuanceStore.move(current.issuer, issuanceRoute[1], issuanceRoute[2], body, time)
          : issuanceStore.create(current.issuer, token(), body, time);
        return send(status, record);
      }
      if (create || edit) {
        // A membership can change while a request body is being read.
        if (session.expires <= now() || sessions.get(auth[1]) !== session || !grantsFor(session.address).includes(current) || !current.permissions.has("portfolio:write")) {
          return send(403, { error: "No issuer portfolio write access" });
        }
        const keys = Object.keys(body).sort().join(",");
        if (keys !== (create ? "address,label,purpose" : "label,purpose") ||
            typeof body.label !== "string" || !/^[\p{L}\p{N} .()&'-]{1,60}$/u.test(body.label.trim()) ||
            !purposes.has(body.purpose)) throw Error();
        const record = { label: body.label.trim(), purpose: body.purpose };
        if (create) {
          keyFor(body.address);
          const walletRows = portfolioStore.list(current.issuer);
          if (walletRows.length >= 32) return send(409, { error: "Portfolio demo limit reached" });
          if (walletRows.some(row => row.address === body.address)) return send(409, { error: "Address already tracked" });
          const wallet = { id: token(), ...record, address: body.address };
          portfolioStore.add(current.issuer, wallet);
          return send(201, wallet);
        }
        const row = portfolioStore.update(current.issuer, route[1], record);
        if (!row) return send(404, { error: "Wallet not found" });
        return send(200, row);
      }
      if (req.url === "/logout") {
        if (Object.keys(body).length) throw Error();
        if (session) sessions.delete(auth[1]);
        return send(200, { signedOut: true });
      }
      if (req.url === "/challenge") {
        if (Object.keys(body).length !== 1) throw Error();
        keyFor(body.address);
        if (challenges.size >= 256) return send(429, { error: "Too many pending challenges" });
        const id = token(), expires = now() + 120000;
        const message = [
          "IssuerLink wallet sign-in demo (not a transaction).",
          "Origin: " + origin,
          "Audience: " + audience,
          "Wallet: " + body.address,
          "Nonce: " + id,
          "Expires: " + new Date(expires).toISOString()
        ].join("\n");
        challenges.set(id, { address: body.address, expires, message });
        return send(200, { id, message });
      }
      if (Object.keys(body).length !== 2 || typeof body.id !== "string" || !/^[a-f0-9]{64}$/.test(body.id)) throw Error();
      const challenge = challenges.get(body.id);
      challenges.delete(body.id);
      if (!challenge || challenge.expires <= now()) return send(401, { error: "Challenge expired or already used" });
      if (typeof body.signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(body.signature)) throw Error();
      const signature = Buffer.from(body.signature, "base64");
      if (signature.toString("base64") !== body.signature || !verify(null, digest(challenge.message), keyFor(challenge.address), signature)) {
        return send(401, { error: "Invalid wallet signature" });
      }
      const permitted = grantsFor(challenge.address);
      if (!permitted.length) return send(403, { error: "No issuer portfolio access" });
      if (sessions.size >= 64) return send(429, { error: "Too many sessions" });
      const sessionToken = token();
      sessions.set(sessionToken, { address: challenge.address, issuers: new Set(permitted.map(grant => grant.issuer)), expires: now() + 300000 });
      return send(200, { session: sessionToken });
    } catch {
      return send(400, { error: "Invalid request" });
    }
  }).on("error", () => { process.exitCode = 1; });
}
if (require.main === module) {
  const port = Number(process.env.ISSUERLINK_WALLET_DEMO_PORT || 4177);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid demo port");
  const origin = "http://127.0.0.1:" + port;
  app({ origin, member: process.env.ISSUERLINK_WALLET_DEMO_MEMBER, reader: process.env.ISSUERLINK_WALLET_DEMO_READER, otherMember: process.env.ISSUERLINK_WALLET_DEMO_OTHER_MEMBER, multi: process.env.ISSUERLINK_WALLET_DEMO_MULTI_MEMBER === "1" }).listen(port, "127.0.0.1", () => console.log("IssuerLink synthetic wallet demo: " + origin));
}
module.exports = { app, keyFor, digest, demoMemberships };
