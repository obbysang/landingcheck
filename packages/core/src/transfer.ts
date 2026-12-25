import { TESTNET, baseTxUrl, stellarTxUrl } from "./config.js";
import { runChecks, type CheckDeps, type TransferChecks, type TransferRequest } from "./check.js";
import {
  approveAndBurn,
  type BaseSepoliaPublicClient,
  type EvmProgressEvent,
  type EvmTxSender,
} from "./evm.js";
import { parseCctpMessage } from "./message.js";
import { pollAttestation, type AttestationPending, type IrisRequest } from "./iris.js";
import {
  mintAndForward,
  readNonceUsed,
  type StellarRpcServer,
  type StellarSigner,
} from "./stellar.js";
import type { Hash, Hex } from "viem";

export type TransferStepId = "check" | "approve" | "burn" | "attestation" | "mint" | "complete";
export type TransferStepStatus = "pending" | "active" | "waiting" | "success" | "error" | "blocked";

export interface StepEvent {
  type: "step";
  step: TransferStepId;
  status: TransferStepStatus;
  detail: string;
  hash?: string;
  explorerUrl?: string;
  /** Whether the hash belongs to Base Sepolia (EVM) or Stellar. */
  chain?: "base-sepolia" | "stellar" | "circle";
}

export interface ChecksEvent {
  type: "checks";
  checks: TransferChecks;
}

export type TransferProgress = ChecksEvent | StepEvent;

export class TransferBlockedError extends Error {
  readonly checks: TransferChecks;
  constructor(checks: TransferChecks) {
    const summary = checks.failures.map((f) => `${f.label}: ${f.detail} Fix: ${f.fix}`).join(" | ");
    super(`Transfer blocked before signing. ${checks.failures.length} check(s) failed. ${summary}`);
    this.name = "TransferBlockedError";
    this.checks = checks;
  }
}

export class AttestationPendingError extends Error {
  readonly burnTxHash: Hash;
  readonly messageHex: Hex;
  readonly pending: AttestationPending;
  readonly checks: TransferChecks;
  readonly burnExplorerUrl: string;
  constructor(args: {
    burnTxHash: Hash;
    messageHex: Hex;
    pending: AttestationPending;
    checks: TransferChecks;
  }) {
    super(
      `Burn ${args.burnTxHash} is confirmed but Circle's attestation is still pending (${args.pending.reason}). Do not burn again; run rescue with this burn hash to keep waiting and complete the mint.`,
    );
    this.name = "AttestationPendingError";
    this.burnTxHash = args.burnTxHash;
    this.messageHex = args.messageHex;
    this.pending = args.pending;
    this.checks = args.checks;
    this.burnExplorerUrl = baseTxUrl(args.burnTxHash);
  }
}

export interface SendTransferArgs {
  request: TransferRequest;
  evm: { client: BaseSepoliaPublicClient; sender: EvmTxSender };
  stellar: { server: StellarRpcServer; signer: StellarSigner };
  horizonUrl?: string;
  horizonFetchImpl?: typeof fetch;
  iris?: Omit<IrisRequest, "transactionHash" | "sourceDomain"> & {
    intervalMs?: number;
    timeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  };
  onProgress?: (event: TransferProgress) => void;
}

export interface SendTransferResult {
  checks: TransferChecks;
  approveTxHash?: Hash;
  burnTxHash: Hash;
  burnExplorerUrl: string;
  messageHex: Hex;
  attestationHex: Hex;
  mintTxHash: string;
  mintExplorerUrl: string;
  destinationMintTxHash?: string;
}

const sleepDefault = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Full gated transfer: check → approve (if needed) → burn on Base Sepolia →
 * wait for attestation → mint_and_forward on Stellar → verify nonce consumed.
 *
 * Nothing is signed or broadcast unless runChecks() passes.
 */
