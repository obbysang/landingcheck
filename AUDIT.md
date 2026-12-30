# LandingCheck — Skeptical Hackathon Audit (Phase 1)

**Event:** Stellar Hacks: Full Orbit
**Audit timestamp:** 2026-12-29 21:52 UTC (Phase 1 ran read-only; no application code changed)
**Submission deadline (verified):** 2027-01-01 17:00 UTC — the DoraHacks timeline shows the original 2026-12-29 20:00 UTC deadline extended to this time. Countdown on the page is the official clock.
**Time remaining at audit:** ≈ **67 h 08 min**
**Verdict up front:** **Not currently eligible as submitted.** The product builds, runs, and demonstrates real pre-sign blocking against live testnets, but (1) there is no public repository or licence, and (2) the two headline on-chain flows have never executed. Score: **41 / 100**. Eligibility and on-chain proof can still be fixed before the deadline.

> This audit deliberately treats every README, commit-message, and EVIDENCE.md claim as unproven until independently reproduced. Labels used below: **VERIFIED** (reproduced by me with command/output), **PARTIAL** (partly reproduced / caveats), **MOCKED** (only simulated or local-signer-generated), **BROKEN** (claimed but fails), **UNTESTED** (not exercisable from the submitted evidence).

---

## 0. Sources and access

| Source | Access | Notes |
|---|---|---|
| DoraHacks hackathon detail / timeline | Opened | Deadline, prizes, participant counts, timeline fetched. |
| Rules page | Opened | Eligibility text used below. |
| Ideas page | Opened | Track framing. |
| Resources tab | Opened | Links to Stellar/Circle docs. |
| Public BUIDLs / `/build` submissions page | **Not visible** | Page states builds are set private by the organizer ("Private Builds list"). I could not compare against other teams' actual submissions. |
| Web search tool | Unavailable | Returned HTTP 402. Discovery was done via GitHub API and direct page fetches instead. |
| Public LandingCheck repo | **Not found** | `git remote -v` is empty; GitHub repo search for LandingCheck-adjacent terms returned no matching project. |

**Clone method caveat:** Because no public remote exists, the "clean clone" test was a local `git clone` of the working tree into an empty temp directory (no `.env`, no `node_modules`, no `dist`). This is **not** a true public-clone test and is disclosed as such.

---

## 1. Phase 1A — Submission eligibility

| # | Requirement | Result | Evidence |
|---|---|---|---|
| A1 | Public GitHub/GitLab/Bitbucket repo, full source | **FAIL** | No git remote configured (`git remote -v` empty). No public repo discovered via GitHub API search. Code exists only locally / in this working directory. |
| A2 | Clear README: what/who/how; unfinished/mocked work stated | **PARTIAL** | README is well structured and has an honest-status section (`README.md:194-203`), but it contains two materially false/overstated claims (below) and links no public repo. |
| A3 | Open-source licence | **FAIL** | No `LICENSE` or `COPYING` file tracked; `README.md:205-207` is titled "License / attribution" but grants no licence. |
| A4 | Something running on Stellar testnet/mainnet with contract IDs or tx hashes | **FAIL** | Only Friendbot-funded Stellar accounts exist (three `G…` addresses). Base Sepolia burner `0x541F…54C3`: **0 ETH, 0 USDC, nonce 0** ⇒ it has never sent a transaction. No burn, mint, trustline, or rescue transaction hash exists anywhere in README/EVIDENCE. `EVIDENCE.md:72,85,98` marks both core flows **PENDING**. Contracts referenced are Circle's already-deployed external contracts, not project-deployed ones. |
| A5 | How-to-run: setup, env vars (no secrets), one demo command or live link | **PASS** (with caveat) | `pnpm install`, `pnpm keys`, `pnpm demo`, `pnpm cli …` all reproduced from a clean local clone. Caveat: relaunching `pnpm demo` on Windows hits orphan-process `EADDRINUSE` (see §2). No live hosted link; README:202 admits local-only. |
| A6 | No secrets | **PASS** | Scanned full `git log --all -p` for key material: none. Only `.env.example` with blank values is tracked; `.env` is gitignored and was generated fresh in the temp clone. |
| A7 | Only hackathon-period work scored | **PASS** (provenance caveat) | 4 commits, all dated 2026-12-26 00:54–01:10 +03:00, single-purpose repo, no pre-existing code or third-party vendored code found. Cannot be independently tied to a public repo because none exists. |
| A8 | No manipulation / no false claims | **AT RISK** | No evidence of intentional manipulation, but README contradicts EVIDENCE: `README.md:192` claims tests cover transfer orchestration and rescue flows — none exist. `README.md:198` lists "the CCTP burn, … `mint_and_forward`, trustline creation" as "Real and live" while `EVIDENCE.md:72,85,98` says both flows are **PENDING**. A judge reading both will treat this as dishonesty even if unintentional. Must be corrected before submission. |

