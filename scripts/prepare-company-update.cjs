#!/usr/bin/env node
"use strict";

const { closeSync, fstatSync, openSync, readSync } = require("node:fs");

const COMPANY_UPDATE_GUIDE =
  "https://www.sec.gov/submit-filings/filer-support-resources/how-do-i-guides/maintain-update-company-information";
const MAX_INPUT = 32 * 1024;
const MAX_BASELINE_AGE = 24 * 60 * 60 * 1000;
const fields = Object.freeze([
  "companyName", "businessPhone", "businessEmail",
  "businessAddressLine1", "businessAddressLine2", "businessCity", "businessRegion", "businessPostalCode",
  "mailingAddressLine1", "mailingAddressLine2", "mailingCity", "mailingRegion", "mailingPostalCode",
]);

function allowedObject(input, keys) {
  if (!input || typeof input !== "object" || Array.isArray(input)
      || Object.keys(input).some(key => !keys.includes(key))) {
    throw new Error("Unknown fields are not allowed. Supply only the documented local comparison fields.");
  }
  return input;
}

function validateCik(value) {
  if (typeof value !== "string" || !/^[0-9]{10}$/.test(value) || /^0+$/.test(value)) {
    throw new Error("Use the exact ten-digit, nonzero CIK as a string.");
  }
  return value;
}

function normalize(value, field) {
  if (typeof value !== "string" || value.length > 250 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(value)) {
    throw new Error("Comparison values must be short single-line strings.");
  }
  const text = value.trim();
  if (field === "businessEmail" && text && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/u.test(text)) {
    throw new Error("Supply a business email address, not a display name or account credential.");
  }
  return text;
}

function prepareCompanyUpdate(current, desired, { now = Date.now(), includeValues = false } = {}) {
  allowedObject(current, ["cik", "capturedAt", "fields"]);
  allowedObject(desired, ["cik", "fields"]);
  const cik = validateCik(current.cik);
  if (validateCik(desired.cik) !== cik) throw new Error("Current and desired filer CIKs do not match.");
  if (typeof current.capturedAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(current.capturedAt)) {
    throw new Error("Supply a current snapshot timestamp in UTC ISO format.");
  }
  const capturedAt = Date.parse(current.capturedAt);
  if (!Number.isFinite(capturedAt) || !Number.isFinite(now) || capturedAt > now ||
      now - capturedAt > MAX_BASELINE_AGE) {
    throw new Error("The filer snapshot is stale or from the future; reacquire it before reviewing changes.");
  }
  const before = allowedObject(current.fields, fields);
  const after = allowedObject(desired.fields, fields);
  const changes = [];
  for (const field of fields) {
    if (!Object.prototype.hasOwnProperty.call(after, field)) continue;
    if (!Object.prototype.hasOwnProperty.call(before, field)) {
      throw new Error("Each changed field must have a value in the current snapshot; use an empty string only for an observed empty field.");
    }
    const oldValue = normalize(before[field], field);
    const newValue = normalize(after[field], field);
    if (!newValue && oldValue) {
      throw new Error("Blanking an existing field is outside this local tool. Review that change directly in EDGAR.");
    }
    if (oldValue !== newValue) changes.push(includeValues ? { field, before: oldValue, after: newValue } : { field });
  }
  return {
    type: "COUPDAT",
    status: changes.length ? "prepared-for-manual-review" : "no-changes",
    submitted: false,
    manualSubmissionRequired: changes.length > 0,
    ...(includeValues ? { cik } : {}),
    changes,
    guide: COMPANY_UPDATE_GUIDE,
  };
}

function readSnapshot(path) {
  const fd = openSync(path, "r");
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_INPUT) throw new Error("Use a local JSON file no larger than 32 KiB.");
    const buffer = Buffer.alloc(MAX_INPUT + 1);
    let total = 0;
    while (total < buffer.length) {
      const count = readSync(fd, buffer, total, buffer.length - total, null);
      if (!count) break;
      total += count;
    }
    if (total > MAX_INPUT) throw new Error("Use a local JSON file no larger than 32 KiB.");
    return JSON.parse(buffer.subarray(0, total).toString("utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("The input is not valid JSON.");
    throw error;
  } finally {
    closeSync(fd);
  }
}

function run(args) {
  const includeValues = args[0] === "--show-values";
  const paths = includeValues ? args.slice(1) : args;
  if (paths.length !== 2 || paths.some(path => path.startsWith("--"))) {
    throw new Error("Usage: node scripts/prepare-company-update.cjs [--show-values] current.json desired.json");
  }
  return prepareCompanyUpdate(readSnapshot(paths[0]), readSnapshot(paths[1]), { includeValues });
}

module.exports = { prepareCompanyUpdate };

if (require.main === module) {
  try {
    console.log(JSON.stringify(run(process.argv.slice(2)), null, 2));
  } catch (error) {
    // Do not print raw file paths, credential values, parsed records or stacks.
    console.error(error.code ? "Unable to open or read a local input file." : error.message);
    process.exitCode = 1;
  }
}
