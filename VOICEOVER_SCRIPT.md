# LandingCheck demo — voiceover script (matches `demo.mp4`, 164.0s)

Generate **one clip per line** (29 clips), name them `vo_01.mp3` … `vo_29.mp3`, and bring the files back. Each line has an exact start time and a target length; when the clips come back I trim silence, fit each clip to its window (small speed change only if needed), and lay them on the video timeline at the listed start time. That keeps every explanation on the exact scene/caption it belongs to.

## ElevenLabs settings
- Model: **Eleven Multilingual v2** (or v3, but keep the same model for all lines)
- Voice: your cloned voice
- Stability ~50, Similarity ~75, Style ~0–10, Speaker boost on, **Speed 1.0** (I do the final fine timing)
- Output: MP3 44.1 kHz, 128 kbps or higher
- Do **not** merge lines into one long take — one clip per line. If a line comes out too long/short I can only fix that clip.
- Leave a tiny natural pause before/after reading; no need to add silence manually.

## Notes on wording
- Spoken text is the on-screen caption made speakable: symbols like `→`, `+`, `&`, `%` are written out; camelCase function names (`CctpForwarder`, `depositForBurnWithHook`, `mint_and_forward`) are written as spoken words. Meaning and order are identical to the captions.
- Short captions were merged or slightly re-timed within the same scene so nothing is rushed. Start times are what matter; target length is the window the clip must fit into.
- Say numbers naturally: "check zero-one", "eight pre-sign checks", "ledger sixty-five twelve nine two nine" (or just read 6512929 normally), "balance zero to one USDC".
- CCTP = "C-C-T-P", USDC = "U-S-D-C". Base Sepolia = "Base Se-pol-ee-uh".

## Script

