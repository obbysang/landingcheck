import { useEffect, useState } from "react";
import { Console } from "./Console";
import {
  ArrowRight,
  ArrowUpRight,
  CheckIcon,
  CloseIcon,
  LogoMark,
  MenuIcon,
  RescueIcon,
  ShieldCheck,
} from "./Icons";

const NAV_LINKS = [
  { href: "#how", label: "How it works" },
  { href: "#checks", label: "Safety checks" },
  { href: "#rescue", label: "Rescue" },
  { href: "#console", label: "Console" },
];

const RAILS = [
  { name: "Base", cls: "rail-base", note: "Sepolia source" },
  { name: "Circle", cls: "rail-circle", note: "CCTP V2 + Iris" },
  { name: "USDC", cls: "rail-usdc", note: "6 → 7 decimals" },
  { name: "Stellar", cls: "rail-stellar", note: "Testnet destination" },
  { name: "Soroban", cls: "rail-soroban", note: "CctpForwarder" },
  { name: "Freighter", cls: "rail-freighter", note: "Optional wallet" },
];

const HOW = [
  {
    n: "01",
    title: "Check before you sign",
    body: "Every transfer passes eight pre-sign checks: mintRecipient and destinationCaller locked to CctpForwarder, the hook data decoded, valid addresses, the amount, your balances, the recipient account and its USDC trustline.",
    tags: ["Read-only gate", "Every failure ships a fix"],
    tab: "send" as const,
  },
  {
    n: "02",
    title: "Burn with a forwarding hook",
    body: "Approve and burn USDC on Base Sepolia with depositForBurnWithHook. The CCTP message pins CctpForwarder as mint recipient and destination caller; your final Stellar recipient travels inside the hook data.",
    tags: ["Standard Transfer", "Domain 6 → 27"],
    tab: "send" as const,
  },
  {
    n: "03",
    title: "Land safely — or rescue",
    body: "Wait for Circle's attestation, call mint_and_forward on Stellar, then verify the destination nonce is consumed. If attestation is still pending or the trustline was missing, Rescue finishes the transfer from the burn hash.",
    tags: ["mint_and_forward", "Never burn twice"],
    tab: "rescue" as const,
  },
];

const CHECKS = [
  {
    n: "01",
    title: "Mint recipient",
    body: "Must equal the CctpForwarder contract. Circle documents any other mintRecipient as permanently stuck.",
  },
  {
    n: "02",
    title: "Destination caller",
    body: "Must equal CctpForwarder too, so the forwarder is allowed to complete the mint on Stellar.",
  },
  {
    n: "03",
    title: "forwardRecipient hook data",
    body: "Version 0, zero magic, length-prefixed, embedding your final recipient — with no unexpected trailing bytes.",
  },
  {
    n: "04",
    title: "Address format",
    body: "EVM 0x address, Stellar G…, M… or C… strkey with a valid checksum, and both CCTP bytes32 fields.",
  },
  {
    n: "05",
    title: "Amount",
    body: "Positive, at most six decimal places, and within Circle's per-burn limit. Shown in both 6- and 7-decimal units.",
  },
  {
    n: "06",
    title: "Balance",
    body: "Enough Base Sepolia USDC for the amount and Base Sepolia ETH for the approve and burn gas.",
  },
  {
    n: "07",
    title: "Recipient account exists",
    body: "The Stellar account — or the G… account behind an M… address — exists on Stellar Testnet.",
  },
  {
    n: "08",
    title: "USDC trustline",
    body: "The recipient can actually hold testnet USDC before anything is burned. Missing it is the classic stuck transfer.",
  },
];

const RESCUE_STATES = [
  { state: "Attestation pending", fix: "Keep waiting with the same burn hash — never burn again." },
  { state: "Needs USDC trustline", fix: "Recipient signs changeTrust, then rescue mints and verifies." },
  { state: "Already completed", fix: "The destination nonce is used. Nothing more to sign." },
  { state: "Unrecoverable", fix: "Not a CCTP burn, or the forwarder fields are wrong. Said plainly." },
];

