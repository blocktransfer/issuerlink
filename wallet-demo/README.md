# IssuerLink wallet portfolio demo

A deliberately separate, local-only prototype; it does not change the React portal, deploy, or contact a Stellar endpoint. Use Node.js 20+ and a **dedicated test address** whose wallet supports [SEP-53 message signing](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0053.md). No hardware/browser wallet integrations are bundled or verified.

```sh
ISSUERLINK_WALLET_DEMO_MEMBER=YOUR_TEST_G_ADDRESS node wallet-demo/server.js
node --test wallet-demo/server.test.js
```

Open the printed 127.0.0.1 URL. Request a message, sign the exact UTF-8 text in the wallet with its SEP-53 message sign feature (not the transaction-signing action), and copy the Base64 signature back. Never send a key or recovery phrase to the server. A signature proves control of the individual public key; explicit server configuration grants that key read access to the one **synthetic** example issuer. No other wallet is granted issuer access simply by signing. The example ledger purposes are labels, not addresses or balances from a live network.

The challenge includes the exact audience and loopback origin, the public address, a random nonce, and expiry. Each verification consumes its challenge. Short-lived bearer sessions and pending challenges live only in process memory. Restarting invalidates them. No secrets, CIKs, private issuer data, account signers, or transaction logic are used. Opening only on loopback and requiring the fixed Origin are deliberate demo restrictions, not a production authentication design. Before deployment this would need a trusted HTTPS boundary, production membership lifecycle and issuer scoping, shared replay/session storage, abuse controls, security review, and real wallet interoperability testing.
