import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  Horizon,
  Keypair,
  Operation,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { hexToBytes, type Hex } from "./bytes.js";
import { formatUnits } from "./amount.js";
import { TESTNET } from "./config.js";

export interface StellarSigner {
  publicKey: string;
  /** Sign a transaction envelope XDR and return the signed envelope XDR. */
  signTransaction(
    transactionXdr: string,
    opts: { networkPassphrase: string; address?: string },
  ): Promise<string>;
}

/** Local keypair signer for the CLI and tests. Never use in a browser. */
export function keypairSigner(secretKey: string): StellarSigner {
  const keypair = Keypair.fromSecret(secretKey.trim());
  return {
    publicKey: keypair.publicKey(),
    async signTransaction(transactionXdr: string, opts) {
      const tx = TransactionBuilder.fromXDR(transactionXdr, opts.networkPassphrase);
      if (!(tx instanceof Transaction)) throw new Error("Unexpected fee-bump transaction; LandingCheck only builds regular transactions");
      tx.sign(keypair);
      return tx.toXDR();
    },
  };
}

export function signerFromPublicKey(publicKey: string): StellarSigner {
  if (!StrKey.isValidEd25519PublicKey(publicKey)) throw new Error(`Invalid Stellar public key: ${publicKey}`);
  return {
    publicKey,
    async signTransaction() {
      throw new Error("This is a read-only Stellar public key and cannot sign transactions.");
    },
  };
}

export function createStellarRpcServer(url: string = TESTNET.stellar.rpcUrl) {
  return new rpc.Server(url, { allowHttp: url.startsWith("http://") });
}

export type StellarRpcServer = ReturnType<typeof createStellarRpcServer>;

export function createHorizonServer(url: string = TESTNET.stellar.horizonUrl) {
  return new Horizon.Server(url, { allowHttp: url.startsWith("http://") });
}

// ---------------------------------------------------------------------------
// Classic account data (Horizon)
// ---------------------------------------------------------------------------

export interface HorizonBalance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
}

export interface HorizonAccountResponse {
  id: string;
  account_id: string;
  sequence: string;
  balances: HorizonBalance[];
}

export interface StellarAccountInfo {
  account: string;
  exists: boolean;
  xlmBalance: string | null;
  usdcTrustline: boolean;
  usdcBalance: string | null;
}

/** Fetch an account from Horizon. Returns exists:false on 404; throws on any other error. */
export async function fetchStellarAccount(
  account: string,
  horizonUrl: string = TESTNET.stellar.horizonUrl,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<StellarAccountInfo> {
  if (!StrKey.isValidEd25519PublicKey(account)) throw new Error(`Invalid Stellar G… account: ${account}`);
  const base = horizonUrl.replace(/\/+$/, "");
  const response = await fetchImpl(`${base}/accounts/${account}`, { headers: { Accept: "application/json" } });
  if (response.status === 404) {
    return { account, exists: false, xlmBalance: null, usdcTrustline: false, usdcBalance: null };
  }
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Horizon returned HTTP ${response.status} for account ${account}: ${text.slice(0, 400)}`);
  }
  const data = (await response.json()) as HorizonAccountResponse;
  const native = data.balances.find((b) => b.asset_type === "native");
  const usdc = data.balances.find(
    (b) =>
      b.asset_type === "credit_alphanum4" &&
      b.asset_code === TESTNET.stellar.usdcAsset.code &&
      b.asset_issuer === TESTNET.stellar.usdcAsset.issuer,
  );
  return {
    account,
    exists: true,
    xlmBalance: native?.balance ?? null,
    usdcTrustline: Boolean(usdc),
    usdcBalance: usdc?.balance ?? null,
  };
}

export interface ResolvedForwardRecipient {
  input: string;
  kind: "G" | "M" | "C";
  /** Underlying G… account for G/M, or null for a contract recipient. */
  account: string | null;
  /** True for G/M — the recipient must exist and hold a USDC trustline. */
  needsTrustline: boolean;
}

/**
 * Resolve a hook forwardRecipient. G… accounts need a trustline; M… addresses
 * share the underlying G… account and trustline; C… contracts do not use
 * classic trustlines (Circle's quickstart only requires them for G/M).
 */
export function resolveForwardRecipient(forwardRecipient: string): ResolvedForwardRecipient {
  if (StrKey.isValidEd25519PublicKey(forwardRecipient)) {
    return { input: forwardRecipient, kind: "G", account: forwardRecipient, needsTrustline: true };
  }
  if (StrKey.isValidMed25519PublicKey(forwardRecipient)) {
    const raw = StrKey.decodeMed25519PublicKey(forwardRecipient);
    if (raw.length < 32) throw new Error("Malformed muxed account");
    const account = StrKey.encodeEd25519PublicKey(raw.subarray(0, 32));
    return { input: forwardRecipient, kind: "M", account, needsTrustline: true };
  }
  if (StrKey.isValidContract(forwardRecipient)) {
    return { input: forwardRecipient, kind: "C", account: null, needsTrustline: false };
  }
  throw new Error(`Invalid forward recipient: expected a Stellar G…, M…, or C… strkey`);
}

// ---------------------------------------------------------------------------
// Soroban reads via simulation
// ---------------------------------------------------------------------------

const SIM_SOURCE_ACCOUNT = TESTNET.stellar.usdcAsset.issuer;

function buildSimulationTx(contractId: string, method: string, args: xdr.ScVal[]): Transaction {
  const contract = new Contract(contractId);
  return new TransactionBuilder(new Account(SIM_SOURCE_ACCOUNT, "0"), {
    fee: BASE_FEE,
    networkPassphrase: TESTNET.stellar.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
}

/** Call a read-only Soroban method via simulation and return its native value. */
export async function simulateContractCall<T = unknown>(
  server: StellarRpcServer,
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<T> {
  const tx = buildSimulationTx(contractId, method, args);
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation of ${method} on ${contractId} failed: ${sim.error}`);
  }
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
    throw new Error(`Simulation of ${method} on ${contractId} returned no result`);
  }
  return scValToNative(sim.result.retval) as T;
}