**Eligibility outcome:** **FAIL** on A1, A3, A4 (A8 at risk). A1 and A4 are explicit rules requirements; A3 is an audit requirement. Under strict judging this submission is disqualified before merit is considered. All are fixable within the remaining ~67 hours except the lost time cost.

---

## 2. Phase 1B — Clean-clone build, tests, demo, live links

Environment: clean local clone in `%TEMP%`, fresh install, fresh generated `.env` (keys never printed or copied into this report), Windows host.

### 2.1 Build and test

| Check | Label | Evidence |
|---|---|---|
| `pnpm install --frozen-lockfile` | **VERIFIED** | Exit 0 (~21 s, pnpm store cached). Lockfile `pnpm-lock.yaml` present. |
| `pnpm build` | **VERIFIED** | Exit 0: core, web, cli, demo-api built; Vite production bundle created. Warnings: `node:worker_threads` externalized in an ox module; main JS 1,259.62 kB / 324.84 kB gzip. |
| `pnpm typecheck` | **VERIFIED** | Exit 0. `tsconfig.base.json:7-8` has `strict` and `noUncheckedIndexedAccess`. |
| `pnpm test` | **VERIFIED with a false README claim** | Exit 0: core 6 files / 54 tests; web 1 file / 9 tests; **cli and demo-api: "No test files found" yet pass because scripts use `vitest run --passWithNoTests`**. `packages/core/test/` contains only `amount`, `check`, `evm`, `hook`, `iris`, `message`; grep for `sendTransfer`, `rescueTransfer`, `inspectRescue`, `approveAndBurn`, `mintAndForward`, `addUsdcTrustline` in tests finds **zero matches**. `README.md:192` is factually false. |
| `pnpm keys` | **VERIFIED** | Exit 0; generated gitignored `.env`, printed 4 fresh Base/Stellar addresses, no secrets printed. |
| `pnpm cli verify-config` | **VERIFIED** | Exit 0; live Base Sepolia chain ID 84532, Circle contract bytecode present, USDC SAC derivation, Stellar testnet passphrase/domain 27, forwarder versions 1/1, decimals 7 all `[OK]`. |
| `pnpm cli balances` | **VERIFIED** | Exit 0; burner USDC 0 / ETH 0 / allowance 0; three Stellar accounts `exists=false` on a fresh wallet set. |

### 2.2 Feature-by-feature verification

