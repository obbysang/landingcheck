import { TESTNET, type StellarSigner } from "@landingcheck/core";
import * as freighter from "@stellar/freighter-api";
import { createWalletClient, custom, getAddress, isAddress, type Address, type Hash, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { demoEvmSendTransaction, demoStellarSign, type DemoAccounts, type DemoHealth } from "./demoApi";

export type WalletMode = "demo" | "real";

export interface EvmWallet {
  mode: WalletMode;
  address: Address;
  label: string;
  sendTransaction(tx: { to: Address; data: Hex }): Promise<Hash>;
}

export interface StellarWallet {
  mode: WalletMode;
  publicKey: string;
  label: string;
  signTransaction(xdr: string, opts: { networkPassphrase: string; address?: string }): Promise<string>;
}

// ---------------------------------------------------------------------------
// Demo signer (local API; testnet keys stay in the local .env)
// ---------------------------------------------------------------------------

export function connectDemoEvm(health: DemoHealth): EvmWallet {
  if (!health.demoSignerEnabled || !health.accounts) {
    throw new Error(health.reason ?? "Demo signer is disabled. Set DEMO_SIGNER_ENABLED=true in .env and restart the demo API.");
  }
  const address = getAddress(health.accounts.evm);
  return {
    mode: "demo",
    address,
    label: "Demo signer · testnet EVM burner",
    sendTransaction: (tx) => demoEvmSendTransaction({ to: tx.to, data: tx.data }),
  };
}

export function connectDemoStellar(health: DemoHealth): StellarWallet {
  if (!health.demoSignerEnabled || !health.accounts) {
    throw new Error(health.reason ?? "Demo signer is disabled. Set DEMO_SIGNER_ENABLED=true in .env and restart the demo API.");
  }
  const publicKey = health.accounts.stellarSender;
  return demoStellarSigner(publicKey, health, "Demo signer · Stellar fee payer");
}

/** Stellar signer backed by the local demo API for one of the known testnet accounts. */
export function demoStellarSigner(
  publicKey: string,
  health: Pick<DemoHealth, "accounts">,
  label = "Demo signer",
): StellarWallet {
  return {
    mode: "demo",
    publicKey,
    label,
    signTransaction: (transactionXdr, opts) =>
      demoStellarSign({
        transactionXdr,
        networkPassphrase: opts.networkPassphrase,
        address: opts.address ?? publicKey,
      }),
  };
}

export function demoAccountFor(health: DemoHealth | null, account: string): StellarSigner | undefined {
  const accounts: DemoAccounts | undefined = health?.accounts;
  if (!health?.demoSignerEnabled || !accounts) return undefined;
  const known = [accounts.stellarSender, accounts.stellarRecipient, accounts.stellarStuckRecipient];
  if (!known.includes(account)) return undefined;
  return demoStellarSigner(account, health, `Demo signer · ${account.slice(0, 6)}…`);
}

// ---------------------------------------------------------------------------
// Real wallets: injected EVM wallet + Freighter
// ---------------------------------------------------------------------------

export async function connectInjectedEvm(): Promise<EvmWallet> {
  const provider = window.ethereum;
  if (!provider) {
    throw new Error(
      "No injected EVM wallet found in this browser. Install MetaMask (or another EIP-1193 wallet), or switch to the local demo signer.",
    );
  }
  const accounts = (await provider.request({ method: "eth_requestAccounts" })) as string[];
  const first = Array.isArray(accounts) ? accounts[0] : undefined;
  if (!first || !isAddress(first)) {
    throw new Error("Your EVM wallet did not return an account. Unlock it and try again.");
  }
  const address = getAddress(first);
  const chainIdHex = (await provider.request({ method: "eth_chainId" })) as string;
  const chainId = Number.parseInt(chainIdHex, 16);
  if (chainId !== TESTNET.baseSepolia.chainId) {
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: `0x${TESTNET.baseSepolia.chainId.toString(16)}` }],
      });
    } catch (error) {
      throw new Error(
        `Your EVM wallet is on chain ${chainId}; LandingCheck needs Base Sepolia (${TESTNET.baseSepolia.chainId}). Switch networks in the wallet and retry. (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }
  const walletClient = createWalletClient({
    account: address,
    chain: baseSepolia,
    transport: custom(provider as never),
  });
  return {
    mode: "real",
    address,
    label: "Injected wallet",
    sendTransaction: (tx) =>
      walletClient.sendTransaction({
        account: address,
        chain: baseSepolia,
        to: tx.to,
        data: tx.data,
      }),
  };
}

function freighterError(error: unknown): string {
  if (!error) return "unknown error";
  if (typeof error === "string") return error;
  if (typeof error === "object" && "message" in error && typeof (error as { message?: unknown }).message === "string") {
    return (error as { message: string }).message;
  }
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}

export async function connectFreighter(): Promise<StellarWallet> {
  const connection = await freighter.isConnected();
  if (connection.error) throw new Error(`Freighter is not available: ${freighterError(connection.error)}`);
  if (!connection.isConnected) {
    throw new Error("Freighter extension was not detected. Install Freighter from https://www.freighter.app, or use the local demo signer.");
  }
  const access = await freighter.requestAccess();
  if (access.error) throw new Error(`Freighter refused access: ${freighterError(access.error)}`);
  const publicKey = access.address;
  if (!publicKey) throw new Error("Freighter did not return a Stellar address.");

  const network = await freighter.getNetworkDetails();
  if (network.error) throw new Error(`Could not read Freighter's network: ${freighterError(network.error)}`);
  if (network.networkPassphrase !== TESTNET.stellar.networkPassphrase) {
    throw new Error(
      `Freighter is on "${network.network}" (${network.networkPassphrase}). Switch Freighter to Stellar Testnet (Test SDF Network ; September 2015) and reconnect.`,
    );
  }

  return {
    mode: "real",
    publicKey,
    label: "Freighter · Stellar Testnet",
    async signTransaction(xdr, opts) {
      const signed = await freighter.signTransaction(xdr, {
        networkPassphrase: opts.networkPassphrase,
        address: opts.address ?? publicKey,
      });
      if (signed.error) throw new Error(`Freighter signing failed: ${freighterError(signed.error)}`);
      if (!signed.signedTxXdr) throw new Error("Freighter returned no signed transaction.");
      return signed.signedTxXdr;
    },
  };
}
