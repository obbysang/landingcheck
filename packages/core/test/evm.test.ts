import { describe, expect, it } from "vitest";
import { encodeAbiParameters, keccak256, toHex } from "viem";
import { extractMessageFromLogs, isEvmTxHash } from "../src/evm.js";
import { TESTNET } from "../src/config.js";

const MESSAGE_TOPIC = keccak256(toHex("MessageSent(bytes)"));

describe("Base Sepolia log extraction", () => {
  it("extracts the raw message from a MessageSent log emitted by MessageTransmitterV2", () => {
    const message = `0x${"ab".repeat(120)}` as const;
    const data = encodeAbiParameters([{ type: "bytes" }], [message]);
    const extracted = extractMessageFromLogs([
      {
        address: TESTNET.baseSepolia.messageTransmitterV2,
        data,
        topics: [MESSAGE_TOPIC],
      },
    ]);
    expect(extracted).toBe(message);
  });

  it("ignores logs from other contracts and malformed MessageSent-shaped logs", () => {
    const message = "0xdeadbeef" as const;
    const data = encodeAbiParameters([{ type: "bytes" }], [message]);
    expect(
      extractMessageFromLogs([
        { address: "0x0000000000000000000000000000000000000001", data, topics: [MESSAGE_TOPIC] },
      ]),
    ).toBeNull();
    expect(
      extractMessageFromLogs([
        { address: TESTNET.baseSepolia.messageTransmitterV2, data: "0x1234", topics: [MESSAGE_TOPIC] },
      ]),
    ).toBeNull();
    expect(extractMessageFromLogs([])).toBeNull();
  });

  it("only accepts 32-byte EVM transaction hashes", () => {
    expect(isEvmTxHash(`0x${"a".repeat(64)}`)).toBe(true);
    expect(isEvmTxHash(`0x${"a".repeat(63)}`)).toBe(false);
    expect(isEvmTxHash("0x1234")).toBe(false);
    expect(isEvmTxHash(`0x${"g".repeat(64)}`)).toBe(false);
  });
});
