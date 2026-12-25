import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { buildCctpForwarderHookData, contractStrkeyToBytes32 } from "../src/hook.js";
import { TESTNET } from "../src/config.js";
import { CCTP_BURN_MESSAGE_MIN_BYTES, bytes32ToEvmAddress, parseCctpMessage } from "../src/message.js";
import { bigintToBytes32, bytesToHex, concatBytes, uint32ToBeBytes, utf8ToBytes } from "../src/bytes.js";

const RECIPIENT = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9)).publicKey();
const FORWARDER = contractStrkeyToBytes32(TESTNET.stellar.cctpForwarder);
const TRANSMITTER = contractStrkeyToBytes32(TESTNET.stellar.messageTransmitter);
const USDC_BYTES32 = `0x${"0".repeat(24)}${TESTNET.baseSepolia.usdc.slice(2).toLowerCase()}` as const;
const NONCE = `0x${"ab".repeat(32)}` as const;

function u256(value: bigint) {
  return bigintToBytes32(value);
}

function buildBurnMessage(overrides: { hookData?: Uint8Array; amount?: bigint; destinationCaller?: string } = {}) {
  const hookData = overrides.hookData ?? Buffer.from(buildCctpForwarderHookData(RECIPIENT).slice(2), "hex");
  const header = concatBytes(
    uint32ToBeBytes(1), // version
    uint32ToBeBytes(6), // source domain Base Sepolia
    uint32ToBeBytes(27), // destination domain Stellar
    Buffer.from(NONCE.slice(2), "hex"),
    Buffer.alloc(32, 0x11), // sender
    Buffer.from(TRANSMITTER.slice(2), "hex"),
    Buffer.from((overrides.destinationCaller ?? FORWARDER).slice(2), "hex"),
    uint32ToBeBytes(2000),
    uint32ToBeBytes(2000),
  );
  const body = concatBytes(
    uint32ToBeBytes(1), // BurnMessageV2 version
    Buffer.from(USDC_BYTES32.slice(2), "hex"),
    Buffer.from(FORWARDER.slice(2), "hex"), // mintRecipient
    u256(overrides.amount ?? 1_500_000n),
    Buffer.alloc(32, 0x22), // messageSender
    u256(500n), // maxFee
    u256(0n), // feeExecuted
    u256(0n), // expirationBlock
    hookData,
  );
  return bytesToHex(concatBytes(header, body));
}

describe("CCTP V2 message parsing", () => {
  it("parses the documented header and BurnMessageV2 body offsets", () => {
    const raw = buildBurnMessage();
    expect((raw.length - 2) / 2).toBe(CCTP_BURN_MESSAGE_MIN_BYTES + 32 + 56);
    const parsed = parseCctpMessage(raw);
    expect(parsed).toMatchObject({
      version: 1,
      sourceDomain: 6,
      destinationDomain: 27,
      nonce: NONCE,
      recipient: TRANSMITTER,
      destinationCaller: FORWARDER,
      minFinalityThreshold: 2000,
      finalityThresholdExecuted: 2000,
      bodyVersion: 1,
      burnToken: USDC_BYTES32,
      mintRecipient: FORWARDER,
      amount6: 1_500_000n,
      maxFee: 500n,
      feeExecuted: 0n,
      expirationBlock: 0n,
    });
    expect(parsed.hook).toMatchObject({ version: 0, forwardRecipient: RECIPIENT, recipientKind: "G" });
    expect(parsed.hookError).toBeUndefined();
    expect(parsed.messageBody.length).toBe((228 + 88) * 2 + 2);
  });

  it("records hook errors instead of throwing for bad hook data", () => {
    const raw = buildBurnMessage({ hookData: new Uint8Array(40) });
    const parsed = parseCctpMessage(raw);
    expect(parsed.hook).toBeUndefined();
    expect(parsed.hookError).toMatch(/forwardRecipient length is zero/);
  });

  it("throws on messages shorter than header + burn body", () => {
    expect(() => parseCctpMessage("0x1234")).toThrow(/too short/);
    const short = buildBurnMessage().slice(0, 2 + (CCTP_BURN_MESSAGE_MIN_BYTES - 1) * 2);
    expect(() => parseCctpMessage(short)).toThrow(/too short/);
  });

  it("decodes a right-aligned EVM address and rejects dirty high bytes", () => {
    expect(bytes32ToEvmAddress(USDC_BYTES32)).toBe(TESTNET.baseSepolia.usdc.toLowerCase());
    expect(bytes32ToEvmAddress(`0x01${"0".repeat(22)}${TESTNET.baseSepolia.usdc.slice(2).toLowerCase()}`)).toBeNull();
  });

  it("hook bytes are the untouched UTF-8 strkey suffix", () => {
    const raw = buildBurnMessage();
    const expectedSuffix = bytesToHex(utf8ToBytes(RECIPIENT)).slice(2);
    expect(raw.endsWith(expectedSuffix)).toBe(true);
  });
});
