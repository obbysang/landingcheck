# LandingCheck demo — manual voiceover script (for your own voice)

Video is 164.0 seconds. Read at a relaxed, conversational pace — like explaining a project to a judge sitting next to you, not announcing on radio. Timecodes are targets; small drift is fine because after you send the audio I align lines to the on-screen action and rewrite the captions to match exactly what you say.

Recording tips: quiet room, phone/laptop mic about a hand-width from your mouth and slightly off to the side, record in WAV (48 kHz, mono) if you can. Leave a second of silence at the start/end and half a second between lines. One continuous take is fine; per-section files (`s1.wav` … `s6.wav`) are even easier to align.

---

## 1. Intro — 0:00–0:20 (warm, friendly, slight smile)

> Hi — this is LandingCheck. It's a safety gate and a rescue desk for USDC moving from Base Sepolia to Stellar. Before anything is signed, eight checks run. Wrong recipient? It blocks the burn. Transfer already stuck? It rescues it. Everything here is testnet only, with demo wallets — no real money.

## 2. The safety gate — 0:20–0:50 (clear, explanatory, a little slower)

> Here's the Send tab. I changed the mint recipient to a wrong address. Now I run the eight safety checks — nothing is signed yet. Check one compares the mint recipient to the CCTP Forwarder, and it fails. The other seven pass, but one failure blocks the whole transfer. Even though the recipient exists and holds USDC, the gate still stops it. So Approve and burn stays disabled. Nothing was signed, nothing was sent.

## 3. Rescue desk: inspect — 0:50–1:05 (calm, matter-of-fact)

> Now the rescue desk. I paste the hash of an already-stuck transfer. Inspect is read-only: the burn, the Circle attestation, the Stellar side. Burn's valid, attestation's complete — but the recipient has no USDC trustline.

## 4. Live rescue — 1:05–1:44 (follow the screen; each line is timestamps to an event)

- **~1:05.2 — click Run rescue:** Now I hit Run rescue. It only finishes this burn — it never burns again.
- **~1:10.0 — while it's running:** It's adding the missing USDC trustline first.
- **~1:13.2 — trustline confirmed, mint in flight:** Trustline confirmed on-chain. Now it's calling mint and forward on Stellar.
- **~1:19.5 — mint confirmed, report appears:** Mint confirmed in ledger 6512929 — "sixty-five twelve nine two nine" — and there's the completed report.
- **~1:24.0 — reading the report:** Balance went from zero to one USDC, nonce consumed. And the report links the burn, the trustline, and the mint.
- **~1:37.0 — near the end of the section:** And notice — the rescue never burned again. It just completed the original burn.

## 5. On-chain proof — 1:44–2:23 (measured, one line per explorer page)

- **~1:45.5 — rescue burn page:** Let's check the chain. First, the rescue burn on Base Sepolia — success: deposit for burn with hook.
- **~1:54.8 — rescue mint page:** Second, the rescue mint on Stellar — success: mint and forward.
- **~2:04.0 — earlier good burn page:** Third, an earlier good burn on Base Sepolia.
- **~2:15.0 — matching Stellar mint page:** And fourth, its matching Stellar mint. That's the happy path.

## 6. Honest status and close — 2:23–2:44 (candid, sincere, then a confident close)

> Honest status: testnet only — Base Sepolia to Stellar Testnet. Not deployed to a public URL yet — it runs locally. Real-wallet mode, with MetaMask and Freighter, isn't fully tested. Still missing: mainnet, Fast Transfer, and transaction history. LandingCheck — block bad burns, rescue stuck transfers.

---

Approx. 320 words, about 2 minutes 20 seconds of speech inside a 2:44 video — leaving breathing room for the pauses.
