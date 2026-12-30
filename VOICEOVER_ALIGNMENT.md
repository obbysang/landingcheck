# LandingCheck demo — your voiceover, aligned (`demo.mp4`, 2:44)

Your recorded take (206s, lots of thinking pauses) was split into 64 spoken pieces, each pinned to the
video time where that thing is on screen. Pauses between pieces were trimmed; only small speed changes
were applied per section to fit the 164.03s video. No words were invented or re-ordered.

| Section | Video window | Your take | Speed | Speech fills |
|---|---|---:|---:|---|
| 1. Intro | 0:00–0:20 | 0:01.5–0:27.3 | 1.20× | 0:00.15–0:19.4 |
| 2. The safety gate | 0:20–0:50 | 0:28.7–1:05.3 | 1.00× | 0:20.15–0:49.1 |
| 3. Rescue desk, inspect | 0:50–1:05 | 1:07.0–1:27.1 | 1.16× | 0:50.1–1:05.1 |
| 4. Live rescue | 1:05–1:44 | 1:33.5–2:23.7 | 1.20× | 1:05.28–1:41.6 |
| 5. On-chain proof | 1:44–2:23 | 2:25.1–2:53.2 | 1.05× | 1:44.55–2:18.4 |
| 6. Honest status + close | 2:23–2:44 | 2:55.6–3:24.5 | 1.00× | 2:23.0–2:43.0 |

## Event-anchored lines (spoken word lands on the on-screen event)

| Video time | On screen | Your line |
|---:|---|---|
| 0:24.8 | "Run safety checks" clicked | Now I run eight safety checks. |
| 0:28.4 | Check 01 BLOCK appears | Check one compares the mint recipient to the CCTP Forwarder, and it fails. |
| 0:33.7 | other 7 checks green | The other seven pass. But one failure blocks the whole transfer. |
| 0:43.9 | Transfer progress, send disabled | So Approve and burn stays disabled. Nothing was signed. |
| 0:50.1 | Rescue tab opens | Now, the rescue desk. |
| 0:54.6 | Inspect result loads | Inspect is read-only: the burn, the Circle attestation, the Stellar side. |
| **1:05.28** | **Run rescue click** | **Now I hit Run rescue. It only finishes this burn. It never burns again.** |
| 1:09.4 | Rescue progress: add trustline | It's adding the missing USDC trustline first. |
| **1:12.76** | **Trustline confirmed** | **Trustline confirmed on-chain.** |
| 1:14.96 | mint_and_forward in flight | Now it's calling mint and forward on Stellar. |
| **1:19.05** | **Mint confirmed / report** | **Mint confirmed in ledger 6512929.** |
| 1:22.2 | Completed report visible | And there is the completed report. |
| 1:25.6 | balance 0 → 1 USDC, nonce used | Balance went from 0 → 1 USDC. Nonce consumed. |
| 1:29.2 | report tx links | And the report links the burn, the trustline, and the mint. |
| 1:36.9 | report held on screen | And notice, the rescue never burned again. It just completed the original burn. |
| 1:44.55 | Explorer page 1 (Blockscout burn) | Let's check the chain. First, the rescue burn on Base Sepolia is a success. Deposit for burn with hook. |
| 1:53.57 | Explorer page 2 (Stellar Expert mint) | Second, the rescue mint on Stellar. Success: mint and forward. |
| 2:03.25 | Explorer page 3 (earlier good burn) | Third, an earlier good burn on Base Sepolia. |
| 2:14.55 | Explorer page 4 (matching mint) | And fourth, its matching Stellar mint. That's the happy path. |
| 2:23.0 | Honest status card | Honest status: this is testnet only. Base Sepolia to Stellar Testnet, not deployed in production. |
| 2:32.5 | Footer limitations | Real wallet mode with MetaMask and Freighter isn't fully tested. |
| 2:37.6 | Closing | It blocks — LandingCheck blocks bad burns, rescues stuck transfers. |

## What you changed from `VOICEOVER_MANUAL.md` (checked against the audio)

- **Section 2:** "the eight safety checks" → "eight safety checks".
- **Section 3:** "but the recipient has no USDC trustline" → "but **this** recipient has no USDC trustline".
- **Section 4:** "and there's the completed report" → "And there **is** the completed report."
- **Section 5:** "…is a success. Deposit for burn with hook." / "…on Stellar. Success: mint and forward." (short sentences instead of colons).
- **Section 6:** "Honest status: **this is** testnet only." • "**Not deployed in production**" replaces "Not deployed to a public URL yet — it runs locally." • **"Still missing: mainnet, Fast Transfer, and transaction history" is not in your take** (skipped) • closing reads "**It blocks — LandingCheck blocks bad burns, rescues stuck transfers.**"

## Small edits made to the audio (for flow only)

- Cut a false start: "I changed the mint." (take 0:30.4–0:31.6) — the full sentence follows immediately.
- Cut a repeated stutter in "…links the burn, **the burn,** the trustline…" (take 2:13.0–2:13.4), leaving "…links the burn, the trustline, and the mint."
- Trimmed the long thinking pauses inside every section (e.g. 3.7s before "in production", 2s between rescue lines) to 0.15–0.5s.
- Everything else is your take, untouched in wording; total speed-up per section is in the table above.

## Captions

46 captions were rewritten to your spoken wording and timed to the placed voice (not just re-used from the
old synthetic track). They are burned into the exported video, as before.

## Output

- `demo.mp4` — 164.03s, 1594×1080, 30 fps, H.264 + AAC 48k stereo, −16 LUFS, −1.5 dBTP, ~26 MB.
- Voice-only track: `%TEMP%\opencode\vo2\voice_track_user.wav` (raw mix: `voice_track_raw.wav`).
- Placement table: `%TEMP%\opencode\vo2\plan.json` / `placed.json`; caption source: `%TEMP%\opencode\vo2\caps_user.json`.
- Backups: `%TEMP%\opencode\vo\demo_silent_backup.mp4` (no voice) and `demo_synth_backup.mp4` (previous synthetic voice).
