# Harbor

A mini app for Nimiq Pay: buy and sell crypto by bank transfer without KYC up to **CHF 999 per rolling 30-day period**, swap Polygon tokens and send payments from your wallet.

- **Bank:** Buy, Sell and Swap through Mt Pelerin. Opens on Sell (Lightning to EUR). Buy excludes Lightning; Sell and Swap include it. Native Bitcoin replaces WBTC in the widget.
- **DeFi Swap:** Swap between EURe, USDC and USDT0 on Polygon through 1inch Fusion, with a fixed 15-minute order deadline. Starts at 10 USDT0; configured quotes can be previewed without connecting a wallet. Review and execution require an authorized Polygon account. USDT0 uses exact-amount approval paid in POL, not unlimited permission; unused approval remains until spent or revoked.
- **Lightning:** In the wallet menu, open **Pay with wallet → Pay Lightning invoice**. Pay a fixed-amount mainnet BOLT11 invoice with NIM or USDT in Nimiq Pay. Harbor can capture a matching Bank Sell/Swap invoice or accept a pasted one.
- **Pay:** Send USDT0, USDC or POL on Polygon; ETH, XAUt, PAXG, EURC, USDT or USDC on Ethereum. Review the chain, amount and fees before confirming. The public source uses text identifiers in place of production token artwork.

## Run locally

Install **Node.js 24–26** and npm, then run these commands from the repository root:

```sh
npm ci --ignore-scripts
cp .env.example .env
npm run dev
```

Open **http://localhost:14173**. The launcher starts the frontend and backend together; `/api` is proxied to the backend on port 18787. Stop both with Ctrl+C. Use `localhost` consistently and keep development dependencies installed.

No API keys are needed to start the app. Unconfigured integrations show an unavailable state, not demo quotes. Wallet features require a compatible injected wallet or Nimiq Pay.

To serve the compiled frontend and API from one process instead:

```sh
npm run build
APP_ORIGIN=http://localhost:18787 npm start
```

Open http://localhost:18787. The environment assignment above uses POSIX-shell syntax. Keep local HTTP in development mode; production requires HTTPS. Never disable origin or execution guards to make a demo work.

## Configuration

Copy `.env.example` and insert your own values only when needed. Never commit `.env`, database files or diagnostic journals.

| Variable | Purpose |
| --- | --- |
| `VITE_MTPELERIN_KEY` | Your widget activation key. Browser-visible; restart or rebuild after changing it. Never use a server-secret key here. Bank links include referral `rfr=yZkss3Rs`, independently of this key. |
| `ONEINCH_API_KEY` | Server-only credential for Fusion quotes. |
| `FUSION_EXECUTION_ENABLED` | Defaults to `false`. Execution additionally requires HTTPS `APP_ORIGIN`, an HTTPS `POLYGON_RPC_URL`, a 1inch key and persistent encryption. |
| `TOKEN_ENCRYPTION_KEY` | Persistent encryption key: base64 of 32 random bytes. Keep private and stable across restarts. |
| `POLYGON_RPC_URL` | Server-side Polygon RPC endpoint; keep credential-bearing URLs private. |
| `APP_ORIGIN` | Exact browser origin; defaults to `http://localhost:14173`. |
| `HOST` / `PORT` | API bind address and port; defaults are `127.0.0.1` / `18787`. |
| `HARBOR_DB_PATH` | Writable local SQLite path, supplied in the example. |
| `NODE_ENV` | `development` for loopback HTTP; HTTPS is required in production. |

Generate an encryption key privately when required:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Provider access may require activation and additional account configuration, not just an API key. Keep execution disabled while evaluating. That flag does **not** disable Pay transfers or wallet requests during manual use.

## Lightning payment safety

A wallet transaction hash and swap ID mean submitted, not settled. **Verified paid** requires an exact invoice/amount/hash match, redeemed contracts and a matching preimage from Fastspot; it describes only the Lightning leg, not Mt Pelerin credit or downstream payout. Unknown, pending and duplicate payments remain blocked against repayment. Only a freshly proven native pre-payment refusal allows a new explicit retry; old cancellation records stay blocked. Do not clear storage to unlock an uncertain invoice. Use the saved recovery export and wallet swap-ID status check instead.

