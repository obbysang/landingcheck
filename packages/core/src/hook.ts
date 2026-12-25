import { StrKey } from "@stellar/stellar-sdk";
import {
  bytesToHex,
  bytesToUtf8,
  concatBytes,
  hexToBytes,
  isBytes32,
  isZeroBytes,
  readU32BE,
  uint32ToBeBytes,
  utf8ToBytes,
  type Hex,
} from "./bytes.js";

export type ForwardRecipientKind = "G" | "M" | "C";

export function isForwardRecipient(strkey: string): boolean {
  return (
    StrKey.isValidEd25519PublicKey(strkey) ||
    StrKey.isValidMed25519PublicKey(strkey) ||
    StrKey.isValidContract(strkey)
  );
}

export function forwardRecipientKind(strkey: string): ForwardRecipientKind | null {
  if (StrKey.isValidEd25519PublicKey(strkey)) return "G";
  if (StrKey.isValidMed25519PublicKey(strkey)) return "M";
  if (StrKey.isValidContract(strkey)) return "C";
  return null;
}

/**
 * Convert a Stellar contract strkey (C…) to the 0x-prefixed bytes32 form used
 * by EVM CCTP arguments. Mirrors Circle's official `contractStrkeyToBytes32`.
 */
export function contractStrkeyToBytes32(strkey: string): Hex {
  if (!StrKey.isValidContract(strkey)) {
    throw new Error(`Invalid Stellar contract strkey: ${strkey}`);
  }
  return bytesToHex(StrKey.decodeContract(strkey));
}

/**
 * Normalise a value that should be a bytes32 for EVM: either 0x + 64 hex chars
 * or a C… contract strkey. Returns lower-case bytes32 or null if invalid.
 */
export function normalizeBytes32Input(value: string): Hex | null {
  const trimmed = value.trim();
  if (isBytes32(trimmed)) return trimmed.toLowerCase() as Hex;
  if (StrKey.isValidContract(trimmed)) return contractStrkeyToBytes32(trimmed);
  return null;
}

/**
 * Build CCTP Forwarder hook data exactly as documented by Circle:
 *   bytes  0-23 : zero magic (bytes24)
 *   bytes 24-27 : version u32 BE = 0
 *   bytes 28-31 : L = length of forwardRecipient in bytes (u32 BE)
 *   bytes 32..  : forwardRecipient strkey, UTF-8 bytes
 *
 * Circle's reference: https://developers.circle.com/cctp/references/stellar.md#hook-format
 */
export function buildCctpForwarderHookData(forwardRecipient: string): Hex {
  if (!isForwardRecipient(forwardRecipient)) {
    throw new Error(
      `Invalid forward recipient "${forwardRecipient}": expected a Stellar G…, M…, or C… strkey with a valid checksum`,
    );
  }
  const recipientBytes = utf8ToBytes(forwardRecipient);
  const header = new Uint8Array(32);
  header.set(uint32ToBeBytes(0), 24); // version 0
  header.set(uint32ToBeBytes(recipientBytes.length), 28);
  return bytesToHex(concatBytes(header, recipientBytes));
}

export interface ParsedHookData {
  version: number;
  forwardRecipient: string;
  recipientKind: ForwardRecipientKind;
  /** Optional integrator bytes after the recipient, as hex (0x if none). */
  trailingHex: Hex;
  trailingLength: number;
}

/**
 * Decode and validate CCTP Forwarder hook data. Throws with a specific reason
 * so callers can explain why a burn is unrecoverable.
 */
export function parseCctpForwarderHookData(hookData: Hex | Uint8Array): ParsedHookData {
  const bytes = typeof hookData === "string" ? hexToBytes(hookData) : hookData;
  if (bytes.length < 32) {
    throw new Error(`Hook data too short: ${bytes.length} bytes, expected at least 32`);
  }
  if (!isZeroBytes(bytes.subarray(0, 24))) {
    throw new Error("Hook data magic bytes are not the required 24 zero bytes");
  }
  const version = readU32BE(bytes, 24);
  if (version !== 0) throw new Error(`Unsupported hook data version ${version}; CctpForwarder expects 0`);
  const length = readU32BE(bytes, 28);
  if (length === 0) throw new Error("Hook data forwardRecipient length is zero");
  if (32 + length > bytes.length) {
    throw new Error(`Hook data declares ${length} recipient bytes but only ${bytes.length - 32} are present`);
  }
  let forwardRecipient: string;
  try {
    forwardRecipient = bytesToUtf8(bytes.subarray(32, 32 + length));
  } catch {
    throw new Error("Hook data forwardRecipient is not valid UTF-8");
  }
  const kind = forwardRecipientKind(forwardRecipient);
  if (!kind) {
    throw new Error(`Hook data contains an invalid forwardRecipient strkey: "${forwardRecipient}"`);
  }
  const trailing = bytes.subarray(32 + length);
  return {
    version,
    forwardRecipient,
    recipientKind: kind,
    trailingHex: bytesToHex(trailing),
    trailingLength: trailing.length,
  };
}
