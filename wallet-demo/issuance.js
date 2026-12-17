"use strict";

const MAX_DRAFTS = 32;
const positiveInteger = /^[1-9]\d{0,15}$/;
const categories = new Set(["Fiat", "Security", "Other", "Custom"]);
const currencies = new Set(["USD", "EUR", "GBP", "CAD"]);
const nonFiatAmount = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/;
const money = /^(?:0|[1-9]\d{0,11})\.\d{2}$/;

function demoIssuanceStore() {
  const byIssuer = new Map();
  const rows = issuer => {
    if (!byIssuer.has(issuer)) byIssuer.set(issuer, new Map());
    return byIssuer.get(issuer);
  };
  const copy = row => structuredClone(row);
  return {
    list(issuer) { return [...rows(issuer).values()].map(copy); },
    create(issuer, id, body, time) {
      if (Object.keys(body).sort().join(",") !== "consideration,quantity" ||
          typeof body.quantity !== "string" || !positiveInteger.test(body.quantity) ||
          !Array.isArray(body.consideration) || body.consideration.length < 1 || body.consideration.length > 6 ||
          body.consideration.some(row =>
            !row || Object.getPrototypeOf(row) !== Object.prototype ||
            Object.keys(row).sort().join(",") !== "amount,currency,type" || !categories.has(row.type) ||
            typeof row.amount !== "string" || !/[1-9]/.test(row.amount) ||
            (row.type === "Fiat" ? (!money.test(row.amount) || !currencies.has(row.currency))
              : (!nonFiatAmount.test(row.amount) || row.currency !== "")))) {
        return [400, { error: "Enter positive whole shares and valid consideration amounts (two decimal places for fiat)" }];
      }
      if (rows(issuer).size >= MAX_DRAFTS) return [409, { error: "Issuance demo limit reached" }];
      const row = {
        id, quantity: body.quantity, status: "draft",
        consideration: body.consideration.map(row => ({ ...row, status: "recorded-in-demo" })),
        timeline: [{ event: "Consideration recorded in demo", at: time }, { event: "Issuance draft created", at: time }]
      };
      rows(issuer).set(id, row);
      return [201, copy(row)];
    },
    move(issuer, id, action, body, time) {
      if (Object.keys(body).sort().join(",") !== (action === "review" ? "confirmed" : "") ||
          (action === "review" && body.confirmed !== true)) {
        return [400, { error: "Explicit human confirmation is required to mark a draft reviewed" }];
      }
      const row = rows(issuer).get(id);
      if (!row) return [404, { error: "Issuance draft not found" }];
      if (row.status !== (action === "submit" ? "draft" : "awaiting-review")) {
        return [409, { error: "Issuance draft is not in the expected state" }];
      }
      row.status = action === "submit" ? "awaiting-review" : "reviewed";
      row.timeline.push({ event: action === "submit" ? "Submitted for human review" : "Marked reviewed in demo", at: time });
      return [200, copy(row)];
    }
  };
}

module.exports = { demoIssuanceStore };