`test:lightning:browser` builds the actual source with an inert widget key and runs 23 settlement/capture/menu plus 24 cancellation/replay cases against the real local server/CSP. All invoices and responses are synthetic; external traffic is intercepted and no real payment is requested. Details, dependencies, deployment policy and limitations: [Lightning integration](docs/lightning.md).

## Privacy

The Bank widget loads directly from Mt Pelerin. Harbor does not proxy its requests or collect the phone numbers, SMS codes, IBANs, identity documents or KYC data entered within it. Mt Pelerin handles those under its privacy policy. Harbor does receive the widget's documented `orderCreated` messages, which contain order details. The Lightning integration validates the exact iframe source and origin, then processes the order ID, input amount/network, expiration and invoice; it does not forward the order payload to Harbor's backend.

Lightning recovery stores the invoice, payment hash, attempt/cancellation provenance, optional wallet transaction hash and swap ID, timestamps and status in this origin's browser localStorage (`harbor.lightning.v2`). Invoice capture alone is not persisted. Recovery checks send the swap ID to `https://api.go.fastspot.io` (without credentials or referrer); that service also sees connection metadata. Paying sends the invoice to Nimiq Pay only after an explicit click and wallet approval. Recovery exports contain payment details: keep them private. Clearing storage, changing origins or using another device loses local duplicate-payment protection; it never proves non-payment or authorizes repayment.

For Polygon USDT0 and native USDC, Pay defaults to a Nimiq relay quote. The recipient gets the entered amount; the sender pays the displayed fee on top in the same token. Check recipient compatibility with contract payments first. Review with POL instead uses a separate direct transfer confirmation. Ethereum still requires ETH. Allow https://nim-gasless-relayer.up.railway.app in connect-src at the HTTPS ingress. Run CHECK_GASLESS_QUOTES=1 npm run test:e2e for read-only external checks with synthetic balances and refused signatures.

The relay receives signed transfer details. Harbor stores the unsigned request, authorization digest and request ID locally for recovery, never the signatures. Reopen Pay and review either Polygon stablecoin with the same account to check an unresolved transfer. Do not clear storage, change devices or retry elsewhere while pending: the guard is browser-local. A relay timeout is not proof of failure.

Pay and Swap separately process wallet addresses and operational data. Copied recipient/amount details may be shared with RPC services; blockchain activity is public and not necessarily anonymous. Hosting infrastructure may receive ordinary access metadata such as IP addresses. See the in-app Privacy page.

## Checks and limitations

```sh
npm run check
npm run build
npm test
npx playwright install chromium
npm run test:e2e
npm run test:ui
npm run test:lightning:browser
```

The offline tests exercise API/SDK control flow, deadline, approval, recovery and replay protections using synthetic provider/chain evidence and mocked signature recovery. Browser checks use simulated wallet/RPC responses and block external requests; they do not sign or send transactions. `test:ui` checks anonymous previews, stale replies, refresh/error/slippage layout and wallet gates at 360/780/1000/1280px, plus exact approval and saved recovery at mobile/desktop widths. It writes ignored evidence under `artifacts/ui` and builds a separate widget fixture with an inert test key to verify the rendered referral. Linux may need additional Chromium system libraries; `PLAYWRIGHT_CHROMIUM_EXECUTABLE` can select an existing browser.

These checks do **not** prove live widget activation, every wallet/WebView's compatibility, real gas costs, liquidity, resolver acceptance or on-chain settlement. No funded wallet is needed for tests. Install/download steps require internet access.

An optional recovery path verifies operator-signed attestations. Its public verification key is included, but the signing service and private key are not. Other operators must configure their own trust/signing process; missing evidence leaves recovery unavailable, never implicitly approved.

This source release excludes production credentials, private history, runtime data and artwork/fonts without cleared redistribution rights. Text identifiers and system fonts replace excluded branding. Experimental WBTC Swap support is not included; WBTC is not available in Pay. Dependency security patches and portable launch configuration intentionally differ from the original production packaging.

## License

Harbor code is [MIT licensed](LICENSE). Dependencies retain their own terms; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `THIRD_PARTY_LICENSES.txt`. Verify their generated inventory after lockfile changes with `python3 scripts/generate-license-notices.py --check` (requires Python 3 and public npm access). No trademark rights are granted.

