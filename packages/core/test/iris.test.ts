import { describe, expect, it, vi } from "vitest";
import { IrisApiError, fetchIrisMessages, isAttestationReady, pollAttestation, type IrisMessage } from "../src/iris.js";

const HASH = `0x${"11".repeat(32)}`;

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("Circle Iris attestation client", () => {
  it("builds the documented GET /v2/messages/{sourceDomain}?transactionHash=… request", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ messages: [], sourceTxHash: HASH })) as unknown as typeof fetch;
    const result = await fetchIrisMessages({ sourceDomain: 6, transactionHash: HASH, baseUrl: "https://iris.example/", fetchImpl });
    expect(result.found).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://iris.example/v2/messages/6?transactionHash=${HASH}`,
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("returns found:false on HTTP 404 (normal while Iris indexes the burn)", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ code: 404, message: "Not found" }, 404)) as unknown as typeof fetch;
    const result = await fetchIrisMessages({ sourceDomain: 6, transactionHash: HASH, fetchImpl });
    expect(result).toEqual({ found: false, status: 404 });
  });

  it("throws IrisApiError with the real status and an explicit rate-limit hint on 429", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ code: 429, message: "Too many requests" }, 429)) as unknown as typeof fetch;
    await expect(fetchIrisMessages({ sourceDomain: 6, transactionHash: HASH, fetchImpl })).rejects.toMatchObject({
      name: "IrisApiError",
      status: 429,
    });
    await expect(fetchIrisMessages({ sourceDomain: 6, transactionHash: HASH, fetchImpl })).rejects.toThrow(/five minutes/);
  });

  it("recognises only complete messages with non-empty message and attestation", () => {
    expect(isAttestationReady({ status: "complete", message: "0x1234", attestation: "0xabcd" })).toBe(true);
    expect(isAttestationReady({ status: "pending_confirmations", message: "0x1234", attestation: "0xabcd" })).toBe(false);
    expect(isAttestationReady({ status: "complete", message: "0x", attestation: "0xabcd" })).toBe(false);
    expect(isAttestationReady({ status: "complete", message: "0x1234", attestation: "PENDING" })).toBe(false);
    expect(isAttestationReady({ status: "complete", message: "0x1234", attestation: null })).toBe(false);
    expect(isAttestationReady(undefined)).toBe(false);
  });

  it("polls through 404 and pending_confirmations until the attestation is complete", async () => {
    const responses: Array<() => Response> = [
      () => jsonResponse({ code: 404, message: "Not found" }, 404),
      () => jsonResponse({ messages: [{ status: "pending_confirmations", message: "0x", attestation: "PENDING" }], sourceTxHash: HASH }),
      () => jsonResponse({ messages: [{ status: "complete", message: "0x1234", attestation: "0xabcd", forwardState: "PENDING" }], sourceTxHash: HASH }),
    ];
    let i = 0;
    const fetchImpl = vi.fn(async () => responses[Math.min(i++, responses.length - 1)]!()) as unknown as typeof fetch;
    const updates: string[] = [];
    const sleep = vi.fn(async () => {});
    const result = await pollAttestation({
      sourceDomain: 6,
      transactionHash: HASH,
      fetchImpl,
      intervalMs: 5_000,
      timeoutMs: 60_000,
      sleep,
      onUpdate: (u) => updates.push(u.reason),
    });
    expect(result.status).toBe("complete");
    if (result.status === "complete") {
      expect(result.attempts).toBe(3);
      expect(result.messageHex).toBe("0x1234");
      expect(result.attestationHex).toBe("0xabcd");
    }
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(5_000);
    expect(updates[0]).toMatch(/not indexed/);
    expect(updates[1]).toMatch(/pending_confirmations/);
  });

  it("returns pending on timeout without inventing an attestation", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ messages: [{ status: "pending_confirmations", message: "0x", attestation: "PENDING", delayReason: null }], sourceTxHash: HASH }),
    ) as unknown as typeof fetch;
    // Fake clock: first check at t=0, deadline 1000ms, one wait of 1000ms, second check sees deadline passed.
    let now = 0;
    const dateSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    const sleep = vi.fn(async (ms: number) => {
      now += ms;
    });
    const result = await pollAttestation({
      sourceDomain: 6,
      transactionHash: HASH,
      fetchImpl,
      intervalMs: 1_000,
      timeoutMs: 1_000,
      sleep,
    });
    dateSpy.mockRestore();
    expect(result.status).toBe("pending");
    if (result.status === "pending") {
      expect(result.attempts).toBe(2);
      expect(result.irisStatus).toBe("pending_confirmations");
    }
  });

  it("does not swallow non-404 HTTP errors", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ message: "boom" }, 500)) as unknown as typeof fetch;
    await expect(
      pollAttestation({ sourceDomain: 6, transactionHash: HASH, fetchImpl, sleep: async () => {} }),
    ).rejects.toBeInstanceOf(IrisApiError);
  });
});

export type { IrisMessage };