/**
 * Query the USDC Stellar Asset Contract balance for a G/M/C address using the
 * 7-decimal SAC units. Returns null when simulation fails (for example, the
 * account has no trustline), so callers must not treat null as proof of zero
 * unless they also checked the trustline.
 */
export async function readStellarUsdcBalance(server: StellarRpcServer, strkey: string): Promise<bigint | null> {
  let target = strkey;
  try {
    const resolved = resolveForwardRecipient(strkey);
    if (resolved.account) target = resolved.account;
  } catch {
    // Let Address throw below for invalid input.
  }
  try {
    const value = await simulateContractCall<string | bigint | number>(
      server,
      TESTNET.stellar.usdcContract,
      "balance",
      [new Address(target).toScVal()],
    );
    return BigInt(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Missing trustline / missing account surfaces as a simulation error. Network
    // failures are thrown by simulateTransaction itself and are not swallowed.
    if (message.startsWith("Simulation of balance")) return null;
    throw error;
  }
}

export function formatStellarUsdc(subunits: bigint): string {
  return `${formatUnits(subunits, TESTNET.stellarDecimals)} USDC`;
}

/**
 * Ask Stellar MessageTransmitterV2 whether this CCTP nonce was already used.
 * Source: circlefin/stellar-cctp message-transmitter-v2/src/contract.rs
 *   pub fn is_nonce_used(e: &Env, nonce: BytesN<32>) -> bool
 */
export async function readNonceUsed(server: StellarRpcServer, nonce: Hex): Promise<boolean> {
  const nonceBytes = hexToBytes(nonce, 32);
  const value = await simulateContractCall<boolean>(
    server,
    TESTNET.stellar.messageTransmitter,
    "is_nonce_used",
    [xdr.ScVal.scvBytes(Buffer.from(nonceBytes))],
  );
  return Boolean(value);
}

/** Read Stellar MessageTransmitterV2's local domain (expected to be 27). */
export async function readStellarLocalDomain(server: StellarRpcServer): Promise<number> {
  const value = await simulateContractCall<number | bigint>(
    server,
    TESTNET.stellar.messageTransmitter,
    "get_local_domain",
    [],
  );
  return Number(value);
}

// ---------------------------------------------------------------------------
// Trustline + Soroban writes
// ---------------------------------------------------------------------------

export interface AddTrustlineResult {
  hash: string;
  ledger?: number;
  explorerUrl: string;
}

/**
 * Add the testnet USDC trustline for the signer's own G… account. The recipient
 * is the only account that can authorise its own trustline, so signer.publicKey
 * must equal the recipient's underlying G… address.
 */
export async function addUsdcTrustline(args: {
  signer: StellarSigner;
  horizonUrl?: string;
  onProgress?: (detail: string) => void;
}): Promise<AddTrustlineResult> {
  const { signer, onProgress } = args;
  const horizonUrl = args.horizonUrl ?? TESTNET.stellar.horizonUrl;
  if (!StrKey.isValidEd25519PublicKey(signer.publicKey)) {
    throw new Error("The trustline signer must be a Stellar G… account");
  }
  const horizon = createHorizonServer(horizonUrl);
  onProgress?.("Loading recipient account from Stellar Testnet Horizon…");
  const account = await horizon.loadAccount(signer.publicKey);
  const asset = new Asset(TESTNET.stellar.usdcAsset.code, TESTNET.stellar.usdcAsset.issuer);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET.stellar.networkPassphrase,
  })
    .addOperation(Operation.changeTrust({ asset }))
    .setTimeout(120)
    .build();

  onProgress?.("Confirm in your Stellar wallet: changeTrust USDC…");
  const signedXdr = await signer.signTransaction(tx.toXDR(), {
    networkPassphrase: TESTNET.stellar.networkPassphrase,
    address: signer.publicKey,
  });
  const signed = TransactionBuilder.fromXDR(signedXdr, TESTNET.stellar.networkPassphrase);
  if (!(signed instanceof Transaction)) throw new Error("Unexpected signed transaction type");

  try {
    const response = await horizon.submitTransaction(signed);
    const maybeFailure = response as unknown as { successful?: boolean; result_codes?: unknown };
    if (maybeFailure.successful === false || maybeFailure.result_codes) {
      throw new Error(`Horizon rejected the trustline transaction: ${JSON.stringify(maybeFailure.result_codes ?? response)}`);
    }
    return {
      hash: response.hash,
      ledger: response.ledger,
      explorerUrl: `${TESTNET.stellar.explorerUrl}/tx/${response.hash}`,
    };
  } catch (error) {
    throw new Error(`Adding the USDC trustline failed: ${describeHorizonError(error)}`);
  }
}

