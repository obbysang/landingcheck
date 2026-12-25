import { useEffect, useState } from "react";
import {
  AttestationPendingError,
  TESTNET,
  TransferBlockedError,
  baseTxUrl,
  createBaseSepoliaPublicClient,
  createStellarRpcServer,
  formatUsdc,
  runChecks,
  sendTransfer,
  type SendTransferResult,
  type TransferChecks,
  type TransferRequest,
} from "@landingcheck/core";
import type { EvmWallet, StellarWallet } from "../lib/wallets";
import { errorMessage, shortenMiddle } from "../lib/format";
import {
  TRANSFER_STEPS,
  applyTransferStep,
  initialTransferSteps,
  type TransferStepMap,
} from "../lib/steps";
import { CheckList } from "./CheckList";
import { StepTimeline } from "./StepTimeline";
import { ArrowRight, ArrowUpRight, CheckIcon, Spinner, XIcon } from "./Icons";

const FORWARDER = TESTNET.stellar.cctpForwarder;

type Outcome =
  | { kind: "success"; result: SendTransferResult }
  | { kind: "pending"; burnTxHash: string; burnExplorerUrl: string }
  | { kind: "blocked"; message: string }
  | { kind: "error"; message: string };

function buildRequest(args: {
  amount: string;
  forwardRecipient: string;
  mintRecipient: string;
  destinationCaller: string;
  evmAddress?: string;
}): TransferRequest {
  return {
    amount: args.amount.trim(),
    forwardRecipient: args.forwardRecipient.trim(),
    mintRecipient: args.mintRecipient.trim(),
    destinationCaller: args.destinationCaller.trim(),
    evmAddress: args.evmAddress,
  };
}

function requestKey(request: TransferRequest): string {
  return JSON.stringify([
    request.amount,
    request.forwardRecipient,
    request.mintRecipient,
    request.destinationCaller,
    request.evmAddress ?? "",
  ]);
}

