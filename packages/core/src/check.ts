import { isAddress, type Address } from "viem";
import { parseUsdcAmount, formatUsdc, formatUnits, cctpAmountToStellarSubunits } from "./amount.js";
import { TESTNET } from "./config.js";
import {
  assertBaseSepolia,
  createBaseSepoliaPublicClient,
  readEvmEthBalance,
  readEvmUsdcBalance,
  type BaseSepoliaPublicClient,
} from "./evm.js";
import {
  buildCctpForwarderHookData,
  forwardRecipientKind,
  isForwardRecipient,
  normalizeBytes32Input,
  parseCctpForwarderHookData,
} from "./hook.js";
import { fetchStellarAccount, resolveForwardRecipient, type StellarAccountInfo } from "./stellar.js";
import type { Hex } from "./bytes.js";

export type CheckId =
  | "mintRecipient"
  | "destinationCaller"
  | "forwardRecipientHookData"
  | "addressFormat"
  | "amount"
  | "balance"
  | "recipientAccountExists"
  | "usdcTrustline";

export interface TransferRequest {
  /** Human USDC amount, e.g. "1" or "0.25". */
  amount: string;
  /** Final Stellar recipient (G…, M…, or C…) encoded in hook data. */
  forwardRecipient: string;
  /** Stellar CctpForwarder strkey or its 0x-prefixed bytes32 form. */
  mintRecipient: string;
  /** Stellar CctpForwarder strkey or its 0x-prefixed bytes32 form. */
  destinationCaller: string;
  /** Connected EVM burner. Optional so checks can report it as missing. */
  evmAddress?: string;
}

export interface CheckResult {
  id: CheckId;
  label: string;
  status: "pass" | "fail";
  detail: string;
  /** Present on failures: how to fix it. */
  fix?: string;
}

export interface NormalizedTransfer {
  evmAddress: Address;
  amount6: bigint;
  amountStellar7: bigint;
  forwardRecipient: string;
  mintRecipientBytes32: Hex;
  destinationCallerBytes32: Hex;
  hookData: Hex;
}

export interface TransferChecks {
  passed: boolean;
  checkedAt: string;
  checks: CheckResult[];
  failures: CheckResult[];
  /** Populated only when every check passed. */
  normalized?: NormalizedTransfer;
}

export interface CheckDeps {
  client?: BaseSepoliaPublicClient;
  horizonUrl?: string;
  fetchImpl?: typeof fetch;
}

class CheckFailure extends Error {
  constructor(
    readonly detail: string,
    readonly fix: string,
  ) {
    super(detail);
  }
}

const FORWARDER = TESTNET.stellar.cctpForwarder;
const FORWARDER_BYTES32 = normalizeBytes32Input(FORWARDER)!;

function runCheck(
  id: CheckId,
  label: string,
  fn: () => Promise<{ detail: string }> | { detail: string },
): Promise<CheckResult> {
  return Promise.resolve()
    .then(fn)
    .then(({ detail }): CheckResult => ({ id, label, status: "pass", detail }))
    .catch((error: unknown): CheckResult => {
      if (error instanceof CheckFailure) {
        return { id, label, status: "fail", detail: error.detail, fix: error.fix };
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        id,
        label,
        status: "fail",
        detail: `Check could not complete: ${message}`,
        fix: "Retry the check. If this persists, verify your RPC/network connection and the inputs above.",
      };
    });
}

/**
 * LandingCheck's pre-sign safety gate. Every failure includes a concrete fix.
 * This function never throws for bad input or network failures; it returns a
 * failing check list instead. Nothing here broadcasts a transaction.
 */
