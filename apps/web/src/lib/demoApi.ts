import type { Address, Hash, Hex } from "viem";

export interface DemoAccounts {
  evm: Address;
  stellarSender: string;
  stellarRecipient: string;
  stellarStuckRecipient: string;
}

export interface DemoHealth {
  ok: boolean;
  demoSignerEnabled: boolean;
  reason?: string;
  network: "testnet";
  accounts?: DemoAccounts;
  forwarder?: string;
}

async function readJson<T>(response: Response, label: string): Promise<T> {
  const text = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(
      `${label} returned a non-JSON response (HTTP ${response.status}). Is the local demo signer API running? Start everything with "pnpm demo".`,
    );
  }
  if (!response.ok) {
    const message =
      parsed && typeof parsed === "object" && "error" in parsed && typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : `HTTP ${response.status}`;
    throw new Error(`${label} failed: ${message}`);
  }
  return parsed as T;
}

/** Ask the local demo signer API whether it is running and which testnet accounts it signs for. */
export async function fetchDemoHealth(): Promise<DemoHealth> {
  let response: Response;
  try {
    response = await fetch("/api/health", { headers: { Accept: "application/json" } });
  } catch (error) {
    throw new Error(
      `Local demo signer API is not reachable (${error instanceof Error ? error.message : String(error)}). Run "pnpm demo" (or "pnpm dev" plus the demo-api package).`,
    );
  }
  const health = await readJson<DemoHealth>(response, "Demo signer /api/health");
  if (health.network !== "testnet") throw new Error("Demo signer API is not configured for testnet; refusing to use it.");
  return health;
}

export async function demoEvmSendTransaction(tx: { to: Address; data: Hex }): Promise<Hash> {
  let response: Response;
  try {
    response = await fetch("/api/evm/send-transaction", {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify(tx),
    });
  } catch (error) {
    throw new Error(`Demo signer API is not reachable: ${error instanceof Error ? error.message : String(error)}`);
  }
  const result = await readJson<{ hash: Hash }>(response, "Demo EVM signer");
  if (!/^0x[0-9a-fA-F]{64}$/.test(result.hash ?? "")) throw new Error("Demo EVM signer returned no transaction hash");
  return result.hash;
}

export async function demoStellarSign(args: {
  transactionXdr: string;
  networkPassphrase: string;
  address: string;
}): Promise<string> {
  let response: Response;
  try {
    response = await fetch("/api/stellar/sign", {
      method: "POST",
      headers: { "content-type": "application/json", Accept: "application/json" },
      body: JSON.stringify(args),
    });
  } catch (error) {
    throw new Error(`Demo signer API is not reachable: ${error instanceof Error ? error.message : String(error)}`);
  }
  const result = await readJson<{ signedTxXdr: string }>(response, "Demo Stellar signer");
  if (!result.signedTxXdr) throw new Error("Demo Stellar signer returned no signed transaction envelope");
  return result.signedTxXdr;
}
