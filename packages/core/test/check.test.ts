import { describe, expect, it, vi } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { runChecks, type CheckId, type TransferRequest } from "../src/check.js";
import { TESTNET } from "../src/config.js";
import type { BaseSepoliaPublicClient } from "../src/evm.js";

const RECIPIENT = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey();
const EVM = "0x541F9C129f5F266141099B432217BC2D185454C3";
const FORWARDER = TESTNET.stellar.cctpForwarder;

const ALL_IDS: CheckId[] = [
  "mintRecipient",
  "destinationCaller",
  "forwardRecipientHookData",
  "addressFormat",
  "amount",
  "balance",
  "recipientAccountExists",
  "usdcTrustline",
];

function validRequest(overrides: Partial<TransferRequest> = {}): TransferRequest {
  return {
    amount: "1",
    forwardRecipient: RECIPIENT,
    mintRecipient: FORWARDER,
    destinationCaller: FORWARDER,
    evmAddress: EVM,
    ...overrides,
  };
}

function mockClient(opts: { usdc?: bigint; eth?: bigint; chainId?: number } = {}) {
  return {
    getChainId: vi.fn().mockResolvedValue(opts.chainId ?? 84532),
    readContract: vi.fn().mockResolvedValue(opts.usdc ?? 20_000_000n),
    getBalance: vi.fn().mockResolvedValue(opts.eth ?? 1_000_000_000_000_000n),
  } as unknown as BaseSepoliaPublicClient;
}

