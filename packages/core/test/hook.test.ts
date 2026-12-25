import { describe, expect, it } from "vitest";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import {
  buildCctpForwarderHookData,
  contractStrkeyToBytes32,
  forwardRecipientKind,
  normalizeBytes32Input,
  parseCctpForwarderHookData,
} from "../src/hook.js";
import { TESTNET } from "../src/config.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "../src/bytes.js";

const G = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey();
const FORWARDER = TESTNET.stellar.cctpForwarder;

describe("CCTP Forwarder hook data", () => {
  it("matches Circle's documented byte layout for a G… recipient", () => {
    const hook = buildCctpForwarderHookData(G);
    const recipientHex = bytesToHex(utf8ToBytes(G)).slice(2);
    // 24 zero magic + version 0 (4) + length 56 (4) = first 32 bytes zero except 0x38.
    // 24 zero magic + version 0 (4) = 28 zero bytes, then length 56 (0x38).
    expect(hook.slice(0, 58)).toBe(`0x${"00".repeat(28)}`);
    expect(hook.slice(58, 66)).toBe("00000038");
    expect(hook.slice(66)).toBe(recipientHex);
    expect((hook.length - 2) / 2).toBe(32 + 56);
  });

  it("round-trips G, C, and M recipients without trailing bytes", () => {
    const contractHook = buildCctpForwarderHookData(FORWARDER);
    expect(parseCctpForwarderHookData(contractHook)).toMatchObject({
      version: 0,
      forwardRecipient: FORWARDER,
      recipientKind: "C",
      trailingLength: 0,
      trailingHex: "0x",
    });
    expect(parseCctpForwarderHookData(buildCctpForwarderHookData(G))).toMatchObject({
      forwardRecipient: G,
      recipientKind: "G",
    });

    // Build an M… strkey from the same underlying ed25519 key: 32 key bytes + 8 id bytes.
    const underlying = StrKey.decodeEd25519PublicKey(G);
    const muxed = StrKey.encodeMed25519PublicKey(Buffer.concat([Buffer.from(underlying), Buffer.alloc(8, 1)]));
    expect(muxed.startsWith("M")).toBe(true);
    expect(parseCctpForwarderHookData(buildCctpForwarderHookData(muxed))).toMatchObject({
      forwardRecipient: muxed,
      recipientKind: "M",
    });
  });

  it("keeps optional trailing integrator bytes", () => {
    const hook = buildCctpForwarderHookData(G);
    const withTrailing = `${hook}deadbeef` as const;
    expect(parseCctpForwarderHookData(withTrailing)).toMatchObject({
      forwardRecipient: G,
      trailingLength: 4,
      trailingHex: "0xdeadbeef",
    });
  });

  it("rejects invalid recipients and checksums", () => {
    expect(() => buildCctpForwarderHookData("GABC")).toThrow(/Invalid forward recipient/);
    const badChecksum = `${G.slice(0, -1)}${G.endsWith("A") ? "B" : "A"}`;
    expect(() => buildCctpForwarderHookData(badChecksum)).toThrow(/Invalid forward recipient/);
    expect(forwardRecipientKind("S...")).toBeNull();
  });

  it("rejects malformed hook data with specific errors", () => {
    const good = hexToBytes(buildCctpForwarderHookData(G));
    expect(() => parseCctpForwarderHookData(good.subarray(0, 31))).toThrow(/too short/);

    const badMagic = good.slice();
    badMagic[0] = 1;
    expect(() => parseCctpForwarderHookData(badMagic)).toThrow(/magic bytes/);

    const badVersion = good.slice();
    badVersion[27] = 1;
    expect(() => parseCctpForwarderHookData(badVersion)).toThrow(/version 1/);

    const badLength = good.slice();
    badLength[31] = 99;
    expect(() => parseCctpForwarderHookData(badLength)).toThrow(/declares 99/);

    const badRecipient = good.slice();
    badRecipient[40] = 0x21;
    expect(() => parseCctpForwarderHookData(badRecipient)).toThrow(/invalid forwardRecipient strkey/);
  });
});

describe("bytes32 normalisation", () => {
  it("converts CctpForwarder strkey to its bytes32 form", () => {
    const bytes32 = contractStrkeyToBytes32(FORWARDER);
    expect(bytes32).toMatch(/^0x[0-9a-f]{64}$/);
    expect(normalizeBytes32Input(FORWARDER)).toBe(bytes32);
    expect(normalizeBytes32Input(bytes32.toUpperCase().replace("0X", "0x"))).toBe(bytes32);
    expect(normalizeBytes32Input(G)).toBeNull();
    expect(normalizeBytes32Input("0x1234")).toBeNull();
  });
});
