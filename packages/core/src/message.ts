import {
  bytesToHex,
  hexToBytes,
  isBytes32,
  readBigUintBE,
  readU32BE,
  type Hex,
} from "./bytes.js";
import { parseCctpForwarderHookData, type ParsedHookData } from "./hook.js";

export const CCTP_HEADER_BYTES = 148;
export const CCTP_BURN_BODY_BYTES = 228;
export const CCTP_BURN_MESSAGE_MIN_BYTES = CCTP_HEADER_BYTES + CCTP_BURN_BODY_BYTES;

export interface ParsedCctpMessage {
  /** Top-level message version. CCTP V2 burn messages use 1. */
  version: number;
  sourceDomain: number;
  destinationDomain: number;
  nonce: Hex;
  sender: Hex;
  recipient: Hex;
  destinationCaller: Hex;
  minFinalityThreshold: number;
  finalityThresholdExecuted: number;
  messageBody: Hex;
  bodyVersion: number;
  burnToken: Hex;
  mintRecipient: Hex;
  /** CCTP amount in six-decimal subunits on every chain. */
  amount6: bigint;
  messageSender: Hex;
  maxFee: bigint;
  feeExecuted: bigint;
  expirationBlock: bigint;
  hookData: Hex;
  /** Present when hookData is valid CctpForwarder data. */
  hook?: ParsedHookData;
  /** Present when hookData is non-empty but invalid. */
  hookError?: string;
}

function sliceHex(bytes: Uint8Array, start: number, length: number): Hex {
  return bytesToHex(bytes.subarray(start, start + length));
}

/**
 * Parse the raw CCTP V2 message bytes using Circle's documented layout:
 * header (148 bytes) + BurnMessageV2 body (228 bytes + dynamic hookData).
 *
 * https://developers.circle.com/cctp/references/technical-guide.md#message-format
 */
export function parseCctpMessage(messageHex: string): ParsedCctpMessage {
  const bytes = hexToBytes(messageHex);
  if (bytes.length < CCTP_BURN_MESSAGE_MIN_BYTES) {
    throw new Error(
      `CCTP burn message too short: ${bytes.length} bytes, expected at least ${CCTP_BURN_MESSAGE_MIN_BYTES}`,
    );
  }
  const version = readU32BE(bytes, 0);
  const sourceDomain = readU32BE(bytes, 4);
  const destinationDomain = readU32BE(bytes, 8);
  const nonce = sliceHex(bytes, 12, 32);
  const sender = sliceHex(bytes, 44, 32);
  const recipient = sliceHex(bytes, 76, 32);
  const destinationCaller = sliceHex(bytes, 108, 32);
  const minFinalityThreshold = readU32BE(bytes, 140);
  const finalityThresholdExecuted = readU32BE(bytes, 144);
  const messageBody = bytes.subarray(CCTP_HEADER_BYTES);

  const bodyVersion = readU32BE(messageBody, 0);
  const burnToken = sliceHex(messageBody, 4, 32);
  const mintRecipient = sliceHex(messageBody, 36, 32);
  const amount6 = readBigUintBE(messageBody, 68, 32);
  const messageSender = sliceHex(messageBody, 100, 32);
  const maxFee = readBigUintBE(messageBody, 132, 32);
  const feeExecuted = readBigUintBE(messageBody, 164, 32);
  const expirationBlock = readBigUintBE(messageBody, 196, 32);
  const hookBytes = messageBody.subarray(CCTP_BURN_BODY_BYTES);
  const hookData = bytesToHex(hookBytes);

  const parsed: ParsedCctpMessage = {
    version,
    sourceDomain,
    destinationDomain,
    nonce,
    sender,
    recipient,
    destinationCaller,
    minFinalityThreshold,
    finalityThresholdExecuted,
    messageBody: bytesToHex(messageBody),
    bodyVersion,
    burnToken,
    mintRecipient,
    amount6,
    messageSender,
    maxFee,
    feeExecuted,
    expirationBlock,
    hookData,
  };

  if (hookBytes.length > 0) {
    try {
      parsed.hook = parseCctpForwarderHookData(hookBytes);
    } catch (error) {
      parsed.hookError = error instanceof Error ? error.message : String(error);
    }
  }
  return parsed;
}

/** Decode a right-aligned EVM address stored in bytes32, or null if it has high bits set. */
export function bytes32ToEvmAddress(value: Hex): Hex | null {
  if (!isBytes32(value)) return null;
  if (!/^0x0{24}[0-9a-fA-F]{40}$/.test(value)) return null;
  return `0x${value.slice(-40).toLowerCase()}` as Hex;
}