| Claimed feature | Label | What I ran / saw |
|---|---|---|
| 8 pre-sign checks (happy path against live chain) | **VERIFIED for blocking outcome** | `pnpm cli check` → exit 2, **5 PASS / 3 BLOCK** (USDC 0, ETH 0, recipient missing, no trustline); nothing signed or broadcast. A fully green run was impossible with an unfunded wallet. |
| Gate blocks malformed input | **VERIFIED** | `pnpm cli check --amount 1e3 --mint 0x00 --caller 0x00` → exit 2, 7 blocks (bad mint recipient, destination caller, amount, address format, balance, missing account, trustline). |
| Gate blocks signing path (`send`) | **VERIFIED** | `pnpm cli send --amount 1 --mint 0x000…0000 --timeout-min 0` → exit 2, blocked before any signing; errors explain each fix. |
| Bad-hash / not-found error paths | **VERIFIED** | `pnpm cli status 0x1111…1111` → exit 1, "was not found on Base Sepolia"; `status not-a-hash` → "Invalid burn transaction hash". In the web console, Rescue inspect with `0x1111…1111` surfaces the same real not-found error with a Blockscout link and a FAILED timeline. |
| `burn-stuck` helper | **UNTESTED live** | `pnpm cli burn-stuck --amount 1` → exit 1 with real guidance: recipient does not exist on Stellar Testnet, fund with Friendbot first. It has never produced a burn. |
| `pnpm demo` one-command startup | **PARTIAL / BROKEN on relaunch (Windows)** | First run worked after clearing stale listeners: demo-api on `127.0.0.1:8787`, Vite on `localhost:5173`, `/api/health` 200 JSON with `demoSignerEnabled:true`, `GET /` 200. Second run failed with `EADDRINUSE 127.0.0.1:8787` and a Vite "another dev server" error because previous child processes were orphaned. Manual kill of node processes was required. Root cause: `scripts/demo.mjs:42-55` kills only the `pnpm` wrapper (`child.kill("SIGTERM")`) with `shell: true` on Windows, not the grandchild Vite/tsx processes. |
| Web UI loads, console clean | **VERIFIED** | Landing page title "LandingCheck — USDC that lands safely on Stellar"; no app console errors; only expected Horizon 404s for nonexistent accounts. |
| Web Demo mode (both wallets) | **VERIFIED (connection only)** | Both demo wallets connected and showed fresh-clone demo addresses. |
| Web gate UI with bad mint recipient | **VERIFIED** | Edited mint recipient to zero → 4 blocked; gate text "Blocked by the safety gate — fix the failed checks. Nothing can be signed or broadcast."; send button disabled; real live block messages shown. Changing the field again reset state to "Inputs changed since the last check — run the checks again." and kept send disabled. |
| Web Real-wallet mode without extensions | **PARTIAL** | Clicking `connect-evm` shows the real error: "No injected EVM wallet found in this browser. Install MetaMask (or another EIP-1193 wallet), or switch to the local demo signer." Freighter-specific error was not conclusively captured (no extension present). |
| Good transfer end-to-end (approve → burn → Iris attestation → `mint_and_forward` → nonce check) | **UNTESTED / PENDING** | Never executed on-chain. Burner has 0 ETH/USDC, nonce 0. `EVIDENCE.md:72` PENDING; no tx hash exists. Declared honestly in EVIDENCE but contradicted by `README.md:198`. |
| Stuck burn + rescue end-to-end (burn → missing trustline → changeTrust → attestation → mint → nonce verify) | **UNTESTED / PENDING** | Never executed on-chain. `EVIDENCE.md:85` PENDING; no burn hash exists. |
| Rescue inspect on a real completed/pending burn | **UNTESTED** | No real burn exists to inspect. Logic was only read statically. |
| Real MetaMask/Freighter send + rescue | **UNTESTED** | README:200 admits not exercised; confirmed only the no-wallet error path. |
| Hosted demo / live link | **BROKEN (not provided)** | `README.md:202`: "not deployed to a public URL yet." No live link to test. |
| Test coverage of orchestration/rescue | **BROKEN** | Claimed at `README.md:192`; absent from `packages/core/test/`. |

### 2.3 Live chain facts (verified independently)

- Stellar Horizon testnet: the three accounts published in `EVIDENCE.md` exist, each with 10,000 XLM from Friendbot, **no USDC trustline**, `last_modified` ≈ 2026-12-25T21:46Z.
- Base Sepolia `0x541F9C129f5F266141099B432217BC2D185454C3`: ETH 0, USDC 0, nonce 0 → no approve/burn has ever been sent from the published burner.
- Conclusion: the only on-chain history is faucet funding and config reads. No landing has ever happened; no rescue has ever happened. The "runs on Stellar testnet" criterion needs a project transaction, not just an account lookup against Circle's existing contracts.

---

## 3. Phase 1C — Prior art, novelty, Stellar features actually used

### 3.1 Existing projects / references

