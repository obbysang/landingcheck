/**
 * LandingCheck local demo signer API (TESTNET ONLY).
 *
 * The web console can either use real wallets (injected EVM wallet + Freighter)
 * or delegate signing to this localhost-only service, which holds the testnet
 * keys from the gitignored .env. It never exposes a private key: it only
 * returns transaction hashes / signed Stellar envelopes for the specific
 * testnet accounts and contracts LandingCheck uses.
 *
 * Disabled unless DEMO_SIGNER_ENABLED=true.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { Keypair, Transaction, TransactionBuilder } from "@stellar/stellar-sdk";
import { createWalletClient, http, isAddress, isHex, type Address, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { TESTNET } from "@landingcheck/core";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENV_PATH = resolve(HERE, "../../..", ".env");
dotenv.config({ path: ENV_PATH, quiet: true });

const PORT = Number(process.env.DEMO_API_PORT ?? 8787);
const HOST = "127.0.0.1";
const DEMO_ENABLED = process.env.DEMO_SIGNER_ENABLED === "true";
const MAX_BODY_BYTES = 1_000_000;

interface DemoAccounts {
  evm: Address;
  stellarSender: string;
  stellarRecipient: string;
  stellarStuckRecipient: string;
}

function envValue(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() !== "" ? value.trim() : undefined;
}

function loadDemo() {
  if (!DEMO_ENABLED) {
    return { enabled: false as const, reason: "DEMO_SIGNER_ENABLED is not true in .env" };
  }
  const evmKey = envValue("EVM_PRIVATE_KEY");
  const senderSecret = envValue("STELLAR_SECRET_KEY");
  const recipientSecret = envValue("STELLAR_RECIPIENT_SECRET_KEY");
  const stuckSecret = envValue("STELLAR_STUCK_RECIPIENT_SECRET_KEY");
  if (!evmKey || !/^0x[0-9a-fA-F]{64}$/.test(evmKey) || !senderSecret || !recipientSecret || !stuckSecret) {
    return {
      enabled: false as const,
      reason: "Demo signing keys are missing from .env. Run `pnpm keys` or set the four testnet keys.",
    };
  }
  const evmAccount = privateKeyToAccount(evmKey as Hex);
  const sender = Keypair.fromSecret(senderSecret);
  const recipient = Keypair.fromSecret(recipientSecret);
  const stuck = Keypair.fromSecret(stuckSecret);
  const wallet = createWalletClient({
    account: evmAccount,
    chain: baseSepolia,
    transport: http(envValue("BASE_SEPOLIA_RPC_URL") ?? TESTNET.baseSepolia.rpcUrl),
  });
  const stellarKeys = new Map<string, Keypair>([
    [sender.publicKey(), sender],
    [recipient.publicKey(), recipient],
    [stuck.publicKey(), stuck],
  ]);
  const accounts: DemoAccounts = {
    evm: evmAccount.address,
    stellarSender: sender.publicKey(),
    stellarRecipient: recipient.publicKey(),
    stellarStuckRecipient: stuck.publicKey(),
  };
  return { enabled: true as const, accounts, wallet, stellarKeys, evmAccount };
}

const demo = loadDemo();

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(payload);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "Request body too large");
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Request body is not valid JSON");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

function requireDemo() {
  if (!demo.enabled) {
    throw new HttpError(403, `Demo signer is disabled: ${demo.reason}`);
  }
  return demo;
}

const ALLOWED_EVM_TARGETS = new Map<string, string>([
  [TESTNET.baseSepolia.usdc.toLowerCase(), "Base Sepolia USDC"],
  [TESTNET.baseSepolia.tokenMessengerV2.toLowerCase(), "TokenMessengerV2"],
]);

async function handleEvmSend(req: IncomingMessage): Promise<unknown> {
  const d = requireDemo();
  const body = await readJson(req);
  const to = typeof body.to === "string" ? body.to : "";
  const data = typeof body.data === "string" ? body.data : "";
  if (!isAddress(to)) throw new HttpError(400, "`to` must be a valid EVM address");
  const targetName = ALLOWED_EVM_TARGETS.get(to.toLowerCase());
  if (!targetName) {
    throw new HttpError(400, "Demo signer only broadcasts to Base Sepolia USDC or TokenMessengerV2");
  }
  if (!isHex(data) || data.length < 10) throw new HttpError(400, "`data` must be 0x-prefixed calldata");
  const hash = await d.wallet.sendTransaction({
    account: d.evmAccount,
    chain: baseSepolia,
    to: to as Address,
    data,
  });
  console.log(`[demo-api] EVM tx submitted to ${targetName}: ${hash}`);
  return { hash, from: d.accounts.evm, to: to as Address };
}

async function handleStellarSign(req: IncomingMessage): Promise<unknown> {
  const d = requireDemo();
  const body = await readJson(req);
  const transactionXdr = typeof body.transactionXdr === "string" ? body.transactionXdr : "";
  const networkPassphrase = typeof body.networkPassphrase === "string" ? body.networkPassphrase : "";
  const address = typeof body.address === "string" ? body.address : "";
  if (!transactionXdr) throw new HttpError(400, "`transactionXdr` is required");
  if (networkPassphrase !== TESTNET.stellar.networkPassphrase) {
    throw new HttpError(400, "Refusing to sign: networkPassphrase is not Stellar Testnet");
  }
  const keypair = d.stellarKeys.get(address);
  if (!keypair) throw new HttpError(403, "Refusing to sign: address is not one of the demo Stellar accounts");

  let tx: Transaction;
  try {
    const parsed = TransactionBuilder.fromXDR(transactionXdr, TESTNET.stellar.networkPassphrase);
    if (!(parsed instanceof Transaction)) {
      throw new Error("Fee-bump transactions are not supported");
    }
    tx = parsed;
  } catch (error) {
    throw new HttpError(400, `Invalid Stellar transaction envelope: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (tx.source !== address) {
    throw new HttpError(403, "Refusing to sign: transaction source does not match the signing address");
  }
  tx.sign(keypair);
  console.log(`[demo-api] Stellar tx signed for ${address.slice(0, 8)}…`);
  return { signedTxXdr: tx.toXDR(), signerAddress: address };
}

function healthPayload(): unknown {
  if (!demo.enabled) {
    return {
      ok: true,
      demoSignerEnabled: false,
      reason: demo.reason,
      network: "testnet",
      forwarder: TESTNET.stellar.cctpForwarder,
    };
  }
  return {
    ok: true,
    demoSignerEnabled: true,
    network: "testnet",
    accounts: demo.accounts,
    route: {
      from: "Base Sepolia (domain 6)",
      to: "Stellar Testnet (domain 27)",
      standardTransfer: true,
      minFinalityThreshold: TESTNET.minFinalityThreshold,
      maxFee: TESTNET.maxFee.toString(),
    },
    forwarder: TESTNET.stellar.cctpForwarder,
  };
}

const server = createServer(async (req, res) => {
  const method = req.method ?? "GET";
  const path = (req.url ?? "/").split("?")[0];
  try {
    if (method === "GET" && path === "/api/health") {
      sendJson(res, 200, healthPayload());
      return;
    }
    if (method === "POST" && path === "/api/evm/send-transaction") {
      sendJson(res, 200, await handleEvmSend(req));
      return;
    }
    if (method === "POST" && path === "/api/stellar/sign") {
      sendJson(res, 200, await handleStellarSign(req));
      return;
    }
    sendJson(res, 404, { error: `Not found: ${method} ${path}` });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[demo-api] ${method} ${path} failed (${status}): ${message}`);
    sendJson(res, status, { error: message });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[demo-api] LandingCheck demo signer API on http://${HOST}:${PORT}`);
  if (demo.enabled) {
    console.log(`[demo-api] Demo signer ENABLED for testnet accounts (addresses only):`);
    console.log(`[demo-api]   EVM burner:       ${demo.accounts.evm}`);
    console.log(`[demo-api]   Stellar sender:   ${demo.accounts.stellarSender}`);
    console.log(`[demo-api]   Stellar good:     ${demo.accounts.stellarRecipient}`);
    console.log(`[demo-api]   Stellar stuck:    ${demo.accounts.stellarStuckRecipient}`);
  } else {
    console.log(`[demo-api] Demo signer DISABLED: ${demo.reason}`);
  }
});

function shutdown(): void {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1_500).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
