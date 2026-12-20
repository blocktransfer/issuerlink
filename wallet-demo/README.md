# IssuerLink wallet portfolio demo

A deliberately separate, local-only prototype; it does not change the React portal, deploy, or contact a Stellar endpoint. Use Node.js 20+ and a **dedicated test address** whose wallet supports [SEP-53 message signing](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md). No hardware/browser wallet integrations are bundled or verified.

```sh
ISSUERLINK_WALLET_DEMO_MEMBER=YOUR_TEST_G_ADDRESS node wallet-demo/server.js
node --test wallet-demo/server.test.js
```

Open the printed 127.0.0.1 URL. Request a message, sign the exact UTF-8 text in the wallet with its SEP-53 message sign feature (not the transaction-signing action), and copy the Base64 signature back. Never send a key or recovery phrase to the server. A signature proves control of the individual public key; explicit server configuration grants that key owner access to the one **synthetic** example issuer. No other wallet is granted issuer access simply by signing. The owner can track a test public address and update its nickname and purpose. This edits portal metadata only: tracked addresses never become members or signers. Existing synthetic rows have no chain address. An optional `ISSUERLINK_WALLET_DEMO_READER` can view but not write the first issuer's portfolio; an optional `ISSUERLINK_WALLET_DEMO_OTHER_MEMBER` owns a separate empty synthetic portfolio. Supply distinct test public addresses. The server derives the tenant from the session's current membership, not from the request, and rejects requests for another issuer's records. Portfolio edits are **in-memory only**, disappear on restart, and do not fetch or modify on-chain state.

The challenge includes the exact audience and loopback origin, the public address, a random nonce, and expiry. Each verification consumes its challenge. Short-lived bearer sessions and pending challenges live only in process memory. Restarting invalidates them. No secrets, CIKs, private issuer data, account signers, or transaction logic are used. Opening only on loopback and requiring the fixed Origin are deliberate demo restrictions, not a production authentication design. Before deployment this would need a trusted HTTPS boundary, production membership lifecycle and issuer scoping, shared replay/session storage, abuse controls, security review, and real wallet interoperability testing.

## Ledger and authorization boundary

Proof of wallet-key control and issuer membership are separate from the injected, issuer-scoped portfolio metadata store. A future public ledger viewer can use a general Stellar indexer keyed by public network and address, without relying on a BlockTransfer-only ledger API. Never infer membership or portal privileges from indexer records or on-chain account signers. Real membership, nonpublic wallet annotations, and personal-data joins belong behind the private authorization boundary and must not appear in public indexer outputs. The demo does not call or implement an indexer.

## Figma-inspired workspace

Open `/portal` on the printed loopback URL for the styled authentication and dashboard. The original `/` demo remains available. The workspace uses the same server-verified challenge and membership, shows the issuer and role returned by the server, and displays a clearly labeled fictional holder panel. It does not use a ledger adapter. Each configured test address is authorized for one synthetic issuer today, so no chooser is needed; production multi-issuer authorization and selection are not implemented. QR wallet pairing also remains unimplemented; use the manual SEP-53 message flow. The production React app and deployment routes are unchanged.

### Choosing an issuer and previewing its investor roster

Set `ISSUERLINK_WALLET_DEMO_MULTI_MEMBER=1` to give the configured demo editor
a second, read-only synthetic issuer. The signed-in portal at `/portal` shows
a chooser only for members with multiple issuers and offers a switch after
selection. The server validates the issuer on each scoped request, restricts it
to the session's original grants, and rechecks current membership and permission.
The Investors card contains fictional rows scoped to that issuer. It is
read-only and does not use real accounts, investor information or a remote
service. Authentication remains manual SEP-53; no QR pairing is simulated.

### Proposed issuance (synthetic only)

The styled portal can record one to six demo consideration items and a proposed whole-share quantity. It keeps fiat and non-fiat values as exact decimal strings, with no currency conversion or claim about a real payment. Owner permissions allow saving an issuer-scoped draft and submitting it for review. Marking it reviewed requires a separate explicit confirmation from a session with review permission. All records and the timestamped timeline are in memory. Review is not settlement, authorization to issue securities, a ledger change, or a real approval workflow. This first slice does not identify security issuers, look up CIKs, record personal information, or issue shares.

### Dividends, insider trading, and restricted shares

These three workspace views are local, read-only previews based on the existing portal's component styles, not verified Figma replicas. After signing in, select an issuer and use its navigation links to open each view. The fictional example issuer has illustrative records; the second demo issuer has none. Refresh retrieves only the selected issuer's records. Switching issuers or signing out clears the current preview. Nothing is reported, paid, traded, approved, or released, and there is no production or external-system connection.
