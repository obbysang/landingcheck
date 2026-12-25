import {
  createPublicClient,
  decodeEventLog,
  encodeFunctionData,
  http,
  isAddress,
  type Address,
  type Hash,
  type Hex,
  type PublicClient,
  type TransactionReceipt,
} from "viem";
import { baseSepolia } from "viem/chains";
import { erc20Abi, messageTransmitterV2Abi, tokenMessengerV2Abi } from "./abi.js";
import { contractStrkeyToBytes32, buildCctpForwarderHookData } from "./hook.js";
import { TESTNET } from "./config.js";
import { hexToBytes, isHex, type Hex as HexString } from "./bytes.js";

export function createBaseSepoliaPublicClient(rpcUrl: string = TESTNET.baseSepolia.rpcUrl): PublicClient {
  return createPublicClient({
    chain: baseSepolia,
    transport: http(rpcUrl, { timeout: 30_000, retryCount: 3 }),
  }) as unknown as PublicClient;
}

export type BaseSepoliaPublicClient = PublicClient;

/** Anything that can sign and broadcast an EVM transaction (viem wallet, injected wallet, demo API). */
export interface EvmTxSender {
  address: Address;
  sendTransaction(tx: { to: Address; data: Hex; value?: bigint }): Promise<Hash>;
}

export type EvmProgressEvent =
  | { type: "checking_allowance"; detail: string }
  | { type: "approving"; detail: string; hash?: Hash }
  | { type: "approval_confirmed"; hash: Hash; detail: string }
  | { type: "burning"; detail: string; hash?: Hash }
  | { type: "burn_confirmed"; hash: Hash; blockNumber: bigint; detail: string };

export async function assertBaseSepolia(client: BaseSepoliaPublicClient): Promise<void> {
  const chainId = await client.getChainId();
  if (chainId !== TESTNET.baseSepolia.chainId) {
    throw new Error(
      `RPC is on chain ${chainId}, expected Base Sepolia (${TESTNET.baseSepolia.chainId}). Check BASE_SEPOLIA_RPC_URL.`,
    );
  }
}

export async function readEvmUsdcBalance(client: BaseSepoliaPublicClient, owner: Address): Promise<bigint> {
  return client.readContract({
    address: TESTNET.baseSepolia.usdc,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [owner],
  });
}

export async function readEvmUsdcAllowance(
  client: BaseSepoliaPublicClient,
  owner: Address,
  spender: Address = TESTNET.baseSepolia.tokenMessengerV2,
): Promise<bigint> {
  return client.readContract({
    address: TESTNET.baseSepolia.usdc,
    abi: erc20Abi,
    functionName: "allowance",
    args: [owner, spender],
  });
}

export async function readEvmEthBalance(client: BaseSepoliaPublicClient, owner: Address): Promise<bigint> {
  return client.getBalance({ address: owner });
}

export interface BurnParams {
  /** Base Sepolia USDC subunits (six decimals). */
  amount6: bigint;
  /** Final Stellar recipient encoded in hookData. */
  forwardRecipient: string;
  /**
   * Optional unsafe overrides. Normal LandingCheck transfers never set these:
   * send() blocks unless both equal CctpForwarder. They exist so tests and the
   * stuck-transfer script can deliberately construct burns that need rescue.
   */
  mintRecipientBytes32?: Hex;
  destinationCallerBytes32?: Hex;
  maxFee?: bigint;
  minFinalityThreshold?: number;
}

export interface ApproveAndBurnResult {
  approveTxHash?: Hash;
  burnTxHash: Hash;
  blockNumber: bigint;
  messageHex: Hex;
  receipt: TransactionReceipt;
  mintRecipientBytes32: Hex;
  destinationCallerBytes32: Hex;
  hookData: Hex;
}

export interface ApproveAndBurnArgs {
  client: BaseSepoliaPublicClient;
  sender: EvmTxSender;
  params: BurnParams;
  onProgress?: (event: EvmProgressEvent) => void;
  /** Injectable for tests; defaults to the real client. */
  waitForReceipt?: (hash: Hash) => Promise<TransactionReceipt>;
}

function defaultWaitForReceipt(client: BaseSepoliaPublicClient) {
  return (hash: Hash) =>
    client.waitForTransactionReceipt({ hash, timeout: 180_000, pollingInterval: 2_000 });
}

/**
 * Approve (if needed) and burn USDC on Base Sepolia with the CCTP Forwarder hook.
 *
 * This low-level function does NOT run the safety check. Always call
 * `sendTransfer()` or `runChecks()` first in user-facing flows.
 */