export async function sendTransfer(args: SendTransferArgs): Promise<SendTransferResult> {
  const { request, evm, stellar, onProgress } = args;
  const emit = (event: TransferProgress) => onProgress?.(event);

  emit({ type: "step", step: "check", status: "active", detail: "Running pre-sign safety checks…" });
  const checkDeps: CheckDeps = {
    client: evm.client,
    horizonUrl: args.horizonUrl,
    fetchImpl: args.horizonFetchImpl,
  };
  const checks = await runChecks(request, checkDeps);
  emit({ type: "checks", checks });
  if (!checks.passed || !checks.normalized) {
    emit({
      type: "step",
      step: "check",
      status: "blocked",
      detail: `Blocked: ${checks.failures.length} check(s) failed. Nothing was signed or broadcast.`,
    });
    throw new TransferBlockedError(checks);
  }
  emit({ type: "step", step: "check", status: "success", detail: "All 8 safety checks passed." });

  emit({
    type: "step",
    step: "approve",
    status: "active",
    detail: "Checking USDC allowance on Base Sepolia…",
    chain: "base-sepolia",
  });

  let approveHashEmitted: string | undefined;
  const onEvm = (event: EvmProgressEvent) => {
    switch (event.type) {
      case "checking_allowance":
        emit({ type: "step", step: "approve", status: "active", detail: event.detail, chain: "base-sepolia" });
        break;
      case "approving":
        if (event.hash) {
          if (approveHashEmitted !== event.hash) {
            approveHashEmitted = event.hash;
            emit({
              type: "step",
              step: "approve",
              status: "waiting",
              detail: event.detail,
              hash: event.hash,
              explorerUrl: baseTxUrl(event.hash),
              chain: "base-sepolia",
            });
          }
        } else {
          emit({ type: "step", step: "approve", status: "active", detail: event.detail, chain: "base-sepolia" });
        }
        break;
      case "approval_confirmed":
        emit({
          type: "step",
          step: "approve",
          status: "success",
          detail: event.detail,
          hash: event.hash,
          explorerUrl: baseTxUrl(event.hash),
          chain: "base-sepolia",
        });
        break;
      case "burning":
        emit({
          type: "step",
          step: "burn",
          status: event.hash ? "waiting" : "active",
          detail: event.detail,
          hash: event.hash,
          explorerUrl: event.hash ? baseTxUrl(event.hash) : undefined,
          chain: "base-sepolia",
        });
        break;
      case "burn_confirmed":
        emit({
          type: "step",
          step: "burn",
          status: "success",
          detail: event.detail,
          hash: event.hash,
          explorerUrl: baseTxUrl(event.hash),
          chain: "base-sepolia",
        });
        break;
    }
  };

  const burn = await approveAndBurn({
    client: evm.client,
    sender: evm.sender,
    params: {
      amount6: checks.normalized.amount6,
      forwardRecipient: checks.normalized.forwardRecipient,
      maxFee: TESTNET.maxFee,
      minFinalityThreshold: TESTNET.minFinalityThreshold,
    },
    onProgress: onEvm,
  });

  if (burn.approveTxHash && !approveHashEmitted) {
    emit({
      type: "step",
      step: "approve",
      status: "success",
      detail: "USDC approval confirmed.",
      hash: burn.approveTxHash,
      explorerUrl: baseTxUrl(burn.approveTxHash),
      chain: "base-sepolia",
    });
  }

  emit({
    type: "step",
    step: "attestation",
    status: "waiting",
    detail:
      "Waiting for Circle's attestation. Base Sepolia Standard Transfers usually take 15–19 minutes; you can leave this page open.",
    chain: "circle",
  });

  const attestation = await pollAttestation({
    sourceDomain: TESTNET.baseSepolia.domain,
    transactionHash: burn.burnTxHash,
    baseUrl: args.iris?.baseUrl,
    fetchImpl: args.iris?.fetchImpl,
    intervalMs: args.iris?.intervalMs,
    timeoutMs: args.iris?.timeoutMs,
    sleep: args.iris?.sleep,
    onUpdate: (update) => {
      emit({
        type: "step",
        step: "attestation",
        status: "waiting",
        detail: `${update.reason} Poll attempt ${update.attempts}${update.nextPollMs ? `; next check in ${Math.round(update.nextPollMs / 1000)}s.` : "."}`,
        chain: "circle",
      });
    },
  });

  if (attestation.status !== "complete") {
    emit({
      type: "step",
      step: "attestation",
      status: "waiting",
      detail: `${attestation.reason} The burn is safe; resume with Rescue using burn hash ${burn.burnTxHash}.`,
      chain: "circle",
    });
    throw new AttestationPendingError({
      burnTxHash: burn.burnTxHash,
      messageHex: burn.messageHex,
      pending: attestation,
      checks,
    });
  }

  emit({
    type: "step",
    step: "attestation",
    status: "success",
    detail: "Circle attestation received. Ready to call CctpForwarder.mint_and_forward on Stellar.",
    chain: "circle",
  });
  emit({
    type: "step",
    step: "mint",
    status: "active",
    detail: "Building Stellar mint_and_forward transaction…",
    chain: "stellar",
  });

  let mintTxHash: string;
  try {
    const minted = await mintAndForward({
      server: stellar.server,
      signer: stellar.signer,
      messageHex: attestation.messageHex,
      attestationHex: attestation.attestationHex,
      onProgress: (detail) => {
        emit({
          type: "step",
          step: "mint",
          status: "active",
          detail,
          chain: "stellar",
        });
      },
    });
    mintTxHash = minted.hash;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    emit({
      type: "step",
      step: "mint",
      status: "error",
      detail: `mint_and_forward failed: ${message}`,
      chain: "stellar",
    });
    throw new Error(
      `Burn ${burn.burnTxHash} is confirmed and attested, but mint_and_forward failed: ${message}. Do not burn again; run rescue("${burn.burnTxHash}") to retry the mint.`,
    );
  }

  const mintExplorerUrl = stellarTxUrl(mintTxHash);
  emit({
    type: "step",
    step: "mint",
    status: "success",
    detail: `mint_and_forward confirmed on Stellar Testnet.`,
    hash: mintTxHash,
    explorerUrl: mintExplorerUrl,
    chain: "stellar",
  });

  // Post-condition: the destination nonce must now be consumed on Stellar.
  const nonce = parseCctpMessage(attestation.messageHex).nonce;
  const nonceUsed = await readNonceUsed(stellar.server, nonce);
  if (!nonceUsed) {
    throw new Error(
      `Stellar transaction ${mintTxHash} reported SUCCESS, but MessageTransmitter.is_nonce_used still returns false. Do not assume the mint completed; inspect ${mintExplorerUrl} and the burn hash ${burn.burnTxHash}.`,
    );
  }

  emit({
    type: "step",
    step: "complete",
    status: "success",
    detail: `Transfer complete: ${checks.normalized.amount6} CCTP subunits (${checks.normalized.amount6 * 10n} Stellar USDC units) forwarded to ${checks.normalized.forwardRecipient}.`,
    chain: "stellar",
  });

  return {
    checks,
    approveTxHash: burn.approveTxHash,
    burnTxHash: burn.burnTxHash,
    burnExplorerUrl: baseTxUrl(burn.burnTxHash),
    messageHex: attestation.messageHex,
    attestationHex: attestation.attestationHex,
    mintTxHash,
    mintExplorerUrl,
    destinationMintTxHash: attestation.raw.destinationMintTxHash,
  };
}