| Project | Link | What it already does | Relevance |
|---|---|---|---|
| Circle CCTP Stellar docs | https://developers.circle.com/cctp/references/stellar.md | Tells developers to deposit to `CctpForwarder`, documents `mint_and_forward`, hook-data format, TS helpers `buildCctpForwarderHookData` / `prepareEvmDepositForBurnWithHookToStellar`, 6→7 decimal rule. | LandingCheck's check #1–#4 and mint call are essentially a direct implementation of this official guidance. |
| `circlefin/stellar-cctp` (Apache-2.0) | https://github.com/circlefin/stellar-cctp | Official CctpForwarder, MessageTransmitterV2, TokenMessengerMinterV2 contracts. | LandingCheck deploys no contract; it calls these. No new on-chain primitive. |
| Circle App Kit / Bridge Kit | https://docs.arc.io/app-kit.md | Drop-in frontend bridge abstraction (burn → attest → mint) across chains. | Direct substitute for the "easy transfer" half of LandingCheck. |
| Hyperion | https://github.com/StellarHyperion/stellarhyperion-frontend , live https://stellarhyperion.vercel.app/ | Testnet bridge with Base Sepolia and Arc CCTP routes, verified destination payouts, recovery checkpoints, live quotes, published signed-tx evidence, 144+ stars, MIT. | Same corridor, more routes, live and on-chain proven, with recovery. Strongest direct comparison. |
| Xebra | https://github.com/xebra-org/xebra , https://xebra.exchange | 713 routes, CCTP mainnet plus new Full Orbit testnet features/contracts, proof transactions, `/claim` recovery, relayer. | Another direct competitor with live proof and recovery concept. |
| ASCTP/parabola | https://github.com/ASCTP/parabola | Settlement infrastructure for native USDC across chains, CCTP V2 Arc↔Stellar corridor. | Broader settlement pitch. |
| ZetHub `cctp-bridge-app` | https://github.com/ZetHub/cctp-bridge-app | CCTP V2 Stellar↔EVM USDC bridge (`@zethub/bridge`). | Same problem space. |
| `YisusCode1/stellar-yield-bridge` | https://github.com/YisusCode1/stellar-yield-bridge | Stellar↔Arbitrum Sepolia CCTP bridge. | Same problem space, different source chain. |
| `Kingvic300/KLYRO` | https://github.com/Kingvic300/KLYRO | Passkey smart wallet on Soroban moving native USDC to EVM via CCTP. | Adjacent wallet UX. |
| `Flotapponnier/cctp-solana-claimer` | https://github.com/Flotapponnier/cctp-solana-claimer | Manual claim tool for stuck CCTP transfers (Arbitrum→Solana). | Shows "rescue stuck CCTP transfer" is an existing concept, not unique to LandingCheck. |
| `chandoling/unclaimed-bridge-finder` | https://github.com/chandoling/unclaimed-bridge-finder | Finds unclaimed CCTP/CCIP transfers. | Recovery/claim niche already served. |

### 3.2 What is genuinely new here

- The **framing** of CCTP-to-Stellar as a **pre-sign safety gate** with eight explicit, human-readable checks, plus a **"rescue desk"** that starts from a burn hash and completes the transfer without ever re-burning.
- The rescue state machine in `packages/core/src/rescue.ts` is the most substantive original code: inspect burn → detect missing recipient/trustline → add trustline → wait for Iris attestation → compare Iris message with the on-chain burn message → call `mint_and_forward` → require `MessageTransmitter.is_nonce_used(nonce)` → check balance delta.
- That is a real integration/UX contribution. It is **not** a new contract, protocol feature, or bridge. It is a single-corridor (Base Sepolia → Stellar Testnet), Standard-Transfer-only client around Circle's official contracts, and it is currently unproven end-to-end.
- Relative to Hyperion and Xebra (live, multi-route, proof transactions, recovery/claim) and to Circle's own docs + Bridge Kit, differentiation today is **thin**. The safety-gate idea is defensible only if shown working on-chain and ideally against failure cases beyond what a normal bridge surfaces.

### 3.3 Stellar capabilities actually used

- Soroban smart-contract invocation via Stellar RPC (`simulateTransaction`, `sendTransaction`, polling) of Circle's `CctpForwarder.mint_and_forward`.
- Stellar Asset Contract (SAC) USDC balance reads and `changeTrust` trustline creation on Stellar Testnet.
- `MessageTransmitterV2.is_nonce_used` replay protection check and `mint_and_forward` nonce consumption verification.
- Stellar account resolution for `G…` / `M…` / `C…` forward recipients (including contract recipients).
- No Fast Transfer, no passkey/smart-wallet integration, no custom Soroban contract, no mainnet, no relayer/fee-bump sponsorship, no SEP-anything beyond standard primitives. Claims should not imply broader "2026 Stellar feature" usage than this.

