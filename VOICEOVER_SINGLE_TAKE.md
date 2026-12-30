# LandingCheck demo — single-take voiceover (one ElevenLabs generation)

**How to use:** ElevenLabs → Text to Speech (or Studio) → model **Eleven v3** (alpha) → your cloned voice → paste the block below as one text → generate once → download MP3 → bring it back.

Settings: Stability ~50 (Natural), Similarity ~75–80, Style ~5–15, Speaker Boost on, Speed **1.0**. Output MP3 44.1 kHz, 128 kbps+.

**Length target:** the finished audio should be **~160–166 seconds** (the video is 164.0s). If it lands outside ~152–172s, regenerate with Speed nudged 0.95/1.05 rather than editing the text. If ElevenLabs shows a character/block limit, it splits on blank lines — that is fine, keep each line as its own block.

**Why one take still stays in sync:** every line is its own paragraph with breathing pauses between them, so when you bring the file back I split it at the silences and pin each section to its timestamp on the video (0:00, 0:20, 0:50, 1:05, 1:20, 1:44, 2:23). You still generate exactly one audio; I only place the pieces, so the live-rescue lines land on the click and the "completed" report to the second.

---

## PASTE THIS (Eleven v3 tags)

[confident, warm, upbeat] LandingCheck: a safety gate and rescue desk for CCTP USDC.

[warm] Built for Stellar Hacks: Full Orbit. Testnet USDC only.

[excited, crisp] Eight pre-sign checks run before a single dollar is burned.

[confident] Wrong recipient? It blocks. Stuck transfer? It rescues.

[light, matter-of-fact] Demo run: demo-signer wallets, testnet only, no real funds.


[clear, instructional] Send tab: change the mint recipient to a wrong address.

[steady] Run the eight pre-sign safety checks. Nothing is signed yet.

[serious] Mint recipient must equal CCTP Forwarder. Check zero-one: block.

[serious, deliberate] The other seven pass. One failure blocks the whole transfer.

[matter-of-fact] Recipient exists and has USDC. The gate still blocks.

[firm, reassuring] Approve and burn stays disabled. Nothing was signed.


[calm, attentive] Rescue desk: paste the hash of a transfer already stuck.

[clear] Inspect is read-only: burn, Circle attestation, Stellar state.

[serious] Burn valid, attestation complete, but no USDC trustline.

[confident, reassuring] Run rescue: it only finishes this burn, never burns again.


[calm, building anticipation] Live rescue running: add the missing USDC trustline first.

[encouraging] Trustline confirmed on-chain; mint and forward in flight.

[pleased, relieved] Mint confirmed in ledger 6512929. Completed live: balance zero to one USDC, nonce consumed.

[satisfied] Report links the burn, trustline and mint transactions.

[warm, assured] Rescue never burned again. It completed the original burn.


[measured, documentary] On-chain, one of four: rescue burn. Success: deposit for burn with hook.

[measured] On-chain, two of four: rescue mint on Stellar. Success: mint and forward.

[measured] On-chain, three of four: an earlier good burn on Base Sepolia.

[measured, slight smile] On-chain, four of four: its matching Stellar mint — the happy path.


[candid, sincere] Honest status: testnet only — Base Sepolia to Stellar Testnet.

[calm, honest] Not deployed to a public URL yet: it runs locally.

[honest] Real-wallet mode — MetaMask and Freighter — is not fully tested.

[honest, clear] Unfinished: no mainnet, no Fast Transfer, no transaction history.

[confident, warm] LandingCheck — block bad burns, rescue stuck transfers.

---

## Timing map (for reference; section markers are NOT read aloud)

| Section | Mood / tone | Video time | Spoken lines | Words | Target length |
|---|---|---|---:|---:|---:|
| A. Hook | confident, warm, upbeat | 0:00–0:20 | 1–5 | 47 | 20s |
| B. The gate | clear, instructional, serious | 0:20–0:50 | 6–11 | 58 | 30s |
| C. Rescue inspect | calm, attentive, serious | 0:50–1:05 | 12–15 | 36 | 15s |
| D. Live rescue | anticipation → relief → warm | 1:05–1:44 | 16–20 | 49 | 39s |
| E. On-chain proof | measured, documentary | 1:44–2:23 | 21–24 | 47 | 39s |
| F. Honest status | candid, sincere, then confident close | 2:23–2:44 | 25–29 | 44 | 21s |
| **Total** | | **0:00–2:44** | **29** | **281** | **164s** |

Per-line start targets: 0.0, 3.5, 8.0, 12.0, 15.9, 20.0, 24.6, 28.4, 34.0, 40.4, 45.0, 50.0, 54.3, 58.2, 62.6, 65.9, 72.75, 79.11, 87.5, 97.0, 104.6, 113.8, 123.5, 134.8, 142.8, 146.2, 149.6, 154.6, 159.8 seconds.

## If you use Eleven Multilingual v2 instead of v3
v2 does not understand `[tags]` — paste the same block **without the bracketed tags**, keeping the blank lines. Tone is then carried only by punctuation and pacing. I still recommend v3 for the mood shifts.

## Spoken-form choices (same meaning as the captions)
- `CCTP` = "C-C-T-P", `USDC` = "U-S-D-C".
- `CctpForwarder` → "CCTP Forwarder", `mint_and_forward` → "mint and forward", `depositForBurnWithHook` → "deposit for burn with hook".
- `→` → "to", `+`/`&` → "and", "0 → 1 USDC" → "zero to one USDC", "check 01" → "check zero-one".
- Spoken text follows `VOICEOVER_SCRIPT.md` / `vo_manifest.csv` line-for-line (29 lines); the per-line files remain a fallback if a single take sounds uneven.

## When you bring it back
Give me the MP3 path. I will detect the pauses, align sections A–F (and lines) to the timestamps above, trim silences, fit only if a section is slightly over its window, normalise level, and re-export `demo.mp4` with the captions and audio.