export function TransferPanel({
  evm,
  stellar,
  defaultRecipient,
  onResume,
}: {
  evm: EvmWallet | null;
  stellar: StellarWallet | null;
  defaultRecipient: string;
  onResume: (burnTxHash: string) => void;
}) {
  const [amount, setAmount] = useState("1");
  const [forwardRecipient, setForwardRecipient] = useState<string>(defaultRecipient);
  const [mintRecipient, setMintRecipient] = useState<string>(FORWARDER);
  const [destinationCaller, setDestinationCaller] = useState<string>(FORWARDER);

  const [checks, setChecks] = useState<TransferChecks | null>(null);
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [sending, setSending] = useState(false);
  const [steps, setSteps] = useState<TransferStepMap>(initialTransferSteps);
  const [liveBurnHash, setLiveBurnHash] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  // Fill the demo recipient once the demo signer health check answers, but never overwrite typing.
  useEffect(() => {
    if (!defaultRecipient) return;
    setForwardRecipient((current) => (current.trim() === "" ? defaultRecipient : current));
  }, [defaultRecipient]);

  const currentRequest = buildRequest({
    amount,
    forwardRecipient,
    mintRecipient,
    destinationCaller,
    evmAddress: evm?.address,
  });
  const currentKey = requestKey(currentRequest);
  const stale = checks !== null && checkedKey !== currentKey;

  const gateReason = sending
    ? null
    : !evm || !stellar
      ? "Connect both wallets above to enable sending."
      : !checks
        ? "Run the 8 safety checks first."
        : stale
          ? "Inputs changed since the last check — run the checks again."
          : !checks.passed
            ? "Blocked by the safety gate — fix the failed checks. Nothing can be signed or broadcast."
            : checking
              ? "Waiting for the checks to finish…"
              : null;

  const canSend = !sending && !checking && checks?.passed === true && checkedKey === currentKey && !!evm && !!stellar;
  const fieldsDisabled = sending || checking;

  async function handleCheck() {
    if (sending || checking) return;
    const request = buildRequest({
      amount,
      forwardRecipient,
      mintRecipient,
      destinationCaller,
      evmAddress: evm?.address,
    });
    setChecking(true);
    setCheckError(null);
    setOutcome(null);
    setLiveBurnHash(null);
    setSteps(initialTransferSteps());
    try {
      const client = createBaseSepoliaPublicClient();
      const result = await runChecks(request, { client, horizonUrl: TESTNET.stellar.horizonUrl });
      setChecks(result);
      setCheckedKey(requestKey(request));
    } catch (error) {
      setCheckError(errorMessage(error));
    } finally {
      setChecking(false);
    }
  }

  async function handleSend() {
    if (!canSend || !evm || !stellar) return;
    const request = buildRequest({
      amount,
      forwardRecipient,
      mintRecipient,
      destinationCaller,
      evmAddress: evm.address,
    });
    setSending(true);
    setOutcome(null);
    setSteps(initialTransferSteps());
    setLiveBurnHash(null);
    try {
      const client = createBaseSepoliaPublicClient();
      const server = createStellarRpcServer();
      const result = await sendTransfer({
        request,
        evm: { client, sender: evm },
        stellar: { server, signer: stellar },
        horizonUrl: TESTNET.stellar.horizonUrl,
        iris: {
          baseUrl: TESTNET.irisApiUrl,
          // Circle recommends moderate polling; the wait is typically 15–19 minutes.
          intervalMs: 10_000,
          timeoutMs: 40 * 60_000,
        },
        onProgress: (event) => {
          if (event.type === "checks") {
            setChecks(event.checks);
            return;
          }
          setSteps((previous) => applyTransferStep(previous, event));
          if (event.step === "burn" && event.hash && (event.status === "waiting" || event.status === "success")) {
            setLiveBurnHash(event.hash);
          }
        },
      });
      setOutcome({ kind: "success", result });
    } catch (error) {
      if (error instanceof TransferBlockedError) {
        setChecks(error.checks);
        setOutcome({
          kind: "blocked",
          message: `Blocked before signing — ${error.checks.failures.length} check(s) failed. Nothing was signed or broadcast.`,
        });
      } else if (error instanceof AttestationPendingError) {
        setLiveBurnHash(error.burnTxHash);
        setOutcome({
          kind: "pending",
          burnTxHash: error.burnTxHash,
          burnExplorerUrl: error.burnExplorerUrl,
        });
      } else {
        setOutcome({ kind: "error", message: errorMessage(error) });
      }
    } finally {
      setSending(false);
    }
  }

  const waitingOnAttestation =
    sending && liveBurnHash !== null && steps.burn.status === "success" && steps.attestation.status === "waiting";

  return (
    <div className="panel-grid">
      <div className="panel-col">
        <div className="transfer-form">
          <div className="field">
            <label htmlFor="amount">Amount</label>
            <div className="input-wrap">
              <input
                id="amount"
                className="input mono"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                disabled={fieldsDisabled}
                placeholder="1"
                spellCheck={false}
                autoComplete="off"
              />
              <span className="input-suffix">USDC</span>
            </div>
            <p className="field-help">6-decimal USDC on Base Sepolia; arrives as 7-decimal USDC on Stellar.</p>
          </div>

          <div className="field">
            <label htmlFor="forward-recipient">
              Stellar recipient <span className="label-tag">forwardRecipient</span>
            </label>
            <input
              id="forward-recipient"
              className="input mono"
              value={forwardRecipient}
              onChange={(event) => setForwardRecipient(event.target.value)}
              disabled={fieldsDisabled}
              placeholder="G…, M… or C… Stellar address"
              spellCheck={false}
              autoComplete="off"
            />
            <p className="field-help">
              The final recipient. It goes into the CctpForwarder hook data — never into mintRecipient.
            </p>
          </div>

          <div className="field">
            <div className="label-row">
              <label htmlFor="mint-recipient">
                Mint recipient <span className="label-tag">on Stellar</span>
              </label>
              {(mintRecipient !== FORWARDER || destinationCaller !== FORWARDER) && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setMintRecipient(FORWARDER);
                    setDestinationCaller(FORWARDER);
                  }}
                  disabled={fieldsDisabled}
                >
                  Reset both to CctpForwarder
                </button>
              )}
            </div>
            <input
              id="mint-recipient"
              className={`input mono ${mintRecipient.trim() !== FORWARDER ? "input-edited" : ""}`}
              value={mintRecipient}
              onChange={(event) => setMintRecipient(event.target.value)}
              disabled={fieldsDisabled}
              spellCheck={false}
              autoComplete="off"
            />
            <p className="field-help">
              Pre-filled with <code>CctpForwarder</code>. Edit it to a different address to watch the gate block the transfer.
            </p>
          </div>

          <div className="field">
            <label htmlFor="destination-caller">
              Destination caller <span className="label-tag">on Stellar</span>
            </label>
            <input
              id="destination-caller"
              className={`input mono ${destinationCaller.trim() !== FORWARDER ? "input-edited" : ""}`}
              value={destinationCaller}
              onChange={(event) => setDestinationCaller(event.target.value)}
              disabled={fieldsDisabled}
              spellCheck={false}
              autoComplete="off"
            />
            <p className="field-help">
              Also pre-filled with <code>CctpForwarder</code>. Any other value means the forwarder cannot complete the mint.
            </p>
          </div>

          <div className="form-actions">
            <button
              id="run-checks"
              type="button"
              className="btn btn-dark"
              onClick={() => void handleCheck()}
              disabled={checking || sending}
            >
              {checking ? (
                <>
                  <Spinner /> Running checks…
                </>
              ) : (
                "Run 8 safety checks"
              )}
            </button>
            <button
              id="send-transfer"
              type="button"
              className="btn btn-primary"
              onClick={() => void handleSend()}
              disabled={!canSend}
              aria-describedby="gate-note"
            >
              {sending ? (
                <>
                  <Spinner /> Sending…
                </>
              ) : (
                <>
                  Approve &amp; burn <ArrowRight />
                </>
              )}
            </button>
          </div>
          <p id="gate-note" className={`gate-note ${gateReason ? "" : "ready"}`}>
            {gateReason ? (
              gateReason
            ) : (
              <>
                <CheckIcon /> Gate open. Approve (if needed), burn with the forwarder hook, wait for Circle, then mint on Stellar.
              </>
            )}
          </p>

          {checkError && (
            <div className="notice notice-danger" role="alert">
              <div className="notice-icon">
                <XIcon />
              </div>
              <div className="notice-body">
                <h4>Checks could not run</h4>
                <p>{checkError}</p>
              </div>
            </div>
          )}

          {waitingOnAttestation && liveBurnHash && (
            <div className="wait-hint" role="status">
              <p>
                <b>Burn confirmed. Waiting on Circle.</b> Standard Transfers from Base Sepolia typically take 15–19 minutes.
                Keep this tab open, or hand the burn hash to Rescue and finish later.
              </p>
              <button type="button" className="btn btn-small btn-outline" onClick={() => onResume(liveBurnHash)}>
                Use burn hash in Rescue <ArrowRight />
              </button>
            </div>
          )}

          {outcome?.kind === "success" && (
            <div className="notice notice-ok" role="status">
              <div className="notice-icon">
                <CheckIcon />
              </div>
              <div className="notice-body">
                <h4>Transfer landed on Stellar Testnet</h4>
                <p>
                  <strong>{formatUsdc(outcome.result.checks.normalized!.amount6)} USDC</strong> forwarded to{" "}
                  <code title={outcome.result.checks.normalized!.forwardRecipient}>
                    {shortenMiddle(outcome.result.checks.normalized!.forwardRecipient, 8, 6)}
                  </code>
                  . Stellar mint_and_forward transaction confirmed and the destination nonce is consumed.
                </p>
                <div className="tx-row">
                  {outcome.result.approveTxHash && (
                    <a className="tx-chip" href={baseTxUrl(outcome.result.approveTxHash)} target="_blank" rel="noopener noreferrer">
                      Approve tx <ArrowUpRight />
                    </a>
                  )}
                  <a className="tx-chip" href={outcome.result.burnExplorerUrl} target="_blank" rel="noopener noreferrer">
                    Burn tx (Base Sepolia) <ArrowUpRight />
                  </a>
                  <a className="tx-chip" href={outcome.result.mintExplorerUrl} target="_blank" rel="noopener noreferrer">
                    Mint tx (Stellar) <ArrowUpRight />
                  </a>
                </div>
              </div>
            </div>
          )}

          {outcome?.kind === "pending" && (
            <div className="notice notice-warn" role="status">
              <div className="notice-icon">
                <span className="pulse-dot" aria-hidden="true" />
              </div>
              <div className="notice-body">
                <h4>Burn confirmed — Circle attestation still pending</h4>
                <p>
                  Your USDC is safe in the burn. Do not send another transfer. When the attestation is ready, Rescue completes
                  the mint on Stellar using this burn hash.
                </p>
                <div className="tx-row">
                  <a className="tx-chip" href={outcome.burnExplorerUrl} target="_blank" rel="noopener noreferrer">
                    Burn tx <ArrowUpRight />
                  </a>
                  <button type="button" className="btn btn-small btn-primary" onClick={() => onResume(outcome.burnTxHash)}>
                    Resume in Rescue <ArrowRight />
                  </button>
                </div>
              </div>
            </div>
          )}

          {outcome?.kind === "blocked" && (
            <div className="notice notice-danger" role="alert">
              <div className="notice-icon">
                <XIcon />
              </div>
              <div className="notice-body">
                <h4>Blocked before signing</h4>
                <p>{outcome.message}</p>
              </div>
            </div>
          )}

          {outcome?.kind === "error" && (
            <div className="notice notice-danger" role="alert">
              <div className="notice-icon">
                <XIcon />
              </div>
              <div className="notice-body">
                <h4>The transfer did not complete</h4>
                <p className="break">{outcome.message}</p>
                {liveBurnHash && (
                  <>
                    <p>If a burn was already confirmed, do not burn again. Resume from the burn hash instead.</p>
                    <div className="tx-row">
                      <a className="tx-chip" href={baseTxUrl(liveBurnHash)} target="_blank" rel="noopener noreferrer">
                        Burn tx <ArrowUpRight />
                      </a>
                      <button type="button" className="btn btn-small btn-primary" onClick={() => onResume(liveBurnHash)}>
                        Open Rescue with burn hash <ArrowRight />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="panel-col panel-col-results">
        <CheckList checks={checks} running={checking || (sending && checks === null)} />
        <StepTimeline title="Transfer progress" steps={TRANSFER_STEPS} state={steps} />
      </div>
    </div>
  );
}