---

## 4. Phase 1D — User, problem, alternatives, switch reason

**Who (stated):** Stellar hackathon builders and judges who want to try a Base Sepolia → Stellar Testnet CCTP transfer and see the gate + rescue path work (`README.md:11`).
**Who (implied broader user):** a developer or operations person moving USDC from an EVM chain to Stellar with CCTP V2 who wants preflight validation and a recovery path when a transfer jams.

**Problem:** CCTP V2 transfers to Stellar can get stuck or become unrecoverable through ordinary developer mistakes — wrong mint recipient or destination caller (not `CctpForwarder`), malformed hook data / wrong forward recipient, insufficient USDC or gas, missing Stellar account, missing USDC trustline, or attestation still pending. Circle's own docs warn about permanently stuck funds. A pre-sign checklist plus a rescue flow addresses a genuine failure mode.

**Current alternatives:** Circle's CCTP Stellar docs and helper functions; Circle App Kit / Bridge Kit; Hyperion, Xebra and other CCTP bridges (live routes, some with claim/recovery); manually diagnosing with Stellar CLI/SDK scripts; manual claim tools such as `cctp-solana-claimer`; or simply waiting/asking support.

**Switch reason:** "one command / one page tells me before I sign whether this will land, and if it already failed, completes it safely from the burn hash." That is a coherent value proposition.

**Evidence vs assumption:**

| Statement | Type | Basis |
|---|---|---|
| Stuck/misconfigured CCTP transfers are a real failure mode | Evidence (external) | Circle docs explicitly warn about permanent loss on wrong forwarder/caller; multiple recovery/claim tools exist. |
| Hackathon builders/judges are the immediate audience | Evidence | `README.md:11` says so; no other user evidence. |
| Broader developers would adopt this over Circle docs/Bridge Kit | **Assumption** | No interviews, waitlist, usage analytics, or external users. |
| Users prefer a separate local tool rather than built-in checks in existing bridges | **Assumption** | Unvalidated; Hyperion/Xebra already integrate recovery into their bridges. |
| Willingness to run a local CLI/demo with manual faucet funding | **Assumption** | No evidence; the friction is visible (burner needs manual Circle + ETH faucets). |
| Problem is frequent/severe enough to drive adoption | **Assumption** | No data collected. |

---

## 5. Phase 1E — Code, security, tests, and documentation review

### 5.1 Strengths

- **Structure:** clean pnpm workspace — `packages/core` (protocol logic), `packages/cli`, `packages/demo-api`, `apps/web`, `scripts/`. Config is centralized in `packages/core/src/config.ts:18` and hardcoded to testnet (appropriate for scope, though limiting).
- **Typing:** `tsconfig.base.json:7-8` sets `strict: true` and `noUncheckedIndexedAccess: true`; workspace-wide `pnpm typecheck` passes.
- **Checks (`packages/core/src/check.ts:118-…`):** eight checks implemented as structured pass/fail results; failures are caught per check including network errors; malformed inputs fail closed; verified blocking behavior on live chain and in UI.
- **Transfer/Rescue logic (`packages/core/src/transfer.ts:108`, `packages/core/src/rescue.ts:90,344`):** gate is re-run before approve/burn; rescue re-checks pre-mint nonce, verifies Iris attestation against the on-chain burn message, supports contract recipients and missing-trustline recovery. The design is thoughtful.
- **Error handling:** Iris polling handles 404/pending/429 honestly (`packages/core/src/iris.ts`); no fake success paths found; no `TODO`, `FIXME`, `@ts-ignore`, or `as any` in source; no debug key logging.
- **Secrets hygiene:** no key material in git history; demo API only prints addresses and never returns keys (`packages/demo-api/src/index.ts:186-248`).
- **Documentation:** README is clear, well organized, with honest limitations section; EVIDENCE.md is a good practice and explicitly lists pending items (though it conflicts with README:198).

### 5.2 Defects and risks (file:line)