function Landing() {
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [drawerOpen]);

  function openConsole(tab: "send" | "rescue") {
    setDrawerOpen(false);
    window.dispatchEvent(new CustomEvent(tab === "rescue" ? "lc:open-rescue" : "lc:open-send"));
    window.setTimeout(() => {
      document.getElementById("console")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 30);
  }

  return (
    <div className="site">
      <a className="skip-link" href="#console">
        Skip to the console
      </a>

      <header className="nav">
        <div className="container nav-inner">
          <a className="brand" href="#top" aria-label="LandingCheck home">
            <LogoMark className="brand-mark" />
            <span className="brand-text">
              Landing<span>Check</span>
            </span>
          </a>
          <nav className="nav-links" aria-label="Primary">
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href}>
                {link.label}
              </a>
            ))}
          </nav>
          <div className="nav-actions">
            <button type="button" className="btn btn-primary btn-small nav-cta" onClick={() => openConsole("send")}>
              Open console <ArrowRight />
            </button>
            <button
              type="button"
              className="menu-button"
              aria-label="Open menu"
              aria-expanded={drawerOpen}
              aria-controls="mobile-drawer"
              onClick={() => setDrawerOpen(true)}
            >
              <MenuIcon />
            </button>
          </div>
        </div>
      </header>

      <div
        className={`drawer-scrim ${drawerOpen ? "open" : ""}`}
        onClick={() => setDrawerOpen(false)}
        aria-hidden="true"
      />
      <aside
        id="mobile-drawer"
        className={`drawer ${drawerOpen ? "open" : ""}`}
        aria-label="Mobile navigation"
        aria-hidden={!drawerOpen}
      >
        <div className="drawer-head">
          <span className="brand">
            <LogoMark className="brand-mark" />
            <span className="brand-text">
              Landing<span>Check</span>
            </span>
          </span>
          <button type="button" className="menu-button" aria-label="Close menu" onClick={() => setDrawerOpen(false)}>
            <CloseIcon />
          </button>
        </div>
        <nav className="drawer-links" aria-label="Mobile">
          {NAV_LINKS.map((link) => (
            <a key={link.href} href={link.href} onClick={() => setDrawerOpen(false)} tabIndex={drawerOpen ? 0 : -1}>
              {link.label}
              <ArrowUpRight />
            </a>
          ))}
        </nav>
        <div className="drawer-foot">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openConsole("send")}
            tabIndex={drawerOpen ? 0 : -1}
          >
            Open the console <ArrowRight />
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => openConsole("rescue")}
            tabIndex={drawerOpen ? 0 : -1}
          >
            Rescue a transfer
          </button>
          <p>Testnet only · Base Sepolia → Stellar Testnet · No real funds.</p>
        </div>
      </aside>

      <main id="top">
        {/* ------------------------------------------------------------ Hero */}
        <section className="hero">
          <div className="hero-glow hero-glow-a" aria-hidden="true" />
          <div className="hero-glow hero-glow-b" aria-hidden="true" />
          <div className="container hero-grid">
            <div className="hero-copy">
              <span className="pill">
                <span className="pill-dot" aria-hidden="true" />
                Circle CCTP V2 · Base Sepolia → Stellar Testnet
              </span>
              <h1>
                Send USDC across chains.
                <br />
                <em>Only when it&apos;s safe to land.</em>
              </h1>
              <p className="lede">
                LandingCheck is the safety gate and rescue desk for Circle CCTP V2 transfers from Base Sepolia to Stellar Testnet.
                Eight checks run before your wallet signs. Bad transfers are blocked before anything is broadcast. Stuck ones are
                finished from the burn hash — never by burning twice.
              </p>
              <div className="hero-ctas">
                <button type="button" className="btn btn-primary btn-large" onClick={() => openConsole("send")}>
                  Check a transfer <ArrowRight />
                </button>
                <button type="button" className="btn btn-ghost btn-large" onClick={() => openConsole("rescue")}>
                  <RescueIcon /> Rescue a stuck transfer
                </button>
              </div>
              <ul className="hero-notes">
                <li>
                  <CheckIcon /> Non-custodial wallets
                </li>
                <li>
                  <CheckIcon /> No database, no accounts
                </li>
                <li>
                  <CheckIcon /> Testnet only
                </li>
              </ul>
            </div>

            <div className="hero-art">
              <div className="art-stage">
                <div className="art-orbit art-orbit-a" aria-hidden="true" />
                <div className="art-orbit art-orbit-b" aria-hidden="true" />
                <div className="art-coin art-coin-a" aria-hidden="true">
                  $
                </div>
                <div className="art-coin art-coin-b" aria-hidden="true">
                  ✦
                </div>

                <div className="art-panel" role="img" aria-label="Illustration of a LandingCheck route ticket: 8 of 8 checks passed, USDC burned on Base Sepolia, Circle attestation complete, mint confirmed on Stellar Testnet.">
                  <div className="art-panel-head">
                    <span className="art-kicker">ROUTE TICKET</span>
                    <span className="art-chip">Standard Transfer</span>
                  </div>

                  <div className="art-route">
                    <div className="art-node">
                      <span className="art-chain">Base Sepolia</span>
                      <span className="art-domain">domain 6 · source</span>
                    </div>
                    <div className="art-link" aria-hidden="true">
                      <span className="art-dot" />
                      <span className="art-line" />
                      <span className="art-plane">→</span>
                      <span className="art-line" />
                      <span className="art-dot" />
                    </div>
                    <div className="art-node align-right">
                      <span className="art-chain">Stellar Testnet</span>
                      <span className="art-domain">domain 27 · destination</span>
                    </div>
                  </div>

                  <div className="art-amount">
                    <span>You send</span>
                    <strong>
                      1.00 <small>USDC</small>
                    </strong>
                  </div>

                  <ul className="art-steps">
                    <li>
                      <span className="art-tick">
                        <CheckIcon />
                      </span>
                      <div>
                        <b>8 / 8 safety checks passed</b>
                        <span>mintRecipient &amp; destinationCaller pinned to CctpForwarder</span>
                      </div>
                    </li>
                    <li>
                      <span className="art-tick">
                        <CheckIcon />
                      </span>
                      <div>
                        <b>Burn confirmed on Base Sepolia</b>
                        <span>depositForBurnWithHook · recipient inside hook data</span>
                      </div>
                    </li>
                    <li>
                      <span className="art-tick">
                        <CheckIcon />
                      </span>
                      <div>
                        <b>Circle attestation complete</b>
                        <span>message and attestation verified against the burn log</span>
                      </div>
                    </li>
                    <li>
                      <span className="art-tick">
                        <CheckIcon />
                      </span>
                      <div>
                        <b>mint_and_forward confirmed on Stellar</b>
                        <span>destination nonce consumed · USDC landed</span>
                      </div>
                    </li>
                  </ul>
                </div>

                <div className="art-stamp">
                  <span className="art-stamp-icon">
                    <ShieldCheck />
                  </span>
                  <div>
                    <b>8 / 8</b>
                    <span>checks before signing</span>
                  </div>
                </div>
                <span className="art-caption">Illustration — not live data</span>
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- Brands */}
        <section className="brands" aria-label="Testnet rails LandingCheck builds on">
          <div className="container">
            <p className="brands-label">Testnet rails LandingCheck runs on</p>
            <div className="brand-row">
              {RAILS.map((rail) => (
                <span key={rail.name} className={`rail ${rail.cls}`}>
                  <span className="rail-name">{rail.name}</span>
                  <span className="rail-note">{rail.note}</span>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- How it works */}
        <section id="how" className="section">
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">How it works</p>
                <h2>
                  Three steps. <em>Zero blind signatures.</em>
                </h2>
              </div>
              <p className="section-lede">
                Most bridges ask you to trust the outcome. LandingCheck shows you the checks, waits for the attestation, and tells
                you the truth when something is stuck.
              </p>
            </div>
            <div className="how-grid">
              {HOW.map((item) => (
                <article key={item.n} className="how-card">
                  <div className="how-top">
                    <span className="how-num">{item.n}</span>
                    <span className="how-icon">
                      {item.n === "01" ? <ShieldCheck /> : item.n === "02" ? <ArrowUpRight /> : <RescueIcon />}
                    </span>
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                  <div className="how-foot">
                    <div className="tag-row">
                      {item.tags.map((tag) => (
                        <span key={tag} className="mini-tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                    <button type="button" className="text-link" onClick={() => openConsole(item.tab)}>
                      {item.tab === "rescue" ? "Open rescue" : "Try the gate"} <ArrowRight />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- Checks */}
        <section id="checks" className="section section-alt">
          <div className="container">
            <div className="section-head">
              <div>
                <p className="eyebrow">Safety checks</p>
                <h2>
                  Eight questions. <em>Answered before you sign.</em>
                </h2>
              </div>
              <p className="section-lede">
                Every check is read-only and returns either PASS or BLOCK with a concrete fix. If a single one blocks, the send
                button stays disabled and nothing is signed or broadcast.
              </p>
            </div>
            <div className="checks-grid">
              {CHECKS.map((check) => (
                <article key={check.n} className="check-tile">
                  <span className="check-tile-num">{check.n}</span>
                  <div>
                    <h3>{check.title}</h3>
                    <p>{check.body}</p>
                  </div>
                </article>
              ))}
            </div>
            <div className="checks-callout">
              <ShieldCheck />
              <p>
                <b>Why the forwarder matters:</b> Circle documents that a Stellar CCTP transfer with the wrong{" "}
                <code>mintRecipient</code> or <code>destinationCaller</code> becomes permanently stuck. LandingCheck refuses to
                construct that message, and the rescue path checks the same fields again before minting.
              </p>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- Rescue */}
        <section id="rescue" className="section rescue-section">
          <div className="container">
            <div className="rescue-band">
              <div className="rescue-band-copy">
                <span className="pill pill-dark">
                  <span className="pill-dot" aria-hidden="true" />
                  Rescue desk
                </span>
                <h2>
                  A pending attestation is <em>not</em> a lost transfer.
                </h2>
                <p>
                  Once the burn is confirmed on Base Sepolia, your USDC is not lost if the mint fails or the recipient is missing a
                  USDC trustline. Paste the burn hash: LandingCheck reports the real on-chain state, adds the trustline with the
                  recipient&apos;s own signature when needed, waits for Circle, mints, and verifies that the destination nonce is
                  consumed.
                </p>
                <div className="rescue-band-actions">
                  <button type="button" className="btn btn-primary btn-large" onClick={() => openConsole("rescue")}>
                    Open Rescue <ArrowRight />
                  </button>
                  <a className="text-link light" href="#console">
                    Or see the console below
                  </a>
                </div>
              </div>
              <div className="rescue-band-card">
                <p className="art-kicker">RESCUE(R) DECISION TABLE</p>
                <ul className="rescue-state-list">
                  {RESCUE_STATES.map((item) => (
                    <li key={item.state}>
                      <span className="rescue-arrow" aria-hidden="true">
                        →
                      </span>
                      <div>
                        <b>{item.state}</b>
                        <span>{item.fix}</span>
                      </div>
                    </li>
                  ))}
                </ul>
                <p className="rescue-band-note">Rescue never creates a new burn. Ever.</p>
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- Console */}
        <section id="console" className="section console-section">
          <div className="container">
            <Console />
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <div className="footer-brand">
            <span className="brand">
              <LogoMark className="brand-mark" />
              <span className="brand-text">
                Landing<span>Check</span>
              </span>
            </span>
            <p>
              Safety checks and rescue for Circle CCTP V2 USDC transfers from Base Sepolia to Stellar Testnet. Built for Stellar
              Hacks: Full Orbit. Testnet only — never send real funds.
            </p>
          </div>
          <div className="footer-col">
            <h4>Docs &amp; tools</h4>
            <a href="https://developers.circle.com/cctp" target="_blank" rel="noopener noreferrer">
              Circle CCTP docs <ArrowUpRight />
            </a>
            <a href="https://developers.stellar.org/docs/build/guides/transfers" target="_blank" rel="noopener noreferrer">
              Stellar docs <ArrowUpRight />
            </a>
            <a href="https://faucet.circle.com" target="_blank" rel="noopener noreferrer">
              Circle faucet (testnet USDC) <ArrowUpRight />
            </a>
          </div>
          <div className="footer-col">
            <h4>On this page</h4>
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href}>
                {link.label}
              </a>
            ))}
          </div>
        </div>
        <div className="container footer-base">
          <span>© 2026 LandingCheck · Stellar Hacks: Full Orbit</span>
          <span>Base Sepolia (6) → Stellar Testnet (27) · Standard Transfer</span>
        </div>
      </footer>
    </div>
  );
}

export default Landing;