function describeHorizonError(error: unknown): string {
  const e = error as {
    message?: string;
    response?: { data?: { extras?: { result_codes?: unknown }; detail?: string; title?: string } };
  };
  const data = e.response?.data;
  if (data?.extras?.result_codes) return `${e.message ?? "Horizon error"} ${JSON.stringify(data.extras.result_codes)}`;
  if (data?.detail) return data.detail;
  if (e.message) return e.message;
  return String(error);
}

export interface SorobanTxResult {
  hash: string;
  ledger?: number;
  explorerUrl: string;
}

export interface SubmitSorobanArgs {
  server: StellarRpcServer;
  signer: StellarSigner;
  contractId: string;
  method: string;
  args: xdr.ScVal[];
  onProgress?: (detail: string) => void;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Simulate, assemble, sign, submit and confirm a Soroban contract call.
 * Mirrors Circle's official `submitSorobanTx` helper.
 */
export async function submitSorobanTx(args: SubmitSorobanArgs): Promise<SorobanTxResult> {
  const { server, signer, contractId, method, args: callArgs, onProgress } = args;
  const sleep = args.sleep ?? defaultSleep;
  const pollIntervalMs = args.pollIntervalMs ?? 2_000;
  const pollTimeoutMs = args.pollTimeoutMs ?? 120_000;

  const account = await server.getAccount(signer.publicKey);
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(account, {
    fee: "10000000",
    networkPassphrase: TESTNET.stellar.networkPassphrase,
  })
    .addOperation(contract.call(method, ...callArgs))
    .setTimeout(120)
    .build();

  onProgress?.(`Simulating ${method} on ${contractId}…`);
  const simulated = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(simulated)) {
    throw new Error(`Simulation failed for ${method} on ${contractId}: ${simulated.error}`);
  }
  if (!rpc.Api.isSimulationSuccess(simulated)) {
    throw new Error(`Simulation of ${method} on ${contractId} did not succeed`);
  }
  const prepared = rpc.assembleTransaction(tx, simulated).build();

  onProgress?.(`Confirm in your Stellar wallet: sign ${method}…`);
  const signedXdr = await signer.signTransaction(prepared.toXDR(), {
    networkPassphrase: TESTNET.stellar.networkPassphrase,
    address: signer.publicKey,
  });
  const signed = TransactionBuilder.fromXDR(signedXdr, TESTNET.stellar.networkPassphrase);
  if (!(signed instanceof Transaction)) throw new Error("Unexpected signed transaction type");