1. **False test-coverage claim — trust/eligibility risk.** `README.md:192` says core tests cover transfer orchestration and rescue flows. They do not. `packages/core/test/` has six files (`amount`, `check`, `evm`, `hook`, `iris`, `message`); no test mentions `sendTransfer`, `rescueTransfer`, `inspectRescue`, `approveAndBurn`, `mintAndForward`, or `addUsdcTrustline`. `packages/cli/package.json` and `packages/demo-api/package.json` use `vitest run --passWithNoTests`, so zero tests there passes silently.
2. **README overstates live status.** `README.md:198` lists "the CCTP burn, Circle Iris polling, `mint_and_forward`, trustline creation, nonce verification" as "Real and live", directly contradicting `EVIDENCE.md:72,85,98` (PENDING) and verified on-chain state (burner nonce 0). Fix before a judge reads both.
3. **Demo signer is broader than documented.** `README.md:181` claims the demo API "only lets the EVM key send to Base Sepolia USDC or TokenMessengerV2" — true, but it accepts **arbitrary calldata** to those two targets (`packages/demo-api/src/index.ts:134-153`), so any selector is signable (e.g. ERC-20 `transfer`). `handleStellarSign` (`index.ts:155-184`) signs any transaction whose source is one of the three demo accounts after only checking the network passphrase and source — no operation/contract allowlist. `readJson` (`index.ts:100-120`) ignores `Content-Type`, and the server (`index.ts:212-235`) performs no `Origin`/`Host`/CSRF validation. Localhost binding + testnet-only keys limit impact, but a malicious webpage in the developer's browser (DNS rebinding / localhost CSRF) could potentially get testnet transactions signed while the demo API is running. For mainnet this would be critical; for testnet it is still a real safety-model gap that judges reviewing security will flag.
4. **Windows demo shutdown leaves orphan processes.** `scripts/demo.mjs:22-27` uses `shell: true`; `shutdown` at lines 42-55 calls `child.kill("SIGTERM")` on the shell wrapper only. Reproduced: second `pnpm demo` failed with `EADDRINUSE 127.0.0.1:8787` and a Vite "another Vite dev process" error. Needs `taskkill /pid <pid> /T /F` on Windows or spawning without a shell wrapper plus killing the process tree.
5. **No tests for the two highest-risk modules.** `approveAndBurn`, `mintAndForward`/`addUsdcTrustline` transaction assembly, `sendTransfer`, and `rescueTransfer` have no automated coverage despite being the core value and handling private keys/signing.
6. **Fee handling in `submitSorobanTx`.** `packages/core/src/stellar.ts:357` hardcodes `fee: "10000000"` stroops (1 XLM max fee) — fine for testnet, expensive model for mainnet; only one `TRY_AGAIN_LATER` retry (`stellar.ts:384`).
7. **Check-time on-chain validation gaps.** `runChecks` compares inputs against hardcoded forwarder constants and uses `isAddress` (accepts non-EIP-55 lowercase), but does not read the forwarder's on-chain version at check time; version validation was only seen in `verify-config`. Checks are bound to one route/forwarder, so a config drift or different deployment would make the tool's claims stale.
8. **Frontend bundle / build config.** Main JS is 1,259.62 kB (324.84 kB gzip); `apps/web/vite.config.ts` sets `chunkSizeWarningLimit: 3000`, hiding the warning rather than addressing it. Build also emits sourcemaps. Acceptable for a hackathon demo, not for a production story.
9. **Dependency health.** All packages are on current major versions at audit time (`@stellar/stellar-sdk ^17.5.0`, `viem ^2.58.15`, TypeScript `^5.9.3`, Vitest `^5.1.2`, React `^19.3.1`, Vite `^8.4.6`). No audit run performed; lockfile is committed (`pnpm-lock.yaml`). Node engine `>=22.18.0` is declared (`package.json`).
10. **No dead code / debug leftovers found** other than expected startup console logging in `demo-api`.
11. **Missing licence** (see eligibility): `README.md:205-207` has a heading but no grant; GitHub would show no licence and default copyright applies, which conflicts with open-source expectations.

---

## 6. Phase 2 — Scores

Scoring rubric: four weighted categories summing to 100, with each category's normalized /100 shown as well. Scores reflect the submission **as it stands at audit time**, not the team's potential.

