const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawnSync } = require("node:child_process");
const { prepareCompanyUpdate } = require("../scripts/prepare-company-update.cjs");

const cik = "0000001234";
const now = Date.parse("2026-12-17T21:00:00Z");
const current = { cik, capturedAt: "2026-12-17T19:00:00Z",
  fields: { companyName: "Demo Corporation", businessPostalCode: "01002" } };
const desired = { cik, fields: { businessPostalCode: "01003" } };

test("compares only specified fields and redacts values by default", () => {
  const preview = prepareCompanyUpdate(current, desired, { now });
  assert.deepEqual(preview.changes, [{ field: "businessPostalCode" }]);
  assert.equal(preview.type, "COUPDAT");
  assert.equal(preview.submitted, false);
  assert.equal(preview.manualSubmissionRequired, true);
  assert.equal(preview.cik, undefined);
  const privatePreview = prepareCompanyUpdate(current, desired, { now, includeValues: true });
  assert.equal(privatePreview.cik, cik);
  assert.deepEqual(privatePreview.changes, [{ field: "businessPostalCode", before: "01002", after: "01003" }]);
});

test("unchanged and omitted fields don't cause any submission work", () => {
  const result = prepareCompanyUpdate(current, { cik, fields: { companyName: " Demo Corporation " } }, { now });
  assert.equal(result.status, "no-changes");
  assert.equal(result.manualSubmissionRequired, false);
  assert.deepEqual(result.changes, []);
});

test("rejects stale or mismatched records, unsupported fields and ambiguous removal", () => {
  assert.throws(() => prepareCompanyUpdate(current, { ...desired, cik: "0000056789" }, { now }), /do not match/);
  assert.throws(() => prepareCompanyUpdate(current, desired, { now: now + 86400000 }), /stale/);
  assert.throws(() => prepareCompanyUpdate(current, { ...desired, ccc: "fake" }, { now }), /not allowed/);
  assert.throws(() => prepareCompanyUpdate(current, { cik, fields: { businessEmail: "ops@example.com" } }, { now }), /must have a value/);
  assert.throws(() => prepareCompanyUpdate(current, { cik, fields: { companyName: "" } }, { now }), /Blanking/);
});

test("CLI accepts local fixtures, produces no values by default and preserves files", t => {
  const dir = mkdtempSync(join(tmpdir(), "issuerlink-compare-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const a = join(dir, "current.json"), b = join(dir, "desired.json");
  writeFileSync(a, JSON.stringify({ ...current, capturedAt: new Date().toISOString() }));
  writeFileSync(b, JSON.stringify(desired));
  const output = spawnSync(process.execPath,
    ["scripts/prepare-company-update.cjs", a, b], { encoding: "utf8" });
  assert.equal(output.status, 0, output.stderr);
  assert.doesNotMatch(output.stdout, /0000001234|01003|Demo Corporation/);
  assert.equal(JSON.parse(output.stdout).submitted, false);
  const rejected = spawnSync(process.execPath,
    ["scripts/prepare-company-update.cjs", "https://example.com/current.json", b], { encoding: "utf8" });
  assert.equal(rejected.status, 1);
  assert.doesNotMatch(rejected.stderr, /example\.com/);
});
