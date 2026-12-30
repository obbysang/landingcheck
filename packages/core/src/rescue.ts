import type { Hash, Hex } from "viem";
import { formatUsdc, cctpAmountToStellarSubunits, formatUnits } from "./amount.js";
import { TESTNET, baseTxUrl, stellarTxUrl } from "./config.js";
import {
  extractMessageFromLogs,
  getReceiptOrNull,
  isEvmTxHash,
  type BaseSepoliaPublicClient,
} from "./evm.js";
import { buildCctpForwarderHookData, contractStrkeyToBytes32 } from "./hook.js";
import { fetchIrisMessages, isAttestationReady, pollAttestation, type IrisMessage } from "./iris.js";
import { CCTP_HEADER_BYTES, parseCctpMessage, type ParsedCctpMessage } from "./message.js";
import {
  addUsdcTrustline,
  fetchStellarAccount,
  formatStellarUsdc,
  mintAndForward,
  readNonceUsed,
  readStellarUsdcBalance,
  resolveForwardRecipient,
  type StellarRpcServer,
  type StellarSigner,
} from "./stellar.js";

export type RescueStatus =
  | "completed"
  | "ready_to_mint"
  | "needs_trustline"
  | "attestation_pending"
  | "recipient_account_missing"
  | "unrecoverable";

export interface RescueInspectArgs {
  burnTxHash: string;
  evmClient: BaseSepoliaPublicClient;
  stellarServer: StellarRpcServer;
  irisBaseUrl?: string;
  irisFetchImpl?: typeof fetch;
  horizonUrl?: string;
  horizonFetchImpl?: typeof fetch;
}

export interface RescueReport {
  status: RescueStatus;
  reason: string;
  fix?: string;
  burnTxHash: Hash;
  burnExplorerUrl: string;
  burnBlockNumber: string;
  burnConfirmed: boolean;
  /** Raw CCTP message from the burn's MessageSent log (when parseable). */
  messageHex?: Hex;
  message?: ParsedCctpMessage;
  forwardRecipient?: string;
  recipientKind?: "G" | "M" | "C";
  recipientAccount?: string | null;
  amount6?: bigint;
  amountStellar7?: bigint;
  amountLabel?: string;
  nonceUsed: boolean | null;
  irisFound: boolean;
  irisStatus?: string;
  irisDelayReason?: string | null;
  attestationReady: boolean;
  attestationMessageHex?: Hex;
  attestationHex?: Hex;
  destinationMintTxHash?: string;
  accountExists: boolean | null;
  hasTrustline: boolean | null;
  xlmBalance?: string | null;
  /** Human-readable findings gathered while inspecting. */
  details: string[];
}

function toBytes32Address(address: string): Hex {
  return `0x${"0".repeat(24)}${address.replace(/^0x/i, "").toLowerCase()}` as Hex;
}

/**
 * Circle assigns CCTP V2 nonces offchain and sets finalityThresholdExecuted
 * during attestation, so the attested message legitimately differs from the
 * raw MessageSent log in those two header fields. Compare every other byte.
 */
function messagesMatchExceptAttestationFields(onchainHex: string, attestedHex: string): boolean {
  const normalize = (value: string): string => {
    const hex = value.toLowerCase();
    if (!/^0x[0-9a-f]+$/.test(hex) || (hex.length - 2) / 2 < CCTP_HEADER_BYTES) return "";
    const prefix = hex.slice(0, 2 + 12 * 2);
    const middle = hex.slice(2 + 44 * 2, 2 + 146 * 2);
    const tail = hex.slice(2 + CCTP_HEADER_BYTES * 2);
    return `${prefix}${middle}${tail}`;
  };
  const a = normalize(onchainHex);
  const b = normalize(attestedHex);
  return a.length > 0 && a === b;
}

function describeUnrecoverable(report: RescueReport, reason: string): RescueReport {
  report.status = "unrecoverable";
  report.reason = reason;
  report.details.push(`UNRECOVERABLE: ${reason}`);
  return report;
}

/**
 * Inspect a Base Sepolia burn hash and report the exact state of the transfer.
 * Read-only: never signs, never broadcasts.
 */
