const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resolveIssuerSender } = require("../src/email/resolve-issuer-sender");

const now = 100000000;
const fallback = "notices@issuerlink.example";
const config = { issuerId: "synthetic-issuer", domain: "Notice.Example.com",
  organizationDomain: "example.com", identityId: "fixture-identity", status: "active" };
const verification = { issuerId: config.issuerId, domain: "notice.example.com", identityId: config.identityId,
  checkedAt: now - 10, canSend: true, dkim: "verified", mailFrom: "verified",
  mailFromDomain: "bounce.notice.example.com", dmarcAlignmentVerified: true };
const base = { issuerId: config.issuerId, localPart: "proxy", fallback, config, verification, now };

test("chooses a current, tenant-scoped and aligned branded sender", () => {
  assert.deepEqual(resolveIssuerSender(base), {
    from: "proxy@notice.example.com", branded: true, identityId: "fixture-identity",
    mailFrom: "bounce.notice.example.com", verifiedAt: now - 10,
  });
});

test("pending, removed, or substituted identities fall back to the normal sender", () => {
  for (const candidate of [null, { ...config, status: "pending" },
    { ...config, status: "revoked" }, { ...config, issuerId: "other" },
    { ...config, identityId: "replacement-without-verification" },
    { ...config, domain: "example.com" }, { ...config, domain: "notice.example.com.bad.net" }]) {
    const chosen = resolveIssuerSender({ ...base, config: candidate });
    assert.equal(chosen.from, fallback);
    assert.equal(chosen.branded, false);
  }
});

test("requires bounded freshness and aligned provider checks", () => {
  for (const changes of [{ issuerId: "other" }, { domain: "other.example.com" }, { canSend: false },
    { checkedAt: now + 1 }, { checkedAt: 0 }, { dkim: "pending" },
    { mailFromDomain: "bounce.example.com" }, { dmarcAlignmentVerified: false }]) {
    assert.equal(resolveIssuerSender({ ...base, verification: { ...verification, ...changes } }).from, fallback);
  }
  assert.throws(() => resolveIssuerSender({ ...base, localPart: "a\r\nBcc: x" }), /Unsupported/);
  assert.throws(() => resolveIssuerSender({ ...base, fallback: "unverified sender" }), /standard/);
});
