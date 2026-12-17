"use strict";

const LOCAL_PARTS = new Set(["proxy", "notices"]);
const MAX_VERIFICATION_AGE = 24 * 60 * 60 * 1000;
const ADDRESS = /^[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9.-]{1,253}$/i;

function domainValue(input) {
  if (typeof input !== "string" || input.length > 253 || input.trim() !== input) return null;
  const value = input.toLowerCase();
  const domains = value.split(".");
  if (domains.length < 2 || !/^[a-z]{2,63}$/.test(domains.at(-1))
      || domains.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return value;
}

function verifiedSubdomain(input, base) {
  const domain = domainValue(input);
  const parent = domainValue(base);
  return domain && parent && domain.endsWith("." + parent) ? domain : null;
}

function validFallback(fallback) {
  if (typeof fallback !== "string" || !ADDRESS.test(fallback)) return false;
  const [local, domain] = fallback.split("@");
  return Boolean(local && domainValue(domain));
}

/**
 * Plan a sender for an existing IssuerLink queue, without sending or resolving
 * DNS. The issuer ID must come from the authenticated tenant and verification
 * must be a fresh server-owned provider snapshot, never a request-body flag.
 */
function resolveIssuerSender({ issuerId, localPart, fallback, config, verification, now = Date.now() }) {
  if (!validFallback(fallback)) throw new Error("A verified standard IssuerLink sender is required.");
  if (!LOCAL_PARTS.has(localPart)) throw new Error("Unsupported shareholder mail category.");
  const standard = reason => ({ from: fallback, branded: false, reason });
  if (!config || !issuerId || config.issuerId !== issuerId) return standard("not-configured");
  if (config.status !== "active") return standard("not-active");
  const domain = verifiedSubdomain(config.domain, config.organizationDomain);
  if (!domain || !config.identityId || !verification || verification.issuerId !== issuerId
      || verification.identityId !== config.identityId || domainValue(verification.domain) !== domain) {
    return standard("unverified");
  }
  const mailFrom = verifiedSubdomain(verification.mailFromDomain, domain);
  if (!mailFrom || verification.canSend !== true || verification.dkim !== "verified"
      || verification.mailFrom !== "verified" || verification.dmarcAlignmentVerified !== true) {
    return standard("unverified");
  }
  if (!Number.isFinite(now) || !Number.isFinite(verification.checkedAt) ||
      verification.checkedAt > now || now - verification.checkedAt > MAX_VERIFICATION_AGE) {
    return standard("stale-verification");
  }
  return { from: localPart + "@" + domain, branded: true,
    identityId: config.identityId, mailFrom, verifiedAt: verification.checkedAt };
}

module.exports = { resolveIssuerSender };
