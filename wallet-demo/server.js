"use strict";
const { createHash, createPublicKey, randomBytes, verify } = require("node:crypto");
const { createServer } = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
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
function app({ origin, member, now = Date.now }) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)) throw Error("Loopback HTTP only");
  keyFor(member);
  const memberships = new Map([[member, { issuer: "Example Issuer (synthetic)", permissions: new Set(["portfolio:read"]) }]]);
  const walletRows = [{ purpose: "Treasury", label: "Example treasury" }, { purpose: "Employee grants", label: "Example grant pool" }, { purpose: "Restricted holdings", label: "Example restricted pool" }];
  const challenges = new Map(), sessions = new Map();
  const token = () => randomBytes(32).toString("hex");
  const html = fs.readFileSync(path.join(__dirname, "index.html"));
  const script = fs.readFileSync(path.join(__dirname, "client.js"));
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const send = (status, response) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(response));
    };
    if (req.headers.host !== new URL(origin).host) return send(403, { error: "Unexpected host" });
    if (req.method === "GET" && ["/", "/client.js"].includes(req.url)) {
      res.writeHead(200, { "Content-Type": req.url === "/" ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8" });
      return res.end(req.url === "/" ? html : script);
    }
    const time = now();
    for (const map of [challenges, sessions]) for (const [id, row] of map) if (row.expires <= time) map.delete(id);
    if (req.method === "GET" && req.url === "/portfolio") {
      const auth = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || "");
      const session = auth && sessions.get(auth[1]);
      const access = session && memberships.get(session.address);
      if (!access?.permissions.has("portfolio:read")) return send(401, { error: "Sign in to view the portfolio" });
      return send(200, { issuer: access.issuer, wallets: walletRows });
    }
    if (req.method !== "POST" || !["/challenge", "/verify"].includes(req.url)) return send(404, { error: "Not found" });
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
      if (!memberships.get(challenge.address)?.permissions.has("portfolio:read")) return send(403, { error: "No issuer portfolio access" });
      if (sessions.size >= 64) return send(429, { error: "Too many sessions" });
      const session = token();
      sessions.set(session, { address: challenge.address, expires: now() + 300000 });
      return send(200, { session });
    } catch {
      return send(400, { error: "Invalid request" });
    }
  }).on("error", () => { process.exitCode = 1; });
}
if (require.main === module) {
  const port = Number(process.env.ISSUERLINK_WALLET_DEMO_PORT || 4177);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid demo port");
  const origin = "http://127.0.0.1:" + port;
  app({ origin, member: process.env.ISSUERLINK_WALLET_DEMO_MEMBER }).listen(port, "127.0.0.1", () => console.log("IssuerLink synthetic wallet demo: " + origin));
}
module.exports = { app, keyFor, digest };