export async function approveAndBurn(args: ApproveAndBurnArgs): Promise<ApproveAndBurnResult> {
  const { client, sender, params, onProgress } = args;
  const waitForReceipt = args.waitForReceipt ?? defaultWaitForReceipt(client);

  await assertBaseSepolia(client);
  if (!isAddress(sender.address)) throw new Error(`Invalid EVM sender address: ${sender.address}`);
  if (params.amount6 <= 0n) throw new Error("Burn amount must be greater than zero");

  const forwarderBytes32 = contractStrkeyToBytes32(TESTNET.stellar.cctpForwarder) as Hex;
  const mintRecipientBytes32 = (params.mintRecipientBytes32 ?? forwarderBytes32).toLowerCase() as Hex;
  const destinationCallerBytes32 = (params.destinationCallerBytes32 ?? forwarderBytes32).toLowerCase() as Hex;
  if (!/^0x[0-9a-f]{64}$/.test(mintRecipientBytes32)) throw new Error("mintRecipient override must be bytes32");
  if (!/^0x[0-9a-f]{64}$/.test(destinationCallerBytes32)) throw new Error("destinationCaller override must be bytes32");

  const hookData = buildCctpForwarderHookData(params.forwardRecipient);

  onProgress?.({ type: "checking_allowance", detail: "Reading USDC balance and allowance on Base Sepolia…" });
  const balance = await readEvmUsdcBalance(client, sender.address);
  if (balance < params.amount6) {
    throw new Error(
      `Insufficient Base Sepolia USDC: balance is ${balance} subunits, need ${params.amount6}. Use https://faucet.circle.com (Base Sepolia).`,
    );
  }

  let approveTxHash: Hash | undefined;
  const allowance = await readEvmUsdcAllowance(client, sender.address);
  if (allowance < params.amount6) {
    onProgress?.({
      type: "approving",
      detail: `Approving exactly ${params.amount6} USDC subunits for TokenMessengerV2…`,
    });
    const data = encodeFunctionData({
      abi: erc20Abi,
      functionName: "approve",
      args: [TESTNET.baseSepolia.tokenMessengerV2, params.amount6],
    });
    approveTxHash = await sender.sendTransaction({ to: TESTNET.baseSepolia.usdc, data });
    onProgress?.({ type: "approving", detail: `Approval submitted: ${approveTxHash}`, hash: approveTxHash });
    const approveReceipt = await waitForReceipt(approveTxHash);
    if (approveReceipt.status !== "success") {
      throw new Error(`USDC approval reverted on Base Sepolia: ${approveTxHash}`);
    }
    onProgress?.({ type: "approval_confirmed", hash: approveTxHash, detail: "USDC approval confirmed." });
  } else {
    onProgress?.({
      type: "checking_allowance",
      detail: `Existing allowance (${allowance} subunits) covers this transfer; skipping approve.`,
    });
  }

  const burnData = encodeFunctionData({
    abi: tokenMessengerV2Abi,
    functionName: "depositForBurnWithHook",
    args: [
      params.amount6,
      TESTNET.stellar.domain,
      mintRecipientBytes32,
      TESTNET.baseSepolia.usdc,
      destinationCallerBytes32,
      params.maxFee ?? TESTNET.maxFee,
      params.minFinalityThreshold ?? TESTNET.minFinalityThreshold,
      hookData,
    ],
  });

  onProgress?.({
    type: "burning",
    detail: "Confirm in your EVM wallet: depositForBurnWithHook on Base Sepolia (Standard Transfer, domain 27)…",
  });
  const burnTxHash = await sender.sendTransaction({
    to: TESTNET.baseSepolia.tokenMessengerV2,
    data: burnData,
  });
  onProgress?.({
    type: "burning",
    detail: `Burn submitted: ${burnTxHash}. Waiting for confirmation…`,
    hash: burnTxHash,
  });

  const receipt = await waitForReceipt(burnTxHash);
  if (receipt.status !== "success") {
    throw new Error(`Burn transaction reverted on Base Sepolia: ${burnTxHash}`);
  }
  const messageHex = extractMessageFromLogs(receipt.logs);
  if (!messageHex) {
    throw new Error(
      `Burn transaction ${burnTxHash} succeeded but emitted no CCTP MessageSent event. Refusing to guess message bytes.`,
    );
  }

  onProgress?.({
    type: "burn_confirmed",
    hash: burnTxHash,
    blockNumber: receipt.blockNumber,
    detail: `Burn confirmed in Base Sepolia block ${receipt.blockNumber}.`,
  });

  return {
    approveTxHash,
    burnTxHash,
    blockNumber: receipt.blockNumber,
    messageHex,
    receipt,
    mintRecipientBytes32,
    destinationCallerBytes32,
    hookData,
  };
}

/** Extract the raw CCTP message from MessageSent logs emitted by MessageTransmitterV2. */
export function extractMessageFromLogs(logs: readonly { address: string; data: Hex; topics: readonly Hex[] }[]): Hex | null {
  const transmitter = TESTNET.baseSepolia.messageTransmitterV2.toLowerCase();
  for (const log of logs) {
    if (log.address.toLowerCase() !== transmitter) continue;
    try {
      const decoded = decodeEventLog({
        abi: messageTransmitterV2Abi,
        eventName: "MessageSent",
        data: log.data,
        topics: log.topics as unknown as [Hex, ...Hex[]],
      });
      if (decoded.eventName === "MessageSent") return decoded.args.message as Hex;
    } catch {
      // Not a MessageSent log; keep looking.
    }
  }
  return null;
}

/** Return the receipt, or null when the node says the transaction is unknown. */
export async function getReceiptOrNull(
  client: BaseSepoliaPublicClient,
  hash: Hash,
): Promise<TransactionReceipt | null> {
  try {
    return await client.getTransactionReceipt({ hash });
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (name === "TransactionReceiptNotFoundError" || name === "TransactionNotFoundError") return null;
    throw error;
  }
}

export function isEvmTxHash(value: string): value is Hash {
  return /^0x[0-9a-fA-F]{64}$/.test(value) && isHex(value);
}

/** Validate and decode a 0x-prefixed hex string; helper for callers taking raw data. */
export function parseHex(value: string): Uint8Array {
  return hexToBytes(value as HexString);
}
