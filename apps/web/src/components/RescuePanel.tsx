import { useState } from "react";
import {
  TESTNET,
  approveAndBurn,
  baseTxUrl,
  createBaseSepoliaPublicClient,
  createStellarRpcServer,
  fetchStellarAccount,
  inspectRescue,
  isEvmTxHash,
  parseUsdcAmount,
  rescueTransfer,
  stellarTxUrl,
  type RescueReport,
  type RescueResult,
  type StellarSigner,
} from "@landingcheck/core";
import type { DemoHealth } from "../lib/demoApi";
import { demoAccountFor, type EvmWallet, type StellarWallet, type WalletMode } from "../lib/wallets";
import { errorMessage } from "../lib/format";
import {
  RESCUE_STATUS,
  RESCUE_STEPS,
  applyRescueProgress,
  initialRescueSteps,
  type RescueStepMap,
} from "../lib/steps";
import { StepTimeline } from "./StepTimeline";
import { ArrowRight, ArrowUpRight, CheckIcon, Spinner, XIcon } from "./Icons";

interface StuckResult {
  burnTxHash: string;
  approveTxHash?: string;
  recipient: string;
  amount: string;
}

function markFailed(steps: RescueStepMap, message: string): RescueStepMap {
  for (const meta of RESCUE_STEPS) {
    const view = steps[meta.id];
    if (view.status === "active" || view.status === "waiting") {
      return { ...steps, [meta.id]: { ...view, status: "error", detail: message } };
    }
  }
  return { ...steps, inspect: { ...steps.inspect, status: "error", detail: message } };
}

