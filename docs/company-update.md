# Prepare an EDGAR company update locally

[Issue #4](https://github.com/blocktransfer/issuerlink/issues/4). The SEC's [Maintain and Update Company Information](https://www.sec.gov/submit-filings/filer-support-resources/how-do-i-guides/maintain-update-company-information) guide identifies **COUPDAT** and the authenticated **Retrieve/Edit Data → Retrieve Company Information → Edit Company Information** workflow. The [EDGAR API reference](https://api-bravo.edgarfiling.sec.gov/edgar-api.pdf) documents a token-authorized read, `GET /fm/{cik}`. We did not find a documented public mutation method/schema for `COUPDAT` in that reference. Do not use `CORRESP`, guess XML or automate the private web request.

The local preparer compares already authorized, manually prepared JSON snapshots. It doesn't sign in, call EDGAR, fetch current filer information, collect tokens, launch a browser, write files, or claim a filing occurred. Treat the 24-hour baseline check as a local safety limit, not an SEC rule. Recheck the actual fields in the portal before handing in any changes.

```json
{"cik":"0000001234","capturedAt":"2026-12-17T08:30:00Z","fields":{"businessPostalCode":"01002"}}
```

```json
{"cik":"0000001234","fields":{"businessPostalCode":"01003"}}
```

Supply the actual UTC snapshot time when preparing real values. The input names are local labels, not EDGAR API or XML fields. Allowed keys are `companyName`, `businessPhone`, `businessEmail`, and the business/mailing forms of `AddressLine1`, `AddressLine2`, `City`, `Region` and `PostalCode`. Unknown fields or any credential key are rejected; absent proposed keys do not clear existing values. Clearing an existing value requires manual review outside this tool. Keep the snapshots private, outside the clone.

Run `node scripts/prepare-company-update.cjs current.json desired.json` for a field-name-only summary. Use `--show-values` only in a private terminal for the actual checklist: it exposes the CIK and changed values to stdout. A qualified filer compares the freshly retrieved record in EDGAR, confirms authorization and approvals, performs any approved changes through the SEC's supported workflow, and verifies the returned outcome there. This local tool never records or invents an accession or acceptance.

Run `node --test test/prepare-company-update.test.cjs` for synthetic tests without package installation.