| Category | Weighted score | Normalized /100 | Summary |
|---|---:|---:|---|
| Working product | **14 / 30** | **47** | Builds, typechecks, 63 tests pass, CLI and UI demonstrably block bad transfers against live testnets, rescue logic is thoughtfully written. But the two core on-chain flows have never run, no tx hashes exist, real-wallet flows are unverified, demo relaunch is broken on Windows, and no hosted demo exists. |
| Innovation | **7 / 25** | **28** | Solid integration and rescue UX on top of Circle's official CctpForwarder pattern; no new contract or protocol; single corridor, Standard Transfer only; strong prior art (Circle docs/Bridge Kit, Hyperion, Xebra, claim/recovery tools) already live and more complete. |
| Market fit | **8 / 25** | **32** | Addresses a real failure mode, but the stated audience is hackathon participants, with no external users, no interviews, no hosted access, manual faucet friction, testnet-only single route, no business model, and distribution dominated by existing bridges and Circle's own SDKs. |
| Code quality | **12 / 20** | **60** | Strong TS strictness, clean monorepo, structured errors, no secrets or sloppy markers; but zero tests for transfer/rescue/approve/mint, zero tests in CLI/demo-api, a false README test claim, an over-permissive demo signer with no CSRF/Origin checks, Windows process-cleanup bug, and missing licence. |
| **Total** | **41 / 100** | | **Roughly a "promising local prototype with an eligibility problem and unproven core", not yet a top submission.** |

### Where every lost point goes

- **Working product (−16):** core good-transfer and rescue flows unexecuted on-chain; published burner has 0 ETH/USDC and nonce 0; no tx hashes/contract deployment; real MetaMask/Freighter not exercised; demo restart bug on Windows; no hosted link; manual faucet step prevents a judge from seeing the core promise quickly.
- **Innovation (−18):** no new on-chain primitive or contract; checks and hook-data handling mirror Circle documentation; rescue-from-burn-hash is a good UX twist but conceptually overlaps existing claim/recovery tools; competitors cover more routes and mainnet with public evidence; Standard Transfer only; no Fast Transfer; single hardcoded corridor.
- **Market fit (−17):** explicit hackathon-judge framing; no external adoption evidence or user research; no distribution/hosting; faucet and local setup friction; no mainnet or multi-chain roadmap; no incentive model for a standalone local tool once bridges embed recovery.
- **Code quality (−8):** missing orchestration/rescue/CLI/demo-api tests; false README test claim; demo-api arbitrary-calldata/arbitrary-tx signing and no Origin/CSRF/content-type checks; Windows process-tree cleanup; fixed high Soroban fee with one retry; bundle warning suppressed; no licence; overclaim in README vs EVIDENCE.

### Three strongest reasons a judge ranks this lower

1. **The core promise is unproven on-chain.** No burn, no mint, no trustline, no rescue transaction exists. The burner wallet has never sent a transaction. EVIDENCE itself marks both flagship flows PENDING, and README's "Real and live" list contradicts it.
2. **It fails two explicit submission gates as-is.** No public repo URL/remote and no open-source licence; no project transaction hash on Stellar testnet. Judges who screen eligibility first never reach the code.
3. **Thin differentiation against stronger, live competitors.** Circle's official docs already prescribe the forwarder/hook pattern; Hyperion and Xebra are live, multi-route, with recovery/claim flows and published transaction evidence. At best LandingCheck is a nice safety-gate front-end and rescue state machine — only compelling if shown working with hashes.

### Honest chance assessment (subjective)

- **As submitted today:** first place **very low (~2–5%)**; top 10 **low (~10–20%)**, and **0** if eligibility is enforced strictly as written (no public repo, no licence, no project tx).
- **If the fixes in §7 land (public repo + licence + one real send + one real rescue with hashes + truthful README):** first place still **low (~3–8%)** because the field likely contains funded teams with broader scope and stronger novelty; top 10 becomes **plausible (~20–35%)**, especially if judges reward a clearly demonstrated "safety gate that blocks a real bad transfer and rescues a real stuck burn" with verifiable hashes and tests. These numbers are judgment calls; public BUIDLs were private so the actual field strength is unknown.
- Prize-track specifics (if any special prizes for CCTP/Stellar tooling) were not enumerated here; the ranking above is for overall standing.

---