export async function inspectRescue(args: RescueInspectArgs): Promise<RescueReport> {
  const { burnTxHash, evmClient, stellarServer } = args;
  if (!isEvmTxHash(burnTxHash)) {
    throw new Error("Invalid burn transaction hash: expected 0x followed by 64 hex characters (Base Sepolia tx hash).");
  }
  const hash = burnTxHash as Hash;
  const receipt = await getReceiptOrNull(evmClient, hash);
  if (!receipt) {
    throw new Error(
      `Burn transaction ${hash} was not found on Base Sepolia. It may be unconfirmed or the RPC may be behind; check ${baseTxUrl(hash)} and retry.`,
    );
  }

  const report: RescueReport = {
    status: "unrecoverable",
    reason: "Not yet inspected",
    burnTxHash: hash,
    burnExplorerUrl: baseTxUrl(hash),
    burnBlockNumber: receipt.blockNumber.toString(),
    burnConfirmed: receipt.status === "success",
    nonceUsed: null,
    irisFound: false,
    attestationReady: false,
    accountExists: null,
    hasTrustline: null,
    details: [`Found burn transaction in Base Sepolia block ${receipt.blockNumber} with status ${receipt.status}.`],
  };

  if (receipt.status !== "success") {
    return describeUnrecoverable(report, "The burn transaction reverted on Base Sepolia, so no USDC was burned.");
  }

  const messageHexFromLogs = extractMessageFromLogs(receipt.logs);
  if (!messageHexFromLogs) {
    return describeUnrecoverable(
      report,
      "The transaction succeeded but emitted no CCTP MessageSent event from Base Sepolia MessageTransmitterV2; it is not a CCTP burn.",
    );
  }
  report.messageHex = messageHexFromLogs;

  let parsed: ParsedCctpMessage;
  try {
    parsed = parseCctpMessage(messageHexFromLogs);
  } catch (error) {
    return describeUnrecoverable(
      report,
      `The emitted CCTP message could not be parsed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  report.message = parsed;
  report.amount6 = parsed.amount6;
  report.amountStellar7 = cctpAmountToStellarSubunits(parsed.amount6);
  report.amountLabel = formatUsdc(parsed.amount6);

  const forwarderBytes32 = contractStrkeyToBytes32(TESTNET.stellar.cctpForwarder);
  const messengerMinterBytes32 = contractStrkeyToBytes32(TESTNET.stellar.tokenMessengerMinter);
  const usdcBytes32 = toBytes32Address(TESTNET.baseSepolia.usdc);

  const structuralProblems: string[] = [];
  if (parsed.version !== 1) structuralProblems.push(`CCTP message version is ${parsed.version}, expected 1`);
  if (parsed.bodyVersion !== 1) structuralProblems.push(`BurnMessage body version is ${parsed.bodyVersion}, expected 1`);
  if (parsed.sourceDomain !== TESTNET.baseSepolia.domain || parsed.destinationDomain !== TESTNET.stellar.domain) {
    structuralProblems.push(
      `Route is domain ${parsed.sourceDomain} → ${parsed.destinationDomain}, expected Base Sepolia (6) → Stellar Testnet (27)`,
    );
  }
  if (parsed.burnToken.toLowerCase() !== usdcBytes32) {
    structuralProblems.push(`Burned token ${parsed.burnToken} is not Base Sepolia USDC (${usdcBytes32})`);
  }
  if (parsed.recipient.toLowerCase() !== messengerMinterBytes32.toLowerCase()) {
    structuralProblems.push(`Message recipient ${parsed.recipient} is not Stellar TokenMessengerMinter (${messengerMinterBytes32})`);
  }
  if (parsed.mintRecipient.toLowerCase() !== forwarderBytes32.toLowerCase()) {
    structuralProblems.push(
      `mintRecipient ${parsed.mintRecipient} is not CctpForwarder (${forwarderBytes32}). Circle documents this as permanently stuck and unrecoverable`,
    );
  }
  if (parsed.destinationCaller.toLowerCase() !== forwarderBytes32.toLowerCase()) {
    structuralProblems.push(
      `destinationCaller ${parsed.destinationCaller} is not CctpForwarder (${forwarderBytes32}). Circle documents this as permanently stuck and unrecoverable`,
    );
  }
  if (!parsed.hook) {
    structuralProblems.push(
      parsed.hookError
        ? `hookData is not valid CctpForwarder data: ${parsed.hookError}`
        : "hookData is empty, so CctpForwarder has no forwardRecipient",
    );
  } else {
    if (parsed.hook.forwardRecipient === TESTNET.stellar.usdcContract) {
      structuralProblems.push("forwardRecipient is the USDC token contract, which CctpForwarder rejects");
    }
    if (parsed.hook.forwardRecipient === TESTNET.stellar.cctpForwarder) {
      structuralProblems.push("forwardRecipient is CctpForwarder itself, which CctpForwarder rejects");
    }
  }
  if (parsed.amount6 <= 0n) structuralProblems.push("Burn amount is zero");

  if (structuralProblems.length > 0) {
    report.reason = structuralProblems.join("; ");
    report.details.push(`Burn validation failed: ${report.reason}`);
    return describeUnrecoverable(report, `This burn cannot be completed through CctpForwarder: ${report.reason}. Do not send another burn to the same parameters.`);
  }

  const hook = parsed.hook!;
  const resolved = resolveForwardRecipient(hook.forwardRecipient);
  report.forwardRecipient = hook.forwardRecipient;
  report.recipientKind = resolved.kind;
  report.recipientAccount = resolved.account;
  report.messageHex = messageHexFromLogs;
  report.details.push(
    `Message is a valid Base Sepolia → Stellar CCTP burn of ${report.amountLabel} with mintRecipient = destinationCaller = CctpForwarder.`,
  );
  report.details.push(
    `Hook data is valid (version ${hook.version}, ${hook.trailingLength} trailing bytes) and forwards to ${hook.forwardRecipient} (${resolved.kind}…).`,
  );

  // Circle attestation (404 is normal while waiting).
  const irisResult = await fetchIrisMessages({
    sourceDomain: TESTNET.baseSepolia.domain,
    transactionHash: hash,
    baseUrl: args.irisBaseUrl,
    fetchImpl: args.irisFetchImpl,
  });
  let irisMessage: IrisMessage | undefined;
  let attestedParsed: ParsedCctpMessage | undefined;
  if (!irisResult.found) {
    report.irisFound = false;
    report.irisStatus = "not_found";
    report.details.push("Circle Iris has not indexed this burn yet (HTTP 404).");
  } else {
    report.irisFound = true;
    irisMessage = irisResult.data.messages[0];
    report.irisStatus = irisMessage?.status ?? "unknown";
    report.irisDelayReason = irisMessage?.delayReason ?? null;
    report.destinationMintTxHash = irisMessage?.destinationMintTxHash;
    if (isAttestationReady(irisMessage)) {
      if (!messagesMatchExceptAttestationFields(messageHexFromLogs, irisMessage.message)) {
        throw new Error(
          "Circle Iris returned a message that differs from the on-chain MessageSent log (outside the nonce and finality fields Circle sets during attestation). Refusing to use this attestation; re-check the burn hash and Iris response.",
        );
      }
      attestedParsed = parseCctpMessage(irisMessage.message);
      report.message = attestedParsed;
      report.attestationReady = true;
      report.attestationMessageHex = irisMessage.message as Hex;
      report.attestationHex = irisMessage.attestation as Hex;
      report.details.push("Circle attestation is complete for this burn; the attested message carries Circle's assigned nonce.");
    } else {
      report.details.push(
        `Circle attestation is not ready (${report.irisStatus}${report.irisDelayReason ? `: ${report.irisDelayReason}` : ""}).`,
      );
    }
  }

  // Authoritative completion check on Stellar. The raw burn log has a zero
  // placeholder nonce; only the attested message has the real nonce.
  if (attestedParsed) {
    const nonceUsed = await readNonceUsed(stellarServer, attestedParsed.nonce);
    report.nonceUsed = nonceUsed;
    report.details.push(
      nonceUsed
        ? `Stellar MessageTransmitter.is_nonce_used(${attestedParsed.nonce}) = true: the mint was already completed.`
        : `Stellar MessageTransmitter.is_nonce_used(${attestedParsed.nonce}) = false: the nonce has not been consumed yet.`,
    );
    if (nonceUsed) {
      report.status = "completed";
      report.reason = report.destinationMintTxHash
        ? "Already completed: the CCTP nonce has been used on Stellar, so the mint was already executed. No transaction was sent."
        : "Already completed: the CCTP nonce has been used on Stellar, so the mint was already executed. Iris has not indexed the destination mint hash. No transaction was sent.";
      return report;
    }
  } else {
    report.nonceUsed = null;
  }

  // Recipient account + trustline state (classic Stellar assets only).
  if (resolved.needsTrustline && resolved.account) {
    const info = await fetchStellarAccount(resolved.account, args.horizonUrl, args.horizonFetchImpl);
    report.accountExists = info.exists;
    report.hasTrustline = info.exists ? info.usdcTrustline : false;
    report.xlmBalance = info.xlmBalance;
    if (!info.exists) {
      report.status = "recipient_account_missing";
      report.reason = `Recipient account ${resolved.account} does not exist on Stellar Testnet yet. The burn is safe but the forwarder cannot pay USDC to a non-existent account.`;
      report.fix = `Fund ${resolved.account} with XLM (Friendbot: ${TESTNET.stellar.friendbotUrl}?addr=${resolved.account} or https://lab.stellar.org/account/fund), then run rescue again with this same burn hash. Do not burn again.`;
      report.details.push(report.reason);
      return report;
    }
    if (!info.usdcTrustline) {
      report.status = "needs_trustline";
      report.reason = `${resolved.kind === "M" ? `Underlying account ${resolved.account}` : `Recipient ${resolved.account}`} exists but has no testnet USDC trustline. This is why mint_and_forward would fail.`;
      report.fix = `Run rescue() and sign with the recipient account ${resolved.account} to add the USDC trustline (issuer ${TESTNET.stellar.usdcAsset.issuer}); rescue then completes mint_and_forward.`;
      report.details.push(report.reason);
      return report;
    }
    report.details.push(`Recipient account ${resolved.account} exists and already holds the USDC trustline.`);
  } else {
    report.accountExists = null;
    report.hasTrustline = null;
    report.details.push("Contract recipient (C…): no classic account or trustline is required.");
  }

  if (!report.attestationReady) {
    report.status = "attestation_pending";
    report.reason =
      report.irisStatus === "not_found"
        ? "Circle Iris has not indexed this burn yet (HTTP 404). The burn is confirmed; attestation is pending."
        : `Circle attestation is pending (${report.irisStatus ?? "unknown"}${report.irisDelayReason ? `: ${report.irisDelayReason}` : ""}). Base Sepolia Standard Transfers typically take 15–19 minutes.`;
    report.fix = `Wait and run rescue("${hash}") again (it keeps polling), or check ${baseTxUrl(hash)}. Do not burn again.`;
    report.details.push(report.reason);
    return report;
  }

  report.status = "ready_to_mint";
  report.reason = "Burn is valid, attestation is complete, and the recipient can receive USDC. Ready to call mint_and_forward.";
  return report;
}

export interface RescueProgress {
  step: "inspect" | "trustline" | "attestation" | "mint" | "verify";
  status: "active" | "waiting" | "success" | "info";
  detail: string;
  hash?: string;
  explorerUrl?: string;
  chain?: "base-sepolia" | "stellar" | "circle";
}

export interface RescueTransferArgs extends RescueInspectArgs {
  /** Pays Stellar fees and signs mint_and_forward. */
  stellarSigner: StellarSigner;
  /**
   * Signs the USDC trustline if it is missing. Must be the recipient's own
   * Stellar account. Defaults to stellarSigner.
   */
  recipientSigner?: StellarSigner;
  /** Default true. When false, rescue only reports needs_trustline. */
  autoTrustline?: boolean;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onProgress?: (event: RescueProgress) => void;
}

export interface RescueResult extends RescueReport {
  trustlineTxHash?: string;
  trustlineExplorerUrl?: string;
  mintTxHash?: string;
  mintExplorerUrl?: string;
  balanceBefore?: string | null;
  balanceAfter?: string | null;
}

/**
 * Rescue a correctly-burned transfer:
 *  - reports current state (completed / unrecoverable / pending / needs trustline / ready)
 *  - adds the USDC trustline signed by the recipient if missing
 *  - waits for the Circle attestation if still pending
 *  - calls mint_and_forward and re-checks the nonce on Stellar
 */
export async function rescueTransfer(args: RescueTransferArgs): Promise<RescueResult> {
  const emit = (event: RescueProgress) => args.onProgress?.(event);
  emit({ step: "inspect", status: "active", detail: "Inspecting burn on Base Sepolia, Circle Iris, and Stellar Testnet…" });
  const report: RescueResult = await inspectRescue(args);
  emit({
    step: "inspect",
    status: "info",
    detail: `Current state: ${report.status}. ${report.reason}`,
    explorerUrl: report.burnExplorerUrl,
    chain: "base-sepolia",
  });

  if (report.status === "completed" || report.status === "unrecoverable" || report.status === "recipient_account_missing") {
    return report;
  }

  const requiredAccount = report.recipientAccount ?? null;

  if (report.hasTrustline === false && requiredAccount) {
    if (args.autoTrustline === false) {
      emit({ step: "trustline", status: "info", detail: report.reason });
      return report;
    }
    const recipientSigner = args.recipientSigner ?? args.stellarSigner;
    if (recipientSigner.publicKey !== requiredAccount) {
      throw new Error(
        `A USDC trustline can only be signed by the recipient account itself. This burn forwards to ${requiredAccount}, but the connected Stellar signer is ${args.stellarSigner.publicKey}${args.recipientSigner ? ` (recipient signer ${args.recipientSigner.publicKey})` : ""}. Connect the recipient wallet and run rescue again; burn ${report.burnTxHash} is still safe.`,
      );
    }
    emit({
      step: "trustline",
      status: "active",
      detail: `Adding testnet USDC trustline for ${requiredAccount}; confirm in your Stellar wallet…`,
      chain: "stellar",
    });
    const trustline = await addUsdcTrustline({
      signer: recipientSigner,
      horizonUrl: args.horizonUrl,
      onProgress: (detail) => emit({ step: "trustline", status: "active", detail, chain: "stellar" }),
    });
    const info = await fetchStellarAccount(requiredAccount, args.horizonUrl, args.horizonFetchImpl);
    if (!info.usdcTrustline) {
      throw new Error(
        `Trustline transaction ${trustline.hash} was submitted, but Horizon still reports no USDC trustline on ${requiredAccount}. Check ${trustline.explorerUrl} before retrying.`,
      );
    }
    report.hasTrustline = true;
    report.trustlineTxHash = trustline.hash;
    report.trustlineExplorerUrl = trustline.explorerUrl;
    report.xlmBalance = info.xlmBalance;
    report.details.push(`Added testnet USDC trustline in Stellar transaction ${trustline.hash}.`);
    emit({
      step: "trustline",
      status: "success",
      detail: "Testnet USDC trustline added and confirmed on Horizon.",
      hash: trustline.hash,
      explorerUrl: trustline.explorerUrl,
      chain: "stellar",
    });
  }

  let attestationHex = report.attestationHex;
  let attestationMessageHex = report.attestationMessageHex;

  if (!report.attestationReady || !attestationHex || !attestationMessageHex) {
    emit({
      step: "attestation",
      status: "waiting",
      detail: "Waiting for Circle Iris attestation. Standard Transfers from Base Sepolia typically take 15–19 minutes…",
      chain: "circle",
    });
    const pending = await pollAttestation({
      sourceDomain: TESTNET.baseSepolia.domain,
      transactionHash: report.burnTxHash,
      baseUrl: args.irisBaseUrl,
      fetchImpl: args.irisFetchImpl,
      intervalMs: args.pollIntervalMs,
      timeoutMs: args.pollTimeoutMs,
      sleep: args.sleep,
      onUpdate: (update) => {
        emit({
          step: "attestation",
          status: "waiting",
          detail: `${update.reason} Poll attempt ${update.attempts}${update.nextPollMs ? `; next check in ${Math.round(update.nextPollMs / 1000)}s.` : "."}`,
          chain: "circle",
        });
      },
    });
    if (pending.status !== "complete") {
      report.status = "attestation_pending";
      report.irisFound = false;
      report.attestationReady = false;
      report.irisStatus = pending.irisStatus ?? "not_found";
      report.irisDelayReason = pending.delayReason ?? null;
      report.reason = `${pending.reason} The burn and any trustline step are safe; run rescue again later to complete the mint.`;
      report.fix = `Run rescue("${report.burnTxHash}") again; do not burn again.`;
      report.details.push(report.reason);
      emit({ step: "attestation", status: "waiting", detail: report.reason, chain: "circle" });
      return report;
    }
    if (!report.messageHex || !messagesMatchExceptAttestationFields(report.messageHex, pending.messageHex)) {
      throw new Error(
        "Circle Iris returned an attestation for a different message than the on-chain burn log. Refusing to mint; no Stellar transaction was sent.",
      );
    }
    attestationHex = pending.attestationHex;
    attestationMessageHex = pending.messageHex;
    report.message = parseCctpMessage(attestationMessageHex);
    report.irisFound = true;
    report.irisStatus = "complete";
    report.attestationReady = true;
    report.attestationHex = attestationHex;
    report.attestationMessageHex = attestationMessageHex;
    report.nonceUsed = false;
    report.destinationMintTxHash = pending.raw.destinationMintTxHash;
    emit({
      step: "attestation",
      status: "success",
      detail: "Circle attestation received.",
      chain: "circle",
    });
  }

  // Re-check the nonce right before signing (the mint is permissionless; someone else may have completed it).
  const preMintNonceUsed = await readNonceUsed(args.stellarServer, report.message!.nonce);
  if (preMintNonceUsed) {
    report.status = "completed";
    report.nonceUsed = true;
    report.reason = "Already completed: the CCTP nonce was consumed on Stellar before rescue minted. No new mint transaction was sent.";
    report.details.push(report.reason);
    emit({ step: "verify", status: "info", detail: report.reason, chain: "stellar" });
    return report;
  }

  const before = await readStellarUsdcBalance(args.stellarServer, report.forwardRecipient!);
  report.balanceBefore = before === null ? null : formatStellarUsdc(before);

  emit({
    step: "mint",
    status: "active",
    detail: `Calling CctpForwarder.mint_and_forward as ${args.stellarSigner.publicKey}; confirm in your Stellar wallet…`,
    chain: "stellar",
  });
  let mintTxHash: string;
  try {
    const minted = await mintAndForward({
      server: args.stellarServer,
      signer: args.stellarSigner,
      messageHex: attestationMessageHex,
      attestationHex,
      onProgress: (detail) => emit({ step: "mint", status: "active", detail, chain: "stellar" }),
    });
    mintTxHash = minted.hash;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // If the nonce is now used, a concurrent relayer or an earlier attempt completed it.
    try {
      const nowUsed = await readNonceUsed(args.stellarServer, report.message!.nonce);
      if (nowUsed) {
        report.status = "completed";
        report.nonceUsed = true;
        report.reason = `mint_and_forward returned an error (${message}), but the CCTP nonce is now used on Stellar, so the transfer is completed. Check Stellar Expert for the mint transaction before retrying.`;
        report.details.push(report.reason);
        return report;
      }
    } catch {
      // Fall through to the original error.
    }
    throw new Error(
      `Burn ${report.burnTxHash} is valid${report.trustlineTxHash ? ` and trustline ${report.trustlineTxHash} is confirmed` : ""}, but mint_and_forward failed: ${message}. Do not burn again; run rescue("${report.burnTxHash}") to retry.`,
    );
  }

  const nonceUsedAfter = await readNonceUsed(args.stellarServer, report.message!.nonce);
  if (!nonceUsedAfter) {
    throw new Error(
      `mint_and_forward transaction ${mintTxHash} reported success, but MessageTransmitter.is_nonce_used still returns false. Inspect ${stellarTxUrl(mintTxHash)} before assuming the transfer completed.`,
    );
  }
  const after = await readStellarUsdcBalance(args.stellarServer, report.forwardRecipient!);
  report.balanceAfter = after === null ? null : formatStellarUsdc(after);
  report.status = "completed";
  report.nonceUsed = true;
  report.mintTxHash = mintTxHash;
  report.mintExplorerUrl = stellarTxUrl(mintTxHash);
  report.reason = `Rescued: USDC trustline ${report.hasTrustline ? "present" : "not required"}, mint_and_forward confirmed in Stellar transaction ${mintTxHash}, and the CCTP nonce is now used.`;
  report.fix = undefined;
  if (before !== null && after !== null) {
    const delta = after - before;
    report.details.push(
      `Recipient USDC balance moved from ${formatStellarUsdc(before)} to ${formatStellarUsdc(after)} (delta ${delta >= 0n ? "+" : ""}${formatStellarUsdc(delta)}; expected +${formatStellarUsdc(report.amountStellar7!)}).`,
    );
  } else {
    report.details.push(`Recipient USDC balance after mint: ${report.balanceAfter ?? "unavailable via simulation"}.`);
  }
  report.details.push(`Mint transaction: ${stellarTxUrl(mintTxHash)} (nonce ${report.message!.nonce} consumed).`);
  emit({
    step: "mint",
    status: "success",
    detail: "mint_and_forward confirmed on Stellar Testnet.",
    hash: mintTxHash,
    explorerUrl: stellarTxUrl(mintTxHash),
    chain: "stellar",
  });
  emit({
    step: "verify",
    status: "success",
    detail: report.reason,
    chain: "stellar",
  });
  return report;
}

/** Build the hook data a valid burn for `forwardRecipient` must contain (helper for scripts/tests). */
export function expectedHookFor(forwardRecipient: string): Hex {
  return buildCctpForwarderHookData(forwardRecipient);
}

/** Format a stroop/XLM balance helper used by CLI displays. */
export function formatXlm(stroops: bigint): string {
  return `${formatUnits(stroops, 7)} XLM`;
}
