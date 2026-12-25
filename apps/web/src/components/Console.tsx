import { useEffect, useState } from "react";
import { TESTNET } from "@landingcheck/core";
import { fetchDemoHealth, type DemoHealth } from "../lib/demoApi";
import {
  connectDemoEvm,
  connectDemoStellar,
  connectFreighter,
  connectInjectedEvm,
  type EvmWallet,
  type StellarWallet,
  type WalletMode,
} from "../lib/wallets";
import { errorMessage, shortenMiddle } from "../lib/format";
import { TransferPanel } from "./TransferPanel";
import { RescuePanel } from "./RescuePanel";
import { ArrowRight, RescueIcon, ShieldCheck, Spinner, WalletIcon, XIcon } from "./Icons";

export function Console() {
  const [health, setHealth] = useState<DemoHealth | null>(null);
  const [healthChecked, setHealthChecked] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [mode, setMode] = useState<WalletMode>("demo");

  const [evm, setEvm] = useState<EvmWallet | null>(null);
  const [stellar, setStellar] = useState<StellarWallet | null>(null);
  const [connectingEvm, setConnectingEvm] = useState(false);
  const [connectingStellar, setConnectingStellar] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  const [tab, setTab] = useState<"send" | "rescue">("send");
  const [rescueHash, setRescueHash] = useState("");

  useEffect(() => {
    let alive = true;
    fetchDemoHealth()
      .then((result) => {
        if (!alive) return;
        setHealth(result);
        setHealthError(null);
        setMode(result.demoSignerEnabled ? "demo" : "real");
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setHealth(null);
        setHealthError(errorMessage(error));
        setMode("real");
      })
      .finally(() => {
        if (alive) setHealthChecked(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const openRescue = () => setTab("rescue");
    const openSend = () => setTab("send");
    window.addEventListener("lc:open-rescue", openRescue);
    window.addEventListener("lc:open-send", openSend);
    return () => {
      window.removeEventListener("lc:open-rescue", openRescue);
      window.removeEventListener("lc:open-send", openSend);
    };
  }, []);

  function switchMode(next: WalletMode) {
    if (next === mode) return;
    setMode(next);
    setEvm(null);
    setStellar(null);
    setWalletError(null);
  }

  async function handleConnectEvm() {
    setWalletError(null);
    if (mode === "demo" && (!health?.demoSignerEnabled || !health.accounts)) {
      setWalletError(
        healthError ??
          health?.reason ??
          "Demo signer is not available. Start it with `pnpm demo` (DEMO_SIGNER_ENABLED=true in .env), or switch to Real wallets.",
      );
      return;
    }
    setConnectingEvm(true);
    try {
      const wallet = mode === "demo" ? connectDemoEvm(health!) : await connectInjectedEvm();
      setEvm(wallet);
    } catch (error) {
      setWalletError(errorMessage(error));
    } finally {
      setConnectingEvm(false);
    }
  }

  async function handleConnectStellar() {
    setWalletError(null);
    if (mode === "demo" && (!health?.demoSignerEnabled || !health.accounts)) {
      setWalletError(
        healthError ??
          health?.reason ??
          "Demo signer is not available. Start it with `pnpm demo` (DEMO_SIGNER_ENABLED=true in .env), or switch to Real wallets.",
      );
      return;
    }
    setConnectingStellar(true);
    try {
      const wallet = mode === "demo" ? connectDemoStellar(health!) : await connectFreighter();
      setStellar(wallet);
    } catch (error) {
      setWalletError(errorMessage(error));
    } finally {
      setConnectingStellar(false);
    }
  }

  function resumeInRescue(hash: string) {
    setRescueHash(hash);
    setTab("rescue");
    window.setTimeout(() => {
      document.getElementById("burn-hash")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }

  const demoChecking = mode === "demo" && !healthChecked;
  const demoUnavailable = mode === "demo" && healthChecked && !health?.demoSignerEnabled;
  const modeNote =
    mode === "demo"
      ? demoChecking
        ? "Looking for the local demo signer…"
        : health?.demoSignerEnabled
          ? "Signs with testnet-only keys from your gitignored .env through the local demo API on 127.0.0.1. No extension needed."
          : `Demo signer unavailable${healthError ? `: ${healthError}` : health?.reason ? `: ${health.reason}` : "."} Real wallets still work.`
      : "Uses an injected EVM wallet on Base Sepolia and the Freighter extension on Stellar Testnet. Nothing leaves your wallets.";

  return (
    <div className="console-shell">
      <div className="console-top">
        <div>
          <p className="eyebrow">Live console</p>
          <h2>
            Check it. Send it. <em>Or rescue it.</em>
          </h2>
        </div>
        <div className="console-route" aria-label="Transfer route">
          <span>
            Base Sepolia <code>domain {TESTNET.baseSepolia.domain}</code>
          </span>
          <ArrowRight />
          <span>
            Stellar Testnet <code>domain {TESTNET.stellar.domain}</code>
          </span>
        </div>
      </div>
      <p className="console-disclaimer">
        <span className="dot-badge" /> Testnet only — no real funds. Route Base Sepolia → Stellar Testnet, Standard Transfer
        (finality threshold {TESTNET.minFinalityThreshold}, max fee {TESTNET.maxFee.toString()} subunits). Circle&apos;s attestation
        typically takes 15–19 minutes.
      </p>

      <div className="wallet-bar">
        <div className="mode-switch" role="group" aria-label="Wallet mode">
          <button
            id="mode-demo"
            type="button"
            className={mode === "demo" ? "active" : ""}
            aria-pressed={mode === "demo"}
            onClick={() => switchMode("demo")}
          >
            Demo signer
          </button>
          <button
            id="mode-real"
            type="button"
            className={mode === "real" ? "active" : ""}
            aria-pressed={mode === "real"}
            onClick={() => switchMode("real")}
          >
            Real wallets
          </button>
        </div>
        <p id="mode-note" className="mode-note">
          {modeNote}
        </p>
      </div>

      <div className="wallet-cards">
        <div className={`wallet-card ${evm ? "connected" : ""}`}>
          <span className="wallet-icon evm" aria-hidden="true">
            <WalletIcon />
          </span>
          <div className="wallet-info">
            <span className="wallet-label">EVM wallet · Base Sepolia</span>
            {evm ? (
              <>
                <code className="wallet-address" title={evm.address} id="evm-address">
                  {shortenMiddle(evm.address, 10, 8)}
                </code>
                <span className="wallet-sub">{evm.label}</span>
              </>
            ) : (
              <span className="wallet-sub">
                {mode === "demo" ? "Demo burner key on Base Sepolia (testnet)" : "Injected wallet — MetaMask, Rabby, or similar"}
              </span>
            )}
          </div>
          {evm ? (
            <button id="disconnect-evm" type="button" className="btn btn-small btn-outline" onClick={() => setEvm(null)}>
              Disconnect
            </button>
          ) : (
            <button
              id="connect-evm"
              type="button"
              className="btn btn-small btn-dark"
              onClick={() => void handleConnectEvm()}
              disabled={connectingEvm || demoChecking || demoUnavailable}
            >
              {connectingEvm ? (
                <>
                  <Spinner /> Connecting…
                </>
              ) : (
                "Connect EVM wallet"
              )}
            </button>
          )}
        </div>

        <div className={`wallet-card ${stellar ? "connected" : ""}`}>
          <span className="wallet-icon xlm" aria-hidden="true">
            <WalletIcon />
          </span>
          <div className="wallet-info">
            <span className="wallet-label">Stellar wallet · Stellar Testnet</span>
            {stellar ? (
              <>
                <code className="wallet-address" title={stellar.publicKey} id="stellar-address">
                  {shortenMiddle(stellar.publicKey, 8, 8)}
                </code>
                <span className="wallet-sub">{stellar.label}</span>
              </>
            ) : (
              <span className="wallet-sub">
                {mode === "demo" ? "Demo fee payer key; recipient keys sign trustlines when needed" : "Freighter extension on Stellar Testnet"}
              </span>
            )}
          </div>
          {stellar ? (
            <button id="disconnect-stellar" type="button" className="btn btn-small btn-outline" onClick={() => setStellar(null)}>
              Disconnect
            </button>
          ) : (
            <button
              id="connect-stellar"
              type="button"
              className="btn btn-small btn-dark"
              onClick={() => void handleConnectStellar()}
              disabled={connectingStellar || demoChecking || demoUnavailable}
            >
              {connectingStellar ? (
                <>
                  <Spinner /> Connecting…
                </>
              ) : (
                "Connect Stellar wallet"
              )}
            </button>
          )}
        </div>
      </div>

      {walletError && (
        <div className="notice notice-danger" role="alert">
          <div className="notice-icon">
            <XIcon />
          </div>
          <div className="notice-body">
            <h4>Wallet connection failed</h4>
            <p className="break">{walletError}</p>
          </div>
        </div>
      )}

      <div className="tabs" role="tablist" aria-label="Console workflow">
        <button
          id="tab-send"
          type="button"
          role="tab"
          aria-selected={tab === "send"}
          aria-controls="pane-send"
          className={`tab ${tab === "send" ? "active" : ""}`}
          onClick={() => setTab("send")}
        >
          <ShieldCheck /> Send USDC
        </button>
        <button
          id="tab-rescue"
          type="button"
          role="tab"
          aria-selected={tab === "rescue"}
          aria-controls="pane-rescue"
          className={`tab ${tab === "rescue" ? "active" : ""}`}
          onClick={() => setTab("rescue")}
        >
          <RescueIcon /> Rescue a transfer
        </button>
      </div>

      <div id="pane-send" role="tabpanel" aria-labelledby="tab-send" hidden={tab !== "send"} className="tab-pane">
        <TransferPanel
          evm={evm}
          stellar={stellar}
          defaultRecipient={health?.accounts?.stellarRecipient ?? ""}
          onResume={resumeInRescue}
        />
      </div>
      <div id="pane-rescue" role="tabpanel" aria-labelledby="tab-rescue" hidden={tab !== "rescue"} className="tab-pane">
        <RescuePanel
          mode={mode}
          evm={evm}
          stellar={stellar}
          health={health}
          burnHash={rescueHash}
          onBurnHashChange={setRescueHash}
        />
      </div>
    </div>
  );
}