## 7. Ranked fix list (Phase 3 candidates — only after approval)

Ordered by eligibility first, then points per hour. Total estimated effort ≈ 6–9 hours, leaving buffer before 2027-01-01 17:00 UTC.

1. **Make the repo public and add a licence (eligibility; blocks everything).** Create `LICENSE` (MIT or Apache-2.0, matching the team's intent), add the public GitHub URL to README, push `main`, verify `git remote -v`, `git ls-remote`, and that the repo loads logged-out. Also confirm the four commits are pushed. *Effort: 15–30 min.*
2. **Run one real good transfer and one real stuck→rescue on-chain, and publish the hashes (eligibility + Working product; highest points).** Fund the Base Sepolia burner with USDC (Circle faucet) and ETH (Base Sepolia faucet); keep Stellar accounts funded; execute `pnpm cli check` → `pnpm cli send --amount <small>` and wait out the 15–19 min attestation; then create a stuck burn to an account without a trustline and run `pnpm cli rescue <hash>`. Record burn tx hash, Stellar trustline tx hash, Iris attestation status, `mint_and_forward` Stellar tx hash, nonce-consumed check, and balance before/after in `EVIDENCE.md` with explorer links. Verify each link independently from a logged-out browser. Use fresh throwaway testnet keys if the old ones were exposed anywhere. *Effort: 2–4 h (mostly attestation waiting).*
3. **Make README strictly truthful (A8 risk; quick, protects against disqualification).** Delete or rewrite `README.md:192` to list the tests that actually exist; move burn/mint/trustline from `README.md:198` "Real and live" to "verified once executed" only after step 2 produces hashes (otherwise keep under not-yet-live); make README and EVIDENCE consistent line by line. *Effort: 15–30 min.*
4. **Add real tests for the high-risk paths (Code quality).** At minimum: `sendTransfer` gate-blocked and happy path with mocked clients; `rescueTransfer` completed/needs-trustline/pending/unrecoverable/missing-recipient flows; `approveAndBurn` and `addUsdcTrustline`/`submitSorobanTx` transaction assembly against fixtures; demo-api request validation tests. Remove `--passWithNoTests` or add a smoke test for CLI/demo-api. *Effort: 2–3 h.*
5. **Harden the demo signer (Code quality/security).** Require `Content-Type: application/json`, validate `Origin`/`Host` (reject cross-origin browser requests), and restrict EVM calldata to the expected selectors/contracts (approve USDC, depositForBurn with hook to TokenMessenger) and Stellar transactions to the expected operations/contracts, or route signing exclusively through core builders. Keep testnet-only binding as defense in depth; document the threat model accurately in README. *Effort: 1–2 h.*
6. **Fix `scripts/demo.mjs` process-tree cleanup and port preflight (repeatable demo).** On Windows use `taskkill /pid <pid> /T /F` (or spawn without shell and kill the tree); print a clear message and a fix suggestion if port 8787/5173 is already occupied; verify two consecutive `pnpm demo` start/stop cycles in a clean clone. *Effort: 30–60 min.*
7. **Optional polish if time remains (small points, low risk):** record a short terminal/browser walkthrough (text output or GIF) of the verified blocked check + real send + real rescue; address the 1.26 MB bundle or remove the `chunkSizeWarningLimit` suppression; add `engines`/Node version note to README; consider a hosted static walkthrough only if it does not expose a signing endpoint. *Effort: 30–90 min.*

**Do not** fake tx hashes, hide the demo/testnet limits, or add judge-flattering claims. Every claim added must be backed by a reproducible command or explorer link.

---

## 8. Audit limitations

- No public BUIDLs were visible; competitor ranking is based on public repos/sites, not this event's submission pool.
- Clean-clone test used a local clone of the working tree because no remote exists; results cover install/build/test/demo behavior but not public-host reliability.
- No real wallet extensions were available, so only the no-wallet error path was exercised in Real mode.
- On-chain good-transfer/rescue flows could not be executed without faucet funds; this report does not assert they are broken, only that they are unproven.
- All findings are as of 2026-12-29 21:52 UTC; time remaining shrinks as work proceeds.

*End of Phase 1 audit. No code changes made. `AUDIT.md` is the only file added. Awaiting approval before Phase 3 fixes.*
