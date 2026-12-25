import { describe, expect, it } from "vitest";
import {
  cctpAmountToStellarSubunits,
  formatUnits,
  formatUsdc,
  parseUsdcAmount,
} from "../src/amount.js";

describe("USDC amount parsing", () => {
  it("parses whole and fractional USDC to six-decimal base units", () => {
    expect(parseUsdcAmount("1")).toBe(1_000_000n);
    expect(parseUsdcAmount("0.25")).toBe(250_000n);
    expect(parseUsdcAmount("0.000001")).toBe(1n);
    expect(parseUsdcAmount(" 12.345678 ")).toBe(12_345_678n);
    expect(parseUsdcAmount("0")).toBe(0n);
  });

  it("rejects more than six decimals instead of rounding", () => {
    expect(() => parseUsdcAmount("0.0000001")).toThrow(/at most 6 digits/);
    expect(() => parseUsdcAmount("1.1234567")).toThrow(/at most 6 digits/);
  });

  it.each(["", " ", "-1", "+1", "1e6", "1,000", "1.", ".5", "abc", "0x10"])(
    "rejects invalid input %j",
    (input) => {
      expect(() => parseUsdcAmount(input)).toThrow();
    },
  );

  it("scales CCTP six-decimal amounts by 10 for Stellar's seven-decimal SAC", () => {
    const amount6 = parseUsdcAmount("1.234567");
    expect(amount6).toBe(1_234_567n);
    expect(cctpAmountToStellarSubunits(amount6)).toBe(12_345_670n);
    expect(formatUnits(12_345_670n, 7)).toBe("1.234567");
    expect(formatStellar(12_345_670n)).toBe("1.234567 USDC");
  });

  it("formats without floating point and trims trailing zeros", () => {
    expect(formatUsdc(1_000_000n)).toBe("1 USDC");
    expect(formatUsdc(1_234_500n)).toBe("1.2345 USDC");
    expect(formatUsdc(1n)).toBe("0.000001 USDC");
    expect(formatUnits(10_000_000n, 18)).toBe("0.00000000001");
  });
});

function formatStellar(subunits: bigint) {
  return `${formatUnits(subunits, 7)} USDC`;
}
