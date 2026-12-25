import { TESTNET } from "./config.js";
import { isHex } from "./bytes.js";

export interface IrisDecodedMessage {
  sourceDomain?: string | null;
  destinationDomain?: string | null;
  nonce?: string | null;
  sender?: string | null;
  recipient?: string | null;
  destinationCaller?: string | null;
  minFinalityThreshold?: string | null;
  finalityThresholdExecuted?: string | null;
  messageBody?: string | null;
  decodedMessageBody?: {
    burnToken?: string | null;
    mintRecipient?: string | null;
    amount?: string | null;
    messageSender?: string | null;
    maxFee?: string | null;
    feeExecuted?: string | null;
    expirationBlock?: string | null;
    hookData?: string | null;
  } | null;
}

/** Subset of the Iris `MessageV2` schema we rely on. */
export interface IrisMessage {
  message?: string;
  attestation?: string | null;
  status?: string;
  eventNonce?: string;
  cctpVersion?: number;
  delayReason?: string | null;
  forwardState?: string;
  forwardTxHash?: string;
  destinationMintTxHash?: string;
  decodedMessage?: IrisDecodedMessage | null;
}

export interface IrisMessagesResponse {
  messages: IrisMessage[];
  sourceTxHash?: string;
}

export class IrisApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body?: string,
  ) {
    super(message);
    this.name = "IrisApiError";
  }
}

export type IrisFetchResult =
  | { found: true; data: IrisMessagesResponse }
  | { found: false; status: 404 };

export interface IrisRequest {
  sourceDomain: number;
  transactionHash: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

/**
 * GET /v2/messages/{sourceDomainId}?transactionHash=…
 * Circle docs: https://developers.circle.com/api-reference/cctp/all/get-messages-v2
 */
export async function fetchIrisMessages(request: IrisRequest): Promise<IrisFetchResult> {
  const baseUrl = (request.baseUrl ?? TESTNET.irisApiUrl).replace(/\/+$/, "");
  const fetchImpl = request.fetchImpl ?? globalThis.fetch;
  const url = `${baseUrl}/v2/messages/${request.sourceDomain}?transactionHash=${encodeURIComponent(request.transactionHash)}`;
  const response = await fetchImpl(url, { method: "GET", headers: { Accept: "application/json" } });
  if (response.status === 404) return { found: false, status: 404 };
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    const hint =
      response.status === 429
        ? " Iris rate limit is 40 requests/second; wait about five minutes before retrying."
        : "";
    throw new IrisApiError(
      `Circle Iris returned HTTP ${response.status} ${response.statusText} for ${url}.${hint}${text ? ` Body: ${text.slice(0, 500)}` : ""}`,
      response.status,
      text,
    );
  }
  const data = (await response.json()) as IrisMessagesResponse;
  if (!data || !Array.isArray(data.messages)) {
    throw new IrisApiError(`Circle Iris returned an unexpected response shape for ${url}`, response.status);
  }
  return { found: true, data };
}

export function isAttestationReady(message: IrisMessage | undefined): message is IrisMessage & {
  message: string;
  attestation: string;
} {
  return Boolean(
    message &&
      message.status === "complete" &&
      typeof message.message === "string" &&
      message.message !== "0x" &&
      typeof message.attestation === "string" &&
      message.attestation !== "PENDING" &&
      isHex(message.message) &&
      isHex(message.attestation),
  );
}

export interface AttestationPending {
  status: "pending";
  attempts: number;
  reason: string;
  irisStatus?: string;
  delayReason?: string | null;
  raw?: IrisMessage;
}

export interface AttestationComplete {
  status: "complete";
  attempts: number;
  messageHex: `0x${string}`;
  attestationHex: `0x${string}`;
  raw: IrisMessage;
}

export type AttestationPollResult = AttestationPending | AttestationComplete;

export interface PollAttestationOptions extends IrisRequest {
  intervalMs?: number;
  timeoutMs?: number;
  onUpdate?: (update: AttestationPending & { nextPollMs?: number }) => void;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Poll Iris until the attestation is complete or the timeout elapses.
 * 404 and pending_confirmations are normal during the Standard Transfer wait
 * (~15-19 minutes for Base Sepolia in Circle's docs). HTTP errors are thrown,
 * never hidden.
 */
export async function pollAttestation(options: PollAttestationOptions): Promise<AttestationPollResult> {
  const intervalMs = options.intervalMs ?? 5_000;
  const timeoutMs = options.timeoutMs ?? 30 * 60_000;
  const sleep = options.sleep ?? defaultSleep;
  const deadline = Date.now() + Math.max(0, timeoutMs);
  let attempts = 0;

  for (;;) {
    attempts += 1;
    const result = await fetchIrisMessages(options);
    let pending: AttestationPending;
    if (!result.found) {
      pending = { status: "pending", attempts, reason: "Circle Iris has not indexed this burn yet (HTTP 404)." };
    } else {
      const message = result.data.messages[0];
      if (isAttestationReady(message)) {
        return {
          status: "complete",
          attempts,
          messageHex: message.message as `0x${string}`,
          attestationHex: message.attestation as `0x${string}`,
          raw: message,
        };
      }
      pending = {
        status: "pending",
        attempts,
        reason: message
          ? `Attestation status: ${message.status ?? "unknown"}${message.delayReason ? ` (${message.delayReason})` : ""}.`
          : "Iris returned no messages for this burn yet.",
        irisStatus: message?.status,
        delayReason: message?.delayReason ?? null,
        raw: message,
      };
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      options.onUpdate?.(pending);
      return pending;
    }
    const wait = Math.min(intervalMs, remaining);
    options.onUpdate?.({ ...pending, nextPollMs: wait });
    await sleep(wait);
  }
}