export async function runChecks(request: TransferRequest, deps: CheckDeps = {}): Promise<TransferChecks> {
  const evmInput = (request.evmAddress ?? "").trim();
  const forwardRecipient = request.forwardRecipient.trim();
  const mintInput = request.mintRecipient.trim();
  const callerInput = request.destinationCaller.trim();
  const normalizedMint = normalizeBytes32Input(mintInput);
  const normalizedCaller = normalizeBytes32Input(callerInput);
  const validEvm = isAddress(evmInput) ? (evmInput as Address) : null;
  const validForward = isForwardRecipient(forwardRecipient);

  let amount6: bigint | null = null;
  let amountError: string | null = null;
  try {
    amount6 = parseUsdcAmount(request.amount);
  } catch (error) {
    amountError = error instanceof Error ? error.message : String(error);
  }

  let hookData: Hex | null = null;
  let hookError: string | null = null;
  if (!validForward) {
    hookError = "forwardRecipient is not a valid Stellar G…, M…, or C… strkey";
  } else {
    try {
      const built = buildCctpForwarderHookData(forwardRecipient);
      const parsed = parseCctpForwarderHookData(built);
      if (parsed.forwardRecipient !== forwardRecipient) {
        throw new Error("embedded recipient does not match the form value");
      }
      if (parsed.version !== 0) throw new Error("hook version is not 0");
      hookData = built;
    } catch (error) {
      hookError = error instanceof Error ? error.message : String(error);
    }
  }

  const checks: CheckResult[] = [];

  // 1. mint recipient
  checks.push(
    await runCheck("mintRecipient", "Mint recipient", () => {
      if (!normalizedMint) {
        throw new CheckFailure(
          `"${mintInput || "(empty)"}" is not a CctpForwarder strkey or bytes32.`,
          `Paste the CctpForwarder contract ${FORWARDER} (or its bytes32 form ${FORWARDER_BYTES32}).`,
        );
      }
      if (normalizedMint !== FORWARDER_BYTES32) {
        throw new CheckFailure(
          `Mint recipient is ${normalizedMint}, not CctpForwarder (${FORWARDER_BYTES32}). Circle: minted USDC would not reach the forwarder and funds become permanently stuck.`,
          `Set Mint recipient back to CctpForwarder: ${FORWARDER}.`,
        );
      }
      return { detail: `Equals CctpForwarder (${FORWARDER}).` };
    }),
  );

  // 2. destination caller
  checks.push(
    await runCheck("destinationCaller", "Destination caller", () => {
      if (!normalizedCaller) {
        throw new CheckFailure(
          `"${callerInput || "(empty)"}" is not a CctpForwarder strkey or bytes32.`,
          `Paste the CctpForwarder contract ${FORWARDER} (or its bytes32 form ${FORWARDER_BYTES32}).`,
        );
      }
      if (normalizedCaller !== FORWARDER_BYTES32) {
        throw new CheckFailure(
          `Destination caller is ${normalizedCaller}, not CctpForwarder (${FORWARDER_BYTES32}). Circle: the forwarder could not complete the transfer and funds become permanently stuck.`,
          `Set Destination caller back to CctpForwarder: ${FORWARDER}.`,
        );
      }
      return { detail: `Equals CctpForwarder (${FORWARDER}).` };
    }),
  );

  // 3. forwardRecipient hook data
  checks.push(
    await runCheck("forwardRecipientHookData", "forwardRecipient hook data", () => {
      if (!hookData) {
        throw new CheckFailure(
          `Cannot encode hook data: ${hookError ?? "invalid forward recipient"}.`,
          "Enter the final Stellar recipient as a valid G…, M…, or C… strkey. G/M recipients need a USDC trustline.",
        );
      }
      const parsed = parseCctpForwarderHookData(hookData);
      return {
        detail: `Version ${parsed.version}, ${hookData.length / 2} bytes, zero magic, embeds ${parsed.forwardRecipient} (${parsed.recipientKind}…), no trailing bytes.`,
      };
    }),
  );

  // 4. address format
  checks.push(
    await runCheck("addressFormat", "Address format", () => {
      const problems: string[] = [];
      const fixes: string[] = [];
      if (!validEvm) {
        problems.push(evmInput ? `EVM address "${evmInput}" is invalid` : "EVM wallet is not connected");
        fixes.push("Connect an EVM wallet on Base Sepolia (0x + 40 hex characters)");
      }
      if (!validForward) {
        problems.push("forward recipient is not a valid G…/M…/C… strkey");
        fixes.push("Use a valid Stellar recipient strkey with a correct checksum");
      }
      if (!normalizedMint) {
        problems.push("mint recipient is malformed");
        fixes.push("Paste the CctpForwarder strkey or bytes32");
      }
      if (!normalizedCaller) {
        problems.push("destination caller is malformed");
        fixes.push("Paste the CctpForwarder strkey or bytes32");
      }
      if (problems.length > 0) {
        throw new CheckFailure(`${problems.join("; ")}.`, `${fixes.join("; ")}.`);
      }
      return {
        detail: `EVM ${validEvm}; Stellar recipient ${forwardRecipient} (${forwardRecipientKind(forwardRecipient)}…); both CCTP bytes32 fields are well-formed.`,
      };
    }),
  );

  // 5. amount
  checks.push(
    await runCheck("amount", "Amount", () => {
      if (amountError || amount6 === null) {
        throw new CheckFailure(
          amountError ?? "Amount could not be parsed.",
          "Enter a positive USDC amount with up to 6 decimal places, e.g. 1 or 0.25.",
        );
      }
      if (amount6 <= 0n) {
        throw new CheckFailure("Amount must be greater than 0 USDC.", "Enter an amount such as 1 or 0.25.");
      }
      const maxSubunits = TESTNET.maxBurnUsdc * 10n ** 6n;
      if (amount6 > maxSubunits) {
        throw new CheckFailure(
          `Amount ${formatUsdc(amount6)} exceeds Circle's ${formatUsdc(TESTNET.maxBurnUsdc)} per-burn limit.`,
          `Send at most ${formatUsdc(TESTNET.maxBurnUsdc)} per transfer or split the transfer.`,
        );
      }
      return {
        detail: `${formatUsdc(amount6)} = ${amount6} Base Sepolia subunits (6 decimals) → ${cctpAmountToStellarSubunits(amount6)} Stellar units (7 decimals).`,
      };
    }),
  );

  // 6. EVM balance (USDC + gas ETH)
  checks.push(
    await runCheck("balance", "Balance", async () => {
      if (!validEvm) {
        throw new CheckFailure(
          "No valid EVM address to check on Base Sepolia.",
          "Connect your EVM wallet on Base Sepolia, then run Check again.",
        );
      }
      if (amount6 === null) {
        throw new CheckFailure(
          "Cannot compare your balance until the amount is valid.",
          "Fix the amount field, then run Check again.",
        );
      }
      const client = deps.client ?? createBaseSepoliaPublicClient();
      try {
        await assertBaseSepolia(client);
        const [usdc, eth] = await Promise.all([readEvmUsdcBalance(client, validEvm), readEvmEthBalance(client, validEvm)]);
        const issues: string[] = [];
        if (usdc < amount6) {
          issues.push(`USDC balance is ${formatUsdc(usdc)}, need ${formatUsdc(amount6)}`);
        }
        if (eth === 0n) {
          issues.push("Base Sepolia ETH balance is 0, so there is no gas for approve/burn");
        }
        if (issues.length > 0) {
          throw new CheckFailure(
            `${issues.join("; ")}.`,
            "Fund the EVM wallet on Base Sepolia: testnet USDC from https://faucet.circle.com (select Base Sepolia) and Base Sepolia ETH for gas.",
          );
        }
        return {
          detail: `Base Sepolia: ${formatUsdc(usdc)} (need ${formatUsdc(amount6)}); ${formatUnits(eth, 18)} ETH for gas.`,
        };
      } catch (error) {
        if (error instanceof CheckFailure) throw error;
        const message = error instanceof Error ? error.message : String(error);
        throw new CheckFailure(
          `Base Sepolia balance query failed: ${message}`,
          "Retry the check. If it keeps failing, verify BASE_SEPOLIA_RPC_URL / network access.",
        );
      }
    }),
  );

  // Shared Horizon lookup for checks 7 and 8.
  let accountInfo: StellarAccountInfo | null = null;
  let accountError: string | null = null;
  if (validForward) {
    try {
      const resolved = resolveForwardRecipient(forwardRecipient);
      if (resolved.needsTrustline && resolved.account) {
        accountInfo = await fetchStellarAccount(resolved.account, deps.horizonUrl, deps.fetchImpl);
      }
    } catch (error) {
      accountError = error instanceof Error ? error.message : String(error);
    }
  }

  // 7. recipient account exists
  checks.push(
    await runCheck("recipientAccountExists", "Recipient account exists", () => {
      if (!validForward) {
        throw new CheckFailure(
          "Cannot check the recipient account because the forward recipient address is invalid.",
          "Fix the Stellar recipient field (G…, M…, or C… strkey), then run Check again.",
        );
      }
      const resolved = resolveForwardRecipient(forwardRecipient);
      if (!resolved.needsTrustline) {
        return { detail: "Contract recipient (C…): no classic Stellar account is required." };
      }
      if (accountError) {
        throw new CheckFailure(
          `Horizon account lookup failed: ${accountError}`,
          "Retry the check and verify STELLAR_HORIZON_URL / network access.",
        );
      }
      const info = accountInfo!;
      if (resolved.kind === "M") {
        if (!info.exists) {
          throw new CheckFailure(
            `Underlying account ${resolved.account} for muxed recipient ${resolved.input} does not exist on Stellar Testnet.`,
            `Fund ${resolved.account} with XLM via Friendbot (${TESTNET.stellar.friendbotUrl}?addr=${resolved.account}) or Stellar Lab, then run Check again.`,
          );
        }
        return { detail: `Underlying account ${resolved.account} exists (XLM balance ${info.xlmBalance ?? "unknown"}).` };
      }
      if (!info.exists) {
        throw new CheckFailure(
          `Recipient account ${resolved.account} does not exist on Stellar Testnet.`,
          `Fund ${resolved.account} with XLM via Friendbot (${TESTNET.stellar.friendbotUrl}?addr=${resolved.account}) or Stellar Lab (https://lab.stellar.org/account/fund), then run Check again.`,
        );
      }
      return { detail: `Account ${resolved.account} exists on Stellar Testnet (XLM balance ${info.xlmBalance ?? "unknown"}).` };
    }),
  );

  // 8. USDC trustline
  checks.push(
    await runCheck("usdcTrustline", "USDC trustline", () => {
      if (!validForward) {
        throw new CheckFailure(
          "Cannot check the USDC trustline because the forward recipient address is invalid.",
          "Fix the Stellar recipient field, then run Check again.",
        );
      }
      const resolved = resolveForwardRecipient(forwardRecipient);
      if (!resolved.needsTrustline) {
        return { detail: "Contract recipient (C…): classic USDC trustlines are not required." };
      }
      if (accountError) {
        throw new CheckFailure(
          `Horizon account lookup failed: ${accountError}`,
          "Retry the check and verify STELLAR_HORIZON_URL / network access.",
        );
      }
      const info = accountInfo!;
      if (!info.exists) {
        throw new CheckFailure(
          `Account ${resolved.account} does not exist yet, so it cannot hold USDC.`,
          `First fund ${resolved.account} with XLM (Friendbot or Stellar Lab), then add the USDC trustline from the recipient wallet and run Check again.`,
        );
      }
      if (!info.usdcTrustline) {
        throw new CheckFailure(
          `${resolved.kind === "M" ? `Underlying account ${resolved.account}` : `Account ${resolved.account}`} has no testnet USDC trustline; mint_and_forward would fail.`,
          `Open the recipient wallet and add a USDC trustline (asset USDC, issuer ${TESTNET.stellar.usdcAsset.issuer})${resolved.kind === "M" ? ` on ${resolved.account}` : ""}. If a transfer was already burned, Rescue can add it and then mint.`,
        );
      }
      return {
        detail: `Testnet USDC trustline exists for ${resolved.account}${info.usdcBalance ? ` (balance ${info.usdcBalance} USDC)` : ""}.`,
      };
    }),
  );

  const failures = checks.filter((c) => c.status === "fail");
  const passed = failures.length === 0;
  const result: TransferChecks = {
    passed,
    checkedAt: new Date().toISOString(),
    checks,
    failures,
  };

  if (passed && validEvm && amount6 !== null && normalizedMint && normalizedCaller && hookData) {
    result.normalized = {
      evmAddress: validEvm,
      amount6,
      amountStellar7: cctpAmountToStellarSubunits(amount6),
      forwardRecipient,
      mintRecipientBytes32: normalizedMint,
      destinationCallerBytes32: normalizedCaller,
      hookData,
    };
  }
  return result;
}
