# LandingCheck

**Send USDC across chains — only when it's safe to land.**

LandingCheck is the safety gate and rescue desk for **Circle CCTP V2** USDC transfers from **Base Sepolia (domain 6)** to **Stellar Testnet (domain 27)**. It runs eight pre-sign checks before your wallet signs anything, blocks unsafe transfers before a single byte is broadcast, and finishes transfers that got stuck (pending attestation, missing USDC trustline) from the burn hash — without ever burning twice.

> Testnet only. No real funds. Built for **Stellar Hacks: Full Orbit**.

**Links:** [Live web console](https://landingcheck.vercel.app) · [On-chain evidence](./EVIDENCE.md)

## Who it's for

- **Stellar Hackathon builders and judges** who want to try a Base Sepolia → Stellar Testnet CCTP transfer and see the safety gate and rescue path work.
- **Developers integrating CCTP V2 forwarding on Stellar** who need the forwarder rules (`mintRecipient` and `destinationCaller` must both be the `CctpForwarder`, the final recipient goes in hook data) enforced in code they can read.
- **Anyone who burned USDC and did not get the mint** — paste the burn transaction hash and Rescue reports the real on-chain state and finishes the job if it is finishable.

## Quick start (fresh clone)

Requirements: **Node.js ≥ 22.18** (developed on 24.13) and **pnpm 10** (`corepack enable` or `npm i -g pnpm@10.29.3`).

```bash
pnpm install
pnpm keys        # prints testnet addresses from .env, or generates a fresh .env if missing
pnpm demo        # starts the local demo signer API + web console, prints the URL
```

Open **http://localhost:5173**. `pnpm demo` runs two things:

- `packages/demo-api` on `127.0.0.1:8787` — a localhost-only signer that signs testnet transactions for the demo accounts using the keys from your gitignored `.env`. It is disabled unless `DEMO_SIGNER_ENABLED=true` in `.env` (set by `pnpm keys` when it creates the file).
- `apps/web` (Vite) on port `5173` — proxies `/api` to the demo API.

`pnpm dev` starts only the web app. The web app also has a **Real wallets** mode (injected EVM wallet + Freighter extension) that does not need the demo API.

### Fund the accounts (one-time, manual)

The EVM burner needs Base Sepolia funds before anything can be sent:

1. Copy the burner address from **Connect EVM wallet** (demo mode shows it) or `pnpm cli keys`.
2. Get **Base Sepolia USDC**: <https://faucet.circle.com> → select **Base Sepolia**. ~20 USDC is plenty.
3. Get **a little Base Sepolia ETH** for gas: Alchemy Base Sepolia faucet (<https://www.alchemy.com/faucets/base-sepolia>) or any Base Sepolia faucet. A few cents worth covers approve + burn.

Stellar accounts only need XLM (for reserves/fees), which Friendbot gives away:

```bash
pnpm cli fund-stellar --trustline good   # funds all 3 Stellar accounts with XLM and adds a USDC trustline to the good recipient
pnpm cli balances                        # shows Base Sepolia + Stellar balances
```

The account details and the exact testnet route constants are in `packages/core/src/config.ts`.

## Try the three flows from the web console

Switch the console between **Demo signer** (signs through the local demo API with `.env` keys; no extensions needed) and **Real wallets** (injected EIP-1193 EVM wallet + Freighter on Stellar Testnet).

### 1. Good transfer — completes

1. Demo mode → **Connect EVM wallet** and **Connect Stellar wallet**.
2. Leave the form at its defaults: amount `1`, recipient = good Stellar account (from `health`), `mintRecipient` and `destinationCaller` both **CctpForwarder**.
3. **Run 8 safety checks** → all pass → gate opens.
4. **Approve & burn** → approve (if allowance is insufficient) → burn with hook → Circle attestation (Standard Transfer, typically **15–19 minutes**; the page polls Iris and shows the burn hash live) → `mint_and_forward` on Stellar → destination nonce checked → **Transfer landed on Stellar Testnet** with explorer links.

You can close the tab while waiting and later open **Rescue a transfer**, paste the burn hash, and finish there.

### 2. Bad transfer — blocked with nothing broadcast

Same steps, but edit **Mint recipient** to any other address or **Destination caller** to `0x00…00` (or use an amount larger than your balance, or an unfunded recipient). Press **Run 8 safety checks**: the failed checks list the exact problem and a fix, the send button stays disabled, and the app never calls the signer. Editing any input after a check invalidates it until the checks are re-run.

### 3. Stuck transfer — rescued

A stuck transfer here is a *valid* CCTP burn whose final recipient cannot yet receive USDC:

- `mintRecipient` and `destinationCaller` are the **CctpForwarder** (so Circle considers it valid and it is not permanently lost),
- the final recipient in the hook data is a Stellar account that exists but has **no USDC trustline**, so `mint_and_forward` cannot deliver until the trustline exists.

Create one:

- **Web, demo mode:** Rescue tab → Demo helper → *Create stuck burn (demo)*. It deliberately skips the pre-sign gate and burns the demo amount to the third demo Stellar account (funded with XLM, no USDC trustline). The burn hash is filled in automatically. If the account already has a trustline, the helper refuses (otherwise the burn would not be stuck).
- **CLI:** `pnpm cli burn-stuck --amount 1`.
- Any other burn hash from another run.

Then in **Rescue a transfer**:

1. **Inspect state** (works without a wallet) — reports the real state with findings and explorer links.
2. **Run rescue** — the flow is: inspect → if the recipient is missing the USDC trustline, the recipient account itself signs `changeTrust` (in demo mode via the demo API; with real wallets the connected Freighter account must be the recipient) → keep polling Circle Iris → verify the Iris message matches the on-chain burn message → call `mint_and_forward` (signed by the connected Stellar wallet) → verify the Stellar transaction succeeded and `MessageTransmitter.is_nonce_used(nonce)` is true → compare recipient USDC balance before/after.

Rescue reports exactly one of these states:

| State | Meaning | What LandingCheck does |
| --- | --- | --- |
| `completed` | Destination nonce already consumed on Stellar | Reports it; nothing more to sign |
| `ready_to_mint` | Valid burn + complete attestation, recipient can receive | Mints and verifies |
| `needs_trustline` | Recipient exists but has no USDC trustline | Adds trustline with recipient's signature, then mints |
| `attestation_pending` | Burn confirmed, Circle attestation not ready yet | Keeps waiting (up to 40 min in the web app / `--timeout-min` in the CLI), then mints |
| `recipient_account_missing` | Recipient Stellar account does not exist | Tells you to fund it with XLM; burn stays safe |
| `unrecoverable` | Not a burn from this route, or `mintRecipient` / `destinationCaller` is not the CctpForwarder | Refuses to sign or broadcast anything and says why |

Rescue **never creates a new burn**.

## CLI

Every CLI command reads testnet keys from `.env` and never prints them.

```bash
pnpm cli help
pnpm cli keys                              # show addresses from .env (creates .env if missing)
pnpm cli verify-config                     # verify Circle constants against live Base Sepolia + Stellar Testnet
pnpm cli balances                          # Base Sepolia USDC/ETH/allowance + Stellar XLM/trustline/USDC
pnpm cli fund-stellar --trustline good     # Friendbot XLM for all three accounts + trustline for the good recipient
pnpm cli trustline-good                    # add USDC trustline for STELLAR_RECIPIENT_SECRET_KEY only
pnpm cli check --json                      # the 8 pre-sign checks only; exits non-zero when blocked
pnpm cli send --amount 1                   # checks → approve/burn → attestation → mint_and_forward
pnpm cli send --amount 1 --mint 0x00…00    # blocked by the gate, shows why, exits non-zero
pnpm cli burn-stuck --amount 1             # test helper: valid burn to a recipient with no USDC trustline
pnpm cli status <burnTxHash>               # rescue state without broadcasting anything
pnpm cli rescue <burnTxHash>               # add trustline if missing, wait for attestation, mint, verify
```

`send` and `rescue` accept `--timeout-min <minutes>` (default 45) and `--poll-ms <ms>`; `--timeout-min 0` performs a single attestation check.

## The eight pre-sign checks

All checks are read-only and run against live Base Sepolia / Stellar Testnet data before any signature is requested. Any failure blocks the transfer; the listing explains the problem and the fix.

1. **Mint recipient** — must equal the Stellar `CctpForwarder` contract (strkey or bytes32).
2. **Destination caller** — must equal the `CctpForwarder` contract too.
3. **forwardRecipient hook data** — version 0, zero magic (24 zero bytes), u32 length, UTF-8 recipient, no trailing bytes.
4. **Address format** — EVM `0x` address, Stellar `G…`/`M…`/`C…` strkey with valid checksum, bytes32 fields.
5. **Amount** — positive, ≤ 6 decimals, within Circle's per-burn limit; shown in 6- and 7-decimal units.
6. **Balance** — enough Base Sepolia USDC for the amount and ETH for gas.
7. **Recipient account exists** — the Stellar account (or the `G…` account behind an `M…` address) exists on testnet.
8. **USDC trustline** — the recipient can receive USDC.

Why the forwarder matters: Circle documents that a Stellar CCTP transfer with the wrong `mintRecipient` or `destinationCaller` is permanently stuck. LandingCheck refuses to build that message in the first place, and Rescue rejects such burns as `unrecoverable`.

## Route and protocol details

| | |
| --- | --- |
| Source | Base Sepolia (chain ID 84532, CCTP domain 6), USDC with 6 decimals |
| Destination | Stellar Testnet (CCTP domain 27), USDC Stellar Asset Contract with 7 decimals |
| Transfer type | **Standard Transfer** only (`minFinalityThreshold = 2000`, `maxFee = 500` subunits) |
| Burn call | `TokenMessengerV2.depositForBurnWithHook` |
| Mint call | `CctpForwarder.mint_and_forward` with the hook data |
| Attestation | Circle Iris sandbox API (`https://iris-api-sandbox.circle.com`); typically 15–19 minutes after burn confirmation |
| Completion proof | Stellar transaction `SUCCESS` **and** `MessageTransmitter.is_nonce_used(nonce) === true` |
| Amounts | Integer subunits only; CCTP message amounts are 6-decimal USDC subunits; no floating point anywhere |

The exact contract addresses, domains, asset issuers and RPC URLs live in `packages/core/src/config.ts`; `pnpm cli verify-config` checks them against the live chains.

## Architecture

```
landingcheck/
├─ packages/core/        TypeScript library (all protocol logic + 54 unit tests)
│  ├─ config.ts          testnet constants (domains, contracts, RPCs, explorers)
│  ├─ amount.ts          exact integer/subunit parsing and formatting
│  ├─ hook.ts            CctpForwarder hook-data encode/decode/validate
│  ├─ message.ts         CCTP v2 message parse/validate
│  ├─ abi.ts             minimal viem ABIs (ERC-20, TokenMessengerV2, MessageTransmitterV2)
│  ├─ evm.ts             Base Sepolia reads + approveAndBurn (approve only if allowance insufficient)
│  ├─ stellar.ts         Soroban RPC + Horizon helpers: account/trustline reads, addUsdcTrustline, mintAndForward, is_nonce_used
│  ├─ iris.ts            Circle attestation polling (handles pending/error responses honestly)
│  ├─ check.ts           the 8 pre-sign checks
│  ├─ transfer.ts        sendTransfer orchestration + progress events
│  └─ rescue.ts          inspectRescue + rescueTransfer state machine
├─ packages/cli/         `landingcheck` CLI (tsx in dev)
├─ packages/demo-api/    localhost-only testnet demo signer API used by the web app's demo mode
├─ apps/web/             Vite + React landing page and live console (9 tests)
├─ scripts/demo.mjs      `pnpm demo` — starts demo-api + web together
├─ EVIDENCE.md           on-chain evidence: hashes, explorer links, confirmations
└─ .env.example          required testnet keys and optional overrides
```

No database, no login, no server-side persistence. All state lives in the browser page (or in the CLI process) and on the two chains.

## Safety model

- **Nothing is signed before checks pass.** Both the web console and the CLI run the same `check` gate; the send button is disabled and `sendTransfer` also re-runs checks itself, throwing `TransferBlockedError` before any signer call.
- **Editing inputs invalidates a passing check** in the web app; checks must be re-run.
- **Standard Transfer only**, hard-coded `minFinalityThreshold` and `maxFee`; there is no UI or CLI path that constructs a Fast Transfer or a message with a non-forwarder `mintRecipient`/`destinationCaller` (the only exception is the deliberate low-level demo helper that creates a *stuck* burn for Rescue — it still pins both fields to the forwarder and only varies the hook recipient).
- **Rescue never burns.** It only acts on the burn hash you give it and rejects burns that are not valid forwarder burns as `unrecoverable`.
- **Attestation is verified, not assumed.** Before minting, the Circle message is compared with the on-chain message from the burn receipt, and completion requires the destination nonce to be consumed on Stellar.
- **Secrets**: testnet private keys live only in `.env`, which is gitignored. The demo API binds `127.0.0.1`, refuses non-testnet passphrases, only lets the EVM key send to Base Sepolia USDC or TokenMessengerV2, only signs Stellar transactions whose source is one of the three demo accounts, and never returns or logs key material.
- **No fake success.** Errors from RPC, wallets, Circle, or the demo API are surfaced verbatim in the UI/CLI; a step is only shown green after it has been confirmed on-chain.

## Tests and builds

```bash
pnpm build       # builds core, cli, demo-api, web
pnpm test        # core: 54 tests, web: 9 tests
pnpm typecheck
```

`packages/core` tests cover amounts/subunits, hook-data encode/decode/mismatch cases, message parsing/validation, the 8 checks (passing and every failure mode), transfer orchestration (blocked, success, pending attestation, error paths) with mocked clients, Iris polling behaviour, and rescue (completed, needs trustline, pending, unrecoverable, recipient missing, full rescue flow).

## What is real, what is not (honest status)

See [`EVIDENCE.md`](./EVIDENCE.md) for what has actually been executed on-chain, with hashes and explorer links, and what is still pending.

- **Real and live:** Base Sepolia + Stellar Testnet reads, the 8 checks, the CCTP burn, Circle Iris polling, `mint_and_forward`, trustline creation, nonce verification, the demo signer API, the CLI, and the web console.
- **Demo signer:** the web app's default **Demo signer** mode signs through the local `packages/demo-api` using testnet keys from your `.env`. This is a convenience for trying the app without browser extensions; it is not a production custody model and must never hold real keys.
- **Real wallets:** the **Real wallets** mode (injected EIP-1193 wallet + Freighter) is implemented and its error paths (no wallet installed, wrong network guidance) are verified in the browser, but the full send/rescue flow with actual MetaMask/Freighter signatures has not been exercised in this environment. Use the CLI (which uses the same core functions with local testnet keys) for a fully verified end-to-end run on-chain.
- **Manual steps:** faucet funding of the Base Sepolia burner is manual (Circle faucet + Base Sepolia ETH faucet).
- **Hosting:** the web console is deployed as a static build at <https://landingcheck.vercel.app>. The demo signer API (`packages/demo-api`) is localhost-only and is **not** deployed, so signed demo transfers on the public site will fail by design; run `pnpm demo` locally for the working demo, or use the CLI for a verified end-to-end run.
- **Scope:** Base Sepolia → Stellar Testnet, Standard Transfer only, three demo Stellar accounts. No Fast Transfer, no mainnet, no transaction history beyond what the page/burn hash shows, and no automatic wallet balance display outside the checks.

## License / attribution

Released under the [MIT License](./LICENSE).

Built for Stellar Hacks: Full Orbit. Circle CCTP, USDC, Base, Stellar, Soroban and Freighter are trademarks of their respective owners. Contract constants follow Circle's CCTP V2 documentation and the `circlefin/stellar-cctp` reference.
