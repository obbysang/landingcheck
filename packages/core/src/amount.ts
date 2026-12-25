import { TESTNET } from "./config.js";

export const USDC_DECIMALS = TESTNET.evmDecimals;
export const STELLAR_USDC_DECIMALS = TESTNET.stellarDecimals;

const AMOUNT_RE = /^\d+(?:\.\d+)?$/;

/**
 * Parse a human USDC amount into Base Sepolia six-decimal subunits.
 * No floating point is used. Rejects empty, negative, exponent, comma, and
 * more than six fractional digits.
 */
export function parseUsdcAmount(input: string): bigint {
  const value = input.trim();
  if (!value) throw new Error("Enter a USDC amount");
  if (!AMOUNT_RE.test(value)) {
    throw new Error("Amount must be a positive decimal number such as 1 or 0.25 (no commas, signs, or exponents)");
  }
  const [whole = "0", frac = ""] = value.split(".");
  if (frac.length > USDC_DECIMALS) {
    throw new Error(`Base Sepolia USDC has ${USDC_DECIMALS} decimals; use at most ${USDC_DECIMALS} digits after the dot`);
  }
  const subunits = BigInt(whole) * 10n ** BigInt(USDC_DECIMALS) + BigInt((frac + "0".repeat(USDC_DECIMALS)).slice(0, USDC_DECIMALS));
  return subunits;
}

/** Format integer subunits with a fixed number of decimals, trimming trailing zeros. */
export function formatUnits(subunits: bigint, decimals: number): string {
  const negative = subunits < 0n;
  const abs = negative ? -subunits : subunits;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  const text = frac ? `${whole}.${frac}` : `${whole}`;
  return negative ? `-${text}` : text;
}

export function formatUsdc(subunits: bigint, decimals: number = USDC_DECIMALS): string {
  return `${formatUnits(subunits, decimals)} USDC`;
}

/**
 * CCTP message amounts are always six-decimal subunits. When Stellar is the
 * destination, the Stellar mint scales them by 10 into seven-decimal SAC units.
 */
export function cctpAmountToStellarSubunits(amount6: bigint): bigint {
  if (amount6 < 0n) throw new Error("Amount cannot be negative");
  return amount6 * 10n;
}