function accountResponse(opts: { trustline?: boolean; xlm?: string } = {}) {
  const balances: Array<Record<string, string>> = [{ asset_type: "native", balance: opts.xlm ?? "10000.0000000" }];
  if (opts.trustline ?? true) {
    balances.push({
      asset_type: "credit_alphanum4",
      asset_code: "USDC",
      asset_issuer: TESTNET.stellar.usdcAsset.issuer,
      balance: "0.0000000",
    });
  }
  return new Response(JSON.stringify({ id: RECIPIENT, account_id: RECIPIENT, sequence: "1", balances }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function fetcher(response: () => Response) {
  return vi.fn(async () => response()) as unknown as typeof fetch;
}

describe("runChecks pre-sign safety gate", () => {
  it("passes all eight checks for a funded, ready transfer and exposes normalised fields", async () => {
    const client = mockClient();
    const result = await runChecks(validRequest({ mintRecipient: TESTNET.stellar.cctpForwarder }), {
      client,
      fetchImpl: fetcher(() => accountResponse()),
    });
    expect(result.passed).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.checks.map((c) => c.id)).toEqual(ALL_IDS);
    expect(result.checks.every((c) => c.status === "pass")).toBe(true);
    expect(result.normalized).toBeDefined();
    expect(result.normalized!.amount6).toBe(1_000_000n);
    expect(result.normalized!.amountStellar7).toBe(10_000_000n);
    expect(result.normalized!.hookData.slice(0, 58)).toBe(`0x${"00".repeat(28)}`);
    expect(result.normalized!.hookData.slice(58, 66)).toBe("00000038");
    expect(client.getChainId).toHaveBeenCalled();
  });

  it("accepts the forwarder as bytes32 as well as a strkey", async () => {
    const bytes32 = resultBytes32();
    const result = await runChecks(validRequest({ mintRecipient: bytes32, destinationCaller: bytes32 }), {
      client: mockClient(),
      fetchImpl: fetcher(() => accountResponse()),
    });
    expect(result.passed).toBe(true);
    expect(result.normalized!.mintRecipientBytes32).toBe(bytes32);
  });

  it("blocks unsafe mint recipients before anything can be signed", async () => {
    const wrongBytes32 = `0x${"11".repeat(32)}`;
    const result = await runChecks(validRequest({ mintRecipient: wrongBytes32 }), {
      client: mockClient(),
      fetchImpl: fetcher(() => accountResponse()),
    });
    expect(result.passed).toBe(false);
    expect(result.normalized).toBeUndefined();
    const item = fail(result.checks, "mintRecipient");
    expect(item.detail).toMatch(/permanently stuck/);
    expect(item.fix).toMatch(/CctpForwarder/);
    // The other seven checks are still reported.
    expect(result.checks).toHaveLength(8);
  });

  it("blocks an edited destination caller", async () => {
    const zero = `0x${"0".repeat(64)}`;
    const result = await runChecks(validRequest({ destinationCaller: zero }), {
      client: mockClient(),
      fetchImpl: fetcher(() => accountResponse()),
    });
    expect(result.passed).toBe(false);
    const item = fail(result.checks, "destinationCaller");
    expect(item.detail).toMatch(/permanently stuck/);
    expect(item.fix).toMatch(/CctpForwarder/);
  });

  it("blocks malformed mint/caller/recipient/EVM inputs and gives fixes", async () => {
    const result = await runChecks(
      validRequest({ mintRecipient: "not-an-address", destinationCaller: "0x1234", forwardRecipient: "GABC", evmAddress: "0xnope" }),
      { client: mockClient(), fetchImpl: fetcher(() => accountResponse()) },
    );
    expect(result.passed).toBe(false);
    for (const id of ["mintRecipient", "destinationCaller", "forwardRecipientHookData", "addressFormat"] as CheckId[]) {
      const item = fail(result.checks, id);
      expect(item.fix).toBeTruthy();
    }
    expect(fail(result.checks, "mintRecipient").fix).toContain(FORWARDER);
  });

  it("reports a disconnected EVM wallet in addressFormat and balance", async () => {
    const result = await runChecks(
      validRequest({ evmAddress: undefined }),
      { client: mockClient(), fetchImpl: fetcher(() => accountResponse()) },
    );
    expect(result.passed).toBe(false);
    expect(fail(result.checks, "addressFormat").fix).toMatch(/Connect an EVM wallet/);
    expect(fail(result.checks, "balance").fix).toMatch(/Connect your EVM wallet/);
    expect(result.checks.find((c) => c.id === "recipientAccountExists")!.status).toBe("pass");
  });

  it.each([
    ["0", /greater than 0/],
    ["-1", /positive decimal/],
    ["1.1234567", /at most 6 digits/],
    ["1e3", /positive decimal/],
    ["", /Enter a USDC amount/],
    ["10000000.000001", /per-burn limit/],
  ])("blocks invalid amount %j", async (amount, pattern) => {
    const result = await runChecks(validRequest({ amount }), {
      client: mockClient(),
      fetchImpl: fetcher(() => accountResponse()),
    });
    expect(result.passed).toBe(false);
    const item = fail(result.checks, "amount");
    expect(item.detail).toMatch(pattern);
    expect(item.fix).toBeTruthy();
  });

  it("blocks insufficient USDC balance and says how to fund it", async () => {
    const result = await runChecks(validRequest({ amount: "5" }), {
      client: mockClient({ usdc: 4_999_999n }),
      fetchImpl: fetcher(() => accountResponse()),
    });
    expect(result.passed).toBe(false);
    const item = fail(result.checks, "balance");
    expect(item.detail).toMatch(/USDC balance is 4\.999999 USDC, need 5 USDC/);
    expect(item.fix).toMatch(/faucet\.circle\.com/);
  });

  it("blocks a wallet with no ETH for gas", async () => {
    const result = await runChecks(validRequest(), {
      client: mockClient({ eth: 0n }),
      fetchImpl: fetcher(() => accountResponse()),
    });
    const item = fail(result.checks, "balance");
    expect(item.detail).toMatch(/ETH balance is 0/);
    expect(item.fix).toMatch(/Base Sepolia ETH/);
  });

  it("blames the connected RPC if the chain is not Base Sepolia", async () => {
    const result = await runChecks(validRequest(), {
      client: mockClient({ chainId: 1 }),
      fetchImpl: fetcher(() => accountResponse()),
    });
    expect(fail(result.checks, "balance").detail).toMatch(/expected Base Sepolia \(84532\)/);
  });

  it("blocks a missing Stellar account and explains how to fund it", async () => {
    const result = await runChecks(validRequest(), {
      client: mockClient(),
      fetchImpl: fetcher(() => new Response(JSON.stringify({ title: "Resource Missing" }), { status: 404 })),
    });
    expect(result.passed).toBe(false);
    const account = fail(result.checks, "recipientAccountExists");
    expect(account.detail).toMatch(/does not exist/);
    expect(account.fix).toMatch(/Friendbot/);
    const trust = fail(result.checks, "usdcTrustline");
    expect(trust.detail).toMatch(/does not exist yet/);
    expect(trust.fix).toMatch(/add the USDC trustline/);
  });

  it("blocks a recipient without the USDC trustline and says how to add it", async () => {
    const result = await runChecks(validRequest(), {
      client: mockClient(),
      fetchImpl: fetcher(() => accountResponse({ trustline: false })),
    });
    expect(result.passed).toBe(false);
    expect(result.checks.find((c) => c.id === "recipientAccountExists")!.status).toBe("pass");
    const trust = fail(result.checks, "usdcTrustline");
    expect(trust.detail).toMatch(/no testnet USDC trustline/);
    expect(trust.fix).toContain(TESTNET.stellar.usdcAsset.issuer);
    expect(trust.fix).toMatch(/Rescue/);
  });

  it("reports a real Horizon failure instead of claiming the account is missing", async () => {
    const result = await runChecks(validRequest(), {
      client: mockClient(),
      fetchImpl: fetcher(() => new Response("upstream unavailable", { status: 503 })),
    });
    const account = fail(result.checks, "recipientAccountExists");
    expect(account.detail).toMatch(/Horizon account lookup failed: Horizon returned HTTP 503/);
    expect(account.fix).toMatch(/Retry/);
  });

  it("treats C… contract recipients as not needing a classic account or trustline", async () => {
    const result = await runChecks(validRequest({ forwardRecipient: FORWARDER }), {
      client: mockClient(),
      fetchImpl: vi.fn(async () => { throw new Error("Horizon should not be called for C recipients"); }) as unknown as typeof fetch,
    });
    expect(result.passed).toBe(true);
    expect(result.checks.find((c) => c.id === "recipientAccountExists")!.detail).toMatch(/Contract recipient/);
    expect(result.checks.find((c) => c.id === "usdcTrustline")!.detail).toMatch(/not required/);
  });
});

function fail(checks: Awaited<ReturnType<typeof runChecks>>["checks"], id: CheckId) {
  const item = checks.find((c) => c.id === id);
  if (!item) throw new Error(`missing check ${id}`);
  expect(item.status).toBe("fail");
  return item;
}

function resultBytes32() {
  // CctpForwarder's bytes32 form, verified on-chain in scripts/verify-config.
  return "0x3de86ac50b47eaf2840fe23e48179551660fd1072fba6f445d4a6bd7af4ab93e" as const;
}