| # | Clip | Start (s) | End (s) | Target length | Words | Voiceover line |
|---|------|----------:|--------:|--------------:|------:|----------------|
| 1 | vo_01.mp3 | 0.0 | 3.5 | 3.5s | 10 | LandingCheck: a safety gate and rescue desk for CCTP USDC. |
| 2 | vo_02.mp3 | 3.5 | 8.0 | 4.5s | 9 | Built for Stellar Hacks: Full Orbit. Testnet USDC only. |
| 3 | vo_03.mp3 | 8.0 | 12.0 | 4.0s | 10 | Eight pre-sign checks run before a single dollar is burned. |
| 4 | vo_04.mp3 | 12.0 | 15.9 | 3.9s | 9 | Wrong recipient? It blocks. Stuck transfer? It rescues. |
| 5 | vo_05.mp3 | 15.9 | 20.0 | 4.1s | 9 | Demo run: demo-signer wallets, testnet only, no real funds. |
| 6 | vo_06.mp3 | 20.0 | 24.95 | 4.95s | 10 | Send tab: change the mint recipient to a wrong address. |
| 7 | vo_07.mp3 | 24.6 | 28.4 | 3.8s | 11 | Run the eight pre-sign safety checks. Nothing is signed yet. |
| 8 | vo_08.mp3 | 28.4 | 34.0 | 5.6s | 10 | Mint recipient must equal CCTP Forwarder. Check zero-one: block. |
| 9 | vo_09.mp3 | 34.0 | 40.4 | 6.4s | 10 | The other seven pass. One failure blocks the whole transfer. |
| 10 | vo_10.mp3 | 40.4 | 45.0 | 4.6s | 9 | Recipient exists and has USDC. The gate still blocks. |
| 11 | vo_11.mp3 | 45.0 | 50.0 | 5.0s | 8 | Approve and burn stays disabled. Nothing was signed. |
| 12 | vo_12.mp3 | 50.0 | 54.3 | 4.3s | 10 | Rescue desk: paste the hash of a transfer already stuck. |
| 13 | vo_13.mp3 | 54.3 | 58.4 | 4.1s | 8 | Inspect is read-only: burn, Circle attestation, Stellar state. |
| 14 | vo_14.mp3 | 58.2 | 62.6 | 4.4s | 8 | Burn valid, attestation complete, but no USDC trustline. |
| 15 | vo_15.mp3 | 62.6 | 65.9 | 3.3s | 10 | Run rescue: it only finishes this burn, never burns again. |
| 16 | vo_16.mp3 | 65.9 | 72.75 | 6.85s | 9 | Live rescue running: add the missing USDC trustline first. |
| 17 | vo_17.mp3 | 72.75 | 79.11 | 6.36s | 8 | Trustline confirmed on-chain; mint and forward in flight. |
| 18 | vo_18.mp3 | 79.11 | 87.5 | 8.39s | 14 | Mint confirmed in ledger 6512929. Completed live: balance zero to one USDC, nonce consumed. |
| 19 | vo_19.mp3 | 87.5 | 94.0 | 6.5s | 9 | Report links the burn, trustline and mint transactions. |
| 20 | vo_20.mp3 | 97.0 | 102.5 | 5.5s | 9 | Rescue never burned again. It completed the original burn. |
| 21 | vo_21.mp3 | 104.6 | 110.5 | 5.9s | 11 | On-chain, one of four: rescue burn. Success: deposit for burn with hook. |
| 22 | vo_22.mp3 | 113.8 | 120.0 | 6.2s | 13 | On-chain, two of four: rescue mint on Stellar. Success: mint and forward. |
| 23 | vo_23.mp3 | 123.5 | 129.5 | 6.0s | 11 | On-chain, three of four: an earlier good burn on Base Sepolia. |
| 24 | vo_24.mp3 | 134.8 | 141.0 | 6.2s | 12 | On-chain, four of four: its matching Stellar mint — the happy path. |
| 25 | vo_25.mp3 | 142.8 | 146.2 | 3.4s | 9 | Honest status: testnet only — Base Sepolia to Stellar Testnet. |
| 26 | vo_26.mp3 | 146.2 | 149.6 | 3.4s | 9 | Not deployed to a public URL yet: it runs locally. |
| 27 | vo_27.mp3 | 149.6 | 154.3 | 4.7s | 9 | Real-wallet mode — MetaMask and Freighter — is not fully tested. |
| 28 | vo_28.mp3 | 154.6 | 159.2 | 4.6s | 9 | Unfinished: no mainnet, no Fast Transfer, no transaction history. |
| 29 | vo_29.mp3 | 159.8 | 163.6 | 3.8s | 8 | LandingCheck — block bad burns, rescue stuck transfers. |

Total spoken time ≈ 140s inside a 164.0s video.

## How each line maps to the picture (for reference)
- **1–5 (0:00–0:20):** intro/hero, who it's for, 8 pre-sign checks, block-or-rescue, demo disclaimer.
- **6–11 (0:20–0:50):** Send tab, wrong mint recipient, checks run, check 01 BLOCK + other 7 PASS, gate message, disabled Approve & burn.
- **12–20 (0:50–1:44):** Rescue desk: pasted burn hash, read-only inspect (`needs_trustline`, attestation Complete), Run rescue clicked ~1:05, trustline confirmed ~1:12.7, mint in flight, mint confirmed ~1:19.1, completed report visible from ~1:20.4, report links, "never burned again".
- **21–24 (1:44–2:23):** Four explorer pages: rescue burn (Blockscout), rescue mint (Stellar Expert), earlier good burn, matching Stellar mint.
- **25–29 (2:23–2:44):** Honest status/limitations and closing line.

## When you bring the clips back
- Put `vo_01.mp3` … `vo_29.mp3` in a folder and tell me the path. I will align each at its start time, trim silence, time-fit to the window (only small speed correction), mix at a consistent level, and re-export `demo.mp4` with the captions still on screen.
- If any clip is more than ~15% longer than its window (or obviously misread), I'll tell you which file to regenerate rather than chop it.
- Machine-readable timing manifest: `vo_manifest.csv`.