  onProgress?.(`Submitting ${method} to Stellar Testnet RPC…`);
  let sendResult = await server.sendTransaction(signed);
  if (sendResult.status === "TRY_AGAIN_LATER") {
    await sleep(2_000);
    sendResult = await server.sendTransaction(signed);
  }
  if (sendResult.status === "ERROR") {
    throw new Error(
      `Stellar RPC rejected ${method}: ${JSON.stringify({
        status: sendResult.status,
        errorResult: sendResult.errorResult ? sendResult.errorResult.toXDR("base64") : undefined,
      })}`,
    );
  }
  const hash = sendResult.hash;
  if (!hash) throw new Error(`Stellar RPC returned no hash for ${method}`);

  const started = Date.now();
  let result = await server.getTransaction(hash);
  while (result.status === "NOT_FOUND") {
    if (Date.now() - started > pollTimeoutMs) {
      throw new Error(
        `Stellar transaction ${hash} (${method}) was submitted but not confirmed within ${Math.round(pollTimeoutMs / 1000)}s. Check Stellar Expert before retrying.`,
      );
    }
    await sleep(pollIntervalMs);
    result = await server.getTransaction(hash);
  }
  if (result.status !== "SUCCESS") {
    throw new Error(`Stellar transaction ${hash} (${method}) failed with status ${result.status}`);
  }
  onProgress?.(`Confirmed ${method} in Stellar ledger ${result.ledger}.`);
  return {
    hash,
    ledger: result.ledger,
    explorerUrl: `${TESTNET.stellar.explorerUrl}/tx/${hash}`,
  };
}

/** Call CctpForwarder.mint_and_forward(message: Bytes, attestation: Bytes). */
export async function mintAndForward(args: {
  server: StellarRpcServer;
  signer: StellarSigner;
  messageHex: Hex;
  attestationHex: Hex;
  onProgress?: (detail: string) => void;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
}): Promise<SorobanTxResult> {
  const message = hexToBytes(args.messageHex);
  const attestation = hexToBytes(args.attestationHex);
  if (message.length === 0) throw new Error("CCTP message is empty");
  if (attestation.length === 0) throw new Error("CCTP attestation is empty");
  return submitSorobanTx({
    server: args.server,
    signer: args.signer,
    contractId: TESTNET.stellar.cctpForwarder,
    method: "mint_and_forward",
    args: [xdr.ScVal.scvBytes(Buffer.from(message)), xdr.ScVal.scvBytes(Buffer.from(attestation))],
    onProgress: args.onProgress,
    pollIntervalMs: args.pollIntervalMs,
    pollTimeoutMs: args.pollTimeoutMs,
  });
}

export interface StellarTxStatus {
  status: "SUCCESS" | "FAILED" | "NOT_FOUND";
  ledger?: number;
  hash: string;
  explorerUrl: string;
}

export async function readStellarTxStatus(server: StellarRpcServer, hash: string): Promise<StellarTxStatus> {
  const result = await server.getTransaction(hash);
  return {
    status: result.status,
    ledger: result.status === "SUCCESS" || result.status === "FAILED" ? result.ledger : undefined,
    hash,
    explorerUrl: `${TESTNET.stellar.explorerUrl}/tx/${hash}`,
  };
}

/** Fund a Stellar testnet account through Friendbot. */
export async function fundWithFriendbot(
  publicKey: string,
  fetchImpl: typeof fetch = globalThis.fetch,
  friendbotUrl: string = TESTNET.stellar.friendbotUrl,
): Promise<{ hash?: string; alreadyFunded: boolean }> {
  const response = await fetchImpl(`${friendbotUrl}?addr=${encodeURIComponent(publicKey)}`);
  const text = await response.text().catch(() => "");
  if (!response.ok) {
    if (response.status === 400 && /createAccountAlreadyExist|already funded|account already exists/i.test(text)) {
      return { alreadyFunded: true };
    }
    throw new Error(`Friendbot funding failed: HTTP ${response.status} ${text.slice(0, 500)}`);
  }
  let hash: string | undefined;
  try {
    const json = JSON.parse(text) as { hash?: string };
    hash = json.hash;
  } catch {
    // Friendbot response body is not essential.
  }
  return { hash, alreadyFunded: false };
}

/** Raw simulation helper exported for diagnostics/tests. */
export function bytesArg(hex: Hex): xdr.ScVal {
  return xdr.ScVal.scvBytes(Buffer.from(hexToBytes(hex)));
}

export function nativeAmountArg(value: bigint): xdr.ScVal {
  return nativeToScVal(value, { type: "i128" });
}