export function RescuePanel({
  mode,
  evm,
  stellar,
  health,
  burnHash,
  onBurnHashChange,
}: {
  mode: WalletMode;
  evm: EvmWallet | null;
  stellar: StellarWallet | null;
  health: DemoHealth | null;
  burnHash: string;
  onBurnHashChange: (value: string) => void;
}) {
  const [running, setRunning] = useState<"inspect" | "rescue" | null>(null);
  const [report, setReport] = useState<RescueReport | RescueResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [steps, setSteps] = useState<RescueStepMap>(initialRescueSteps);

  const [stuckAmount, setStuckAmount] = useState("1");
  const [stuckBusy, setStuckBusy] = useState(false);
  const [stuckError, setStuckError] = useState<string | null>(null);
  const [stuckResult, setStuckResult] = useState<StuckResult | null>(null);

  const trimmedHash = burnHash.trim();
  const hashValid = isEvmTxHash(trimmedHash);
  const hasDemoAccounts = mode === "demo" && health?.demoSignerEnabled === true && Boolean(health.accounts);
  const canInspect = hashValid && running === null;
  const canRescue = hashValid && !!stellar && running === null;
  const canCreateStuck = hasDemoAccounts && !!evm && !stuckBusy && running === null;

  let rescueGate: string | null = null;
  if (running !== null) rescueGate = null;
  else if (!hashValid) rescueGate = "Paste a Base Sepolia burn transaction hash (0x + 64 hex characters). Inspect works without a wallet.";
  else if (!stellar) rescueGate = "Connect a Stellar wallet to run rescue. Inspect state works without one.";
  else rescueGate = "Rescue only acts on the burn hash above. It never burns again.";

  function rescueBase(hash: string) {
    return {
      burnTxHash: hash,
      evmClient: createBaseSepoliaPublicClient(),
      stellarServer: createStellarRpcServer(),
      irisBaseUrl: TESTNET.irisApiUrl,
      horizonUrl: TESTNET.stellar.horizonUrl,
    };
  }

  async function handleInspect() {
    const hash = trimmedHash;
    if (!isEvmTxHash(hash) || running !== null) return;
    setRunning("inspect");
    setError(null);
    setReport(null);
    setSteps({
      ...initialRescueSteps(),
      inspect: {
        status: "active",
        detail: "Reading the burn receipt on Base Sepolia, Circle Iris, and Stellar Testnet…",
        chain: "base-sepolia",
      },
    });
    try {
      const result = await inspectRescue(rescueBase(hash));
      setReport(result);
      setSteps((previous) => ({
        ...previous,
        inspect: {
          status: result.status === "unrecoverable" ? "error" : result.status === "completed" ? "success" : "info",
          detail: result.reason,
          hash,
          explorerUrl: result.burnExplorerUrl,
          chain: "base-sepolia",
        },
      }));
    } catch (caught) {
      const message = errorMessage(caught);
      setError(message);
      setSteps((previous) => markFailed(previous, message));
    } finally {
      setRunning(null);
    }
  }

  async function handleRunRescue(hashOverride?: string) {
    const hash = (hashOverride ?? trimmedHash).trim();
    if (!isEvmTxHash(hash) || running !== null) return;
    if (!stellar) {
      setError("Connect a Stellar wallet first: it pays the Stellar fee and signs mint_and_forward.");
      return;
    }
    if (hash !== burnHash) onBurnHashChange(hash);
    setRunning("rescue");
    setError(null);
    setReport(null);
    setSteps({
      ...initialRescueSteps(),
      inspect: {
        status: "active",
        detail: "Inspecting burn on Base Sepolia, Circle Iris, and Stellar Testnet…",
        chain: "base-sepolia",
      },
    });
    try {
      const base = rescueBase(hash);

      // Pre-inspect only to learn which recipient account (if any) must sign the trustline.
      let recipientSigner: StellarSigner | undefined;
      let pre: RescueReport | null = null;
      try {
        pre = await inspectRescue(base);
      } catch {
        // Let rescueTransfer surface the read failure through its own inspect step.
      }
      if (pre && pre.hasTrustline === false && pre.recipientAccount) {
        if (mode === "demo") {
          recipientSigner = demoAccountFor(health, pre.recipientAccount);
        } else if (stellar.publicKey === pre.recipientAccount) {
          recipientSigner = stellar;
        }
      }

      const result = await rescueTransfer({
        ...base,
        stellarSigner: stellar,
        recipientSigner,
        autoTrustline: true,
        pollIntervalMs: 10_000,
        pollTimeoutMs: 40 * 60_000,
        onProgress: (event) => {
          setSteps((previous) => applyRescueProgress(previous, event));
        },
      });
      setReport(result);
    } catch (caught) {
      const message = errorMessage(caught);
      setError(message);
      setSteps((previous) => markFailed(previous, message));
    } finally {
      setRunning(null);
    }
  }

  async function handleCreateStuck() {
    if (!evm || !hasDemoAccounts || !health?.accounts || stuckBusy || running !== null) return;
    const stuckRecipient = health.accounts.stellarStuckRecipient;
    setStuckBusy(true);
    setStuckError(null);
    setStuckResult(null);
    try {
      const amount6 = parseUsdcAmount(stuckAmount.trim());
      if (amount6 <= 0n) throw new Error("Amount must be greater than 0 USDC.");
      const info = await fetchStellarAccount(stuckRecipient, TESTNET.stellar.horizonUrl);
      if (info.usdcTrustline) {
        throw new Error(
          `Refusing: ${stuckRecipient} already has a testnet USDC trustline, so a burn to it would not be stuck. Rescue the earlier burn instead.`,
        );
      }
      if (!info.exists) {
        throw new Error(`${stuckRecipient} does not exist on Stellar Testnet. Fund it with Friendbot first.`);
      }
      const client = createBaseSepoliaPublicClient();
      // Deliberately low-level: bypasses the gate to produce a valid-but-stuck burn for the rescue demo.
      const burn = await approveAndBurn({
        client,
        sender: evm,
        params: { amount6, forwardRecipient: stuckRecipient },
      });
      const result: StuckResult = {
        burnTxHash: burn.burnTxHash,
        approveTxHash: burn.approveTxHash,
        recipient: stuckRecipient,
        amount: stuckAmount.trim(),
      };
      setStuckResult(result);
      setReport(null);
      setError(null);
      setSteps(initialRescueSteps());
      onBurnHashChange(burn.burnTxHash);
    } catch (caught) {
      setStuckError(errorMessage(caught));
    } finally {
      setStuckBusy(false);
    }
  }

  const meta = report ? RESCUE_STATUS[report.status] : null;
  const detailed = report as RescueResult | null;

  return (
    <div className="rescue-wrap">
      <div className="rescue-intro">
        <p className="eyebrow">Rescue desk</p>
        <h3>Finish a transfer that got stuck — without burning again.</h3>
        <p className="rescue-lede">
          Paste the Base Sepolia burn hash. LandingCheck reports the real state of the transfer, adds a missing USDC trustline
          with the recipient&apos;s own signature, waits for Circle&apos;s attestation, then calls{" "}
          <code>mint_and_forward</code> and verifies the destination nonce is consumed.
        </p>
      </div>

      <div className="rescue-controls">
        <div className="field">
          <label htmlFor="burn-hash">
            Burn transaction hash <span className="label-tag">Base Sepolia</span>
          </label>
          <input
            id="burn-hash"
            className="input mono"
            value={burnHash}
            onChange={(event) => onBurnHashChange(event.target.value)}
            placeholder="0x…"
            spellCheck={false}
            autoComplete="off"
            disabled={running !== null || stuckBusy}
          />
          <p className="field-help">
            Any burn from this app, the CLI (<code>pnpm cli burn-stuck</code>), or the demo helper below. Read-only until you press
            Run rescue.
          </p>
        </div>
        <div className="rescue-buttons">
          <button
            id="inspect-rescue"
            type="button"
            className="btn btn-dark"
            onClick={() => void handleInspect()}
            disabled={!canInspect}
          >
            {running === "inspect" ? (
              <>
                <Spinner /> Inspecting…
              </>
            ) : (
              "Inspect state"
            )}
          </button>
          <button
            id="run-rescue"
            type="button"
            className="btn btn-primary"
            onClick={() => void handleRunRescue()}
            disabled={!canRescue}
          >
            {running === "rescue" ? (
              <>
                <Spinner /> Rescuing…
              </>
            ) : (
              <>
                Run rescue <ArrowRight />
              </>
            )}
          </button>
        </div>
        <p className={`gate-note ${rescueGate && !running ? "" : "ready"}`}>{rescueGate ?? "Rescue is running against the burn hash above."}</p>
      </div>

      {error && (
        <div className="notice notice-danger" role="alert">
          <div className="notice-icon">
            <XIcon />
          </div>
          <div className="notice-body">
            <h4>Rescue error</h4>
            <p className="break">{error}</p>
          </div>
        </div>
      )}

      {report && meta && (
        <section className="report-card" aria-live="polite" aria-label="Rescue report">
          <header className="report-head">
            <div>
              <p className="eyebrow">Inspection report</p>
              <h4>{meta.blurb}</h4>
            </div>
            <span id="rescue-status" data-status={report.status} className={`status-badge ${meta.tone}`}>
              {meta.label}
            </span>
          </header>
          <p className="report-reason">
            <strong>State:</strong> {report.reason}
          </p>
          {report.fix && (
            <p className="report-fix">
              <strong>Next step:</strong> {report.fix}
            </p>
          )}

          <dl className="stat-grid">
            <div>
              <dt>Amount</dt>
              <dd>{report.amountLabel ?? "—"}</dd>
            </div>
            <div>
              <dt>Recipient</dt>
              <dd className="mono break">{report.forwardRecipient ?? "—"}</dd>
            </div>
            <div>
              <dt>Circle attestation</dt>
              <dd>{report.attestationReady ? "Complete" : report.irisStatus ?? "Not checked"}</dd>
            </div>
            <div>
              <dt>Destination nonce used</dt>
              <dd>{report.nonceUsed === null ? "Unknown" : report.nonceUsed ? "Yes" : "No"}</dd>
            </div>
            <div>
              <dt>Recipient trustline</dt>
              <dd>{report.hasTrustline === null ? "Not required / unknown" : report.hasTrustline ? "Present" : "Missing"}</dd>
            </div>
            {detailed?.balanceBefore !== undefined && (
              <div>
                <dt>Recipient USDC balance</dt>
                <dd>
                  {detailed.balanceBefore ?? "unavailable"} → {detailed.balanceAfter ?? "unavailable"}
                </dd>
              </div>
            )}
          </dl>

          <div className="tx-row">
            <a className="tx-chip" href={report.burnExplorerUrl} target="_blank" rel="noopener noreferrer">
              Burn tx <ArrowUpRight />
            </a>
            {detailed?.trustlineTxHash && (
              <a className="tx-chip" href={stellarTxUrl(detailed.trustlineTxHash)} target="_blank" rel="noopener noreferrer">
                Trustline tx (Stellar) <ArrowUpRight />
              </a>
            )}
            {detailed?.mintTxHash && (
              <a className="tx-chip" href={stellarTxUrl(detailed.mintTxHash)} target="_blank" rel="noopener noreferrer">
                Mint tx (Stellar) <ArrowUpRight />
              </a>
            )}
            {!detailed?.mintTxHash && report.destinationMintTxHash && (
              <a className="tx-chip" href={stellarTxUrl(report.destinationMintTxHash)} target="_blank" rel="noopener noreferrer">
                Circle-reported destination mint <ArrowUpRight />
              </a>
            )}
          </div>

          <details className="report-details" open>
            <summary>On-chain findings ({report.details.length})</summary>
            <ul>
              {report.details.map((detail, index) => (
                <li key={index}>{detail}</li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <div className="rescue-grid">
        <div className="panel-col">
          <StepTimeline title="Rescue progress" steps={RESCUE_STEPS} state={steps} />
        </div>
        <div className="panel-col">
          <section className="stuck-box" aria-label="Demo: create a stuck transfer">
            <header className="panel-head">
              <div>
                <p className="eyebrow">Demo helper</p>
                <h3>Create a stuck transfer to rescue</h3>
              </div>
              <span className="demo-tag">Demo mode only</span>
            </header>
            <p className="stuck-copy">
              Deliberately skips the pre-sign gate and makes a <em>valid</em> burn: mintRecipient and destinationCaller are still
              CctpForwarder, but the hook forwards to a Stellar account that exists and has no USDC trustline. That is precisely a
              transfer Rescue can fix.
            </p>
            {mode !== "demo" ? (
              <p className="stuck-hint">
                Switch to <b>Demo signer</b> above to use this helper. With real wallets you can still paste any burn hash from the
                CLI or another run.
              </p>
            ) : (
              <>
                <div className="stuck-controls">
                  <div className="input-wrap input-wrap-sm">
                    <label className="sr-only" htmlFor="stuck-amount">
                      Stuck burn amount (USDC)
                    </label>
                    <input
                      id="stuck-amount"
                      className="input mono"
                      inputMode="decimal"
                      value={stuckAmount}
                      onChange={(event) => setStuckAmount(event.target.value)}
                      disabled={stuckBusy || running !== null}
                      spellCheck={false}
                      autoComplete="off"
                    />
                    <span className="input-suffix">USDC</span>
                  </div>
                  <button
                    id="create-stuck"
                    type="button"
                    className="btn btn-dark"
                    onClick={() => void handleCreateStuck()}
                    disabled={!canCreateStuck}
                  >
                    {stuckBusy ? (
                      <>
                        <Spinner /> Creating stuck burn…
                      </>
                    ) : (
                      "Create stuck burn (demo)"
                    )}
                  </button>
                </div>
                {mode === "demo" && !evm && (
                  <p className="stuck-hint">Connect the demo EVM wallet above to create a stuck burn.</p>
                )}
                {mode === "demo" && !health?.accounts && (
                  <p className="stuck-hint">The local demo signer is not available, so there is no stuck recipient to target.</p>
                )}
                {stuckError && (
                  <div className="notice notice-danger" role="alert">
                    <div className="notice-icon">
                      <XIcon />
                    </div>
                    <div className="notice-body">
                      <h4>Could not create the stuck burn</h4>
                      <p className="break">{stuckError}</p>
                    </div>
                  </div>
                )}
                {stuckResult && (
                  <div className="notice notice-warn" role="status">
                    <div className="notice-icon">
                      <span className="pulse-dot" aria-hidden="true" />
                    </div>
                    <div className="notice-body">
                      <h4>Stuck burn confirmed on Base Sepolia</h4>
                      <p>
                        {stuckResult.amount} USDC burned, but the recipient{" "}
                        <code title={stuckResult.recipient}>{stuckResult.recipient.slice(0, 8)}…</code> has no USDC trustline, so
                        the mint cannot land yet. The burn hash is filled in above — nothing was minted.
                      </p>
                      <div className="tx-row">
                        {stuckResult.approveTxHash && (
                          <a className="tx-chip" href={baseTxUrl(stuckResult.approveTxHash)} target="_blank" rel="noopener noreferrer">
                            Approve tx <ArrowUpRight />
                          </a>
                        )}
                        <a className="tx-chip" href={baseTxUrl(stuckResult.burnTxHash)} target="_blank" rel="noopener noreferrer">
                          Burn tx <ArrowUpRight />
                        </a>
                        <button
                          type="button"
                          className="btn btn-small btn-primary"
                          onClick={() => void handleRunRescue(stuckResult.burnTxHash)}
                          disabled={!stellar || running !== null}
                        >
                          Run rescue now <ArrowRight />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="rescue-legend" aria-label="Rescue states">
            <header className="panel-head">
              <div>
                <p className="eyebrow">What rescue can report</p>
                <h3>Honest states, no guessing</h3>
              </div>
            </header>
            <ul>
              {(Object.keys(RESCUE_STATUS) as Array<keyof typeof RESCUE_STATUS>).map((key) => {
                const item = RESCUE_STATUS[key];
                return (
                  <li key={key}>
                    <span className={`status-badge small ${item.tone}`}>{item.label}</span>
                    <span>{item.blurb}</span>
                  </li>
                );
              })}
            </ul>
            <p className="rescue-legend-foot">
              <CheckIcon /> Completion is only reported after the Stellar transaction succeeds and{" "}
              <code>MessageTransmitter.is_nonce_used</code> returns true.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
