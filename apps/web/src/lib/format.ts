export function shortenMiddle(value: string, head = 6, tail = 4): string {
  const trimmed = value.trim();
  if (trimmed.length <= head + tail + 1) return trimmed;
  return `${trimmed.slice(0, head)}…${trimmed.slice(-tail)}`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    // viem wraps RPC errors; keep the useful shortMessage plus details when present.
    const extra = error as Error & { shortMessage?: string; details?: string };
    if (extra.shortMessage && !error.message.includes(extra.shortMessage)) {
      return [extra.shortMessage, extra.details].filter(Boolean).join(" — ");
    }
    return error.message;
  }
  if (typeof error === "string" && error.trim()) return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export function isBurnHash(value: string): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(value.trim());
}

/** Format a JS bigint of base units into a decimal string without floating point. */
export function formatBaseUnits(value: bigint, decimals: number): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const fraction = (abs % base).toString().padStart(decimals, "0");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}
