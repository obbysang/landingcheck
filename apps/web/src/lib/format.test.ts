import { describe, expect, it } from "vitest";
import { errorMessage, formatBaseUnits, isBurnHash, shortenMiddle } from "./format";
import {
  RESCUE_STEPS,
  RESCUE_STATUS,
  TRANSFER_STEPS,
  applyRescueProgress,
  applyTransferStep,
  chainLabel,
  initialRescueSteps,
  initialTransferSteps,
  statusLabel,
} from "./steps";

describe("format helpers", () => {
  it("shortens long hashes and addresses without touching short strings", () => {
    const hash = "0x" + "ab".repeat(32);
    expect(shortenMiddle(hash, 6, 4)).toBe("0xabab…abab");
    expect(shortenMiddle("0x1234", 6, 4)).toBe("0x1234");
  });

  it("validates burn transaction hashes", () => {
    expect(isBurnHash("0x" + "12".repeat(32))).toBe(true);
    expect(isBurnHash("0x1234")).toBe(false);
    expect(isBurnHash("12".repeat(32))).toBe(false);
    expect(isBurnHash("0x" + "zz".repeat(32))).toBe(false);
  });

  it("formats base units without floating point", () => {
    expect(formatBaseUnits(1_000_000n, 6)).toBe("1.000000");
    expect(formatBaseUnits(10_000_000n, 7)).toBe("1.0000000");
    expect(formatBaseUnits(-1_500_000n, 6)).toBe("-1.500000");
    expect(formatBaseUnits(0n, 6)).toBe("0.000000");
  });

  it("surfaces shortMessage and details from viem-style errors", () => {
    const error = Object.assign(new Error("long rpc failure"), {
      shortMessage: "Insufficient funds",
      details: "balance 0",
    });
    expect(errorMessage(error)).toBe("Insufficient funds — balance 0");
    expect(errorMessage("plain")).toBe("plain");
  });
});

describe("step helpers", () => {
  it("starts every transfer and rescue step idle", () => {
    const transfer = initialTransferSteps();
    for (const step of TRANSFER_STEPS) expect(transfer[step.id].status).toBe("idle");
    const rescue = initialRescueSteps();
    for (const step of RESCUE_STEPS) expect(rescue[step.id].status).toBe("idle");
  });

  it("applies transfer step events and keeps earlier hashes/links", () => {
    let state = initialTransferSteps();
    state = applyTransferStep(state, {
      type: "step",
      step: "burn",
      status: "waiting",
      detail: "Burn submitted",
      hash: "0x" + "ab".repeat(32),
      explorerUrl: "https://example.test/tx/1",
      chain: "base-sepolia",
    });
    state = applyTransferStep(state, {
      type: "step",
      step: "burn",
      status: "success",
      detail: "Burn confirmed",
      hash: "0x" + "ab".repeat(32),
      explorerUrl: "https://example.test/tx/1",
      chain: "base-sepolia",
    });
    expect(state.burn.status).toBe("success");
    expect(state.burn.explorerUrl).toBe("https://example.test/tx/1");
    expect(state.mint.status).toBe("idle");
  });

  it("applies rescue progress events", () => {
    let state = initialRescueSteps();
    state = applyRescueProgress(state, {
      step: "trustline",
      status: "success",
      detail: "Trustline added",
      hash: "abc",
      explorerUrl: "https://example.test/stellar/abc",
      chain: "stellar",
    });
    expect(state.trustline.status).toBe("success");
    expect(state.trustline.explorerUrl).toBe("https://example.test/stellar/abc");
    expect(state.inspect.status).toBe("idle");
  });

  it("describes statuses and chains for display", () => {
    expect(statusLabel("waiting")).toBe("Waiting");
    expect(statusLabel("success")).toBe("Confirmed");
    expect(chainLabel("base-sepolia")).toBe("Base Sepolia explorer");
    expect(chainLabel("stellar")).toBe("Stellar Expert");
    expect(chainLabel("circle")).toBe("Circle Iris");
    expect(chainLabel(undefined)).toBeNull();
  });

  it("covers every rescue state with copy", () => {
    const states = ["completed", "ready_to_mint", "needs_trustline", "attestation_pending", "recipient_account_missing", "unrecoverable"] as const;
    for (const state of states) {
      expect(RESCUE_STATUS[state].label.length).toBeGreaterThan(0);
      expect(RESCUE_STATUS[state].blurb.length).toBeGreaterThan(10);
    }
  });
});
