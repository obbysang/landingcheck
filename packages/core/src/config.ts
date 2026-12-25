/**
 * LandingCheck testnet configuration.
 *
 * Every value below is taken from the official Circle documentation (fetched
 * 2026-12-26) or derived from it:
 *  - https://developers.circle.com/cctp/references/stellar.md
 *  - https://developers.circle.com/cctp/references/stellar-contracts.md
 *  - https://developers.circle.com/cctp/references/contract-addresses.md
 *  - https://developers.circle.com/stablecoins/usdc-contract-addresses.md
 *  - https://developers.circle.com/stablecoins/quickstart-setup-usdc-trustline-stellar.md
 *  - https://developers.circle.com/cctp/quickstarts/transfer-usdc-stellar-arc.md
 *  - https://developers.circle.com/crosschain-transfers/supported-blockchains.md
 *
 * TESTNET ONLY. Nothing in this package can target mainnet.
 */
import type { Address, Hex } from "viem";

export const TESTNET = {
  baseSepolia: {
    name: "Base Sepolia",
    chainId: 84532,
    domain: 6,
    rpcUrl: "https://sepolia.base.org",
    explorerUrl: "https://base-sepolia.blockscout.com",
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as Address,
    tokenMessengerV2: "0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA" as Address,
    messageTransmitterV2: "0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275" as Address,
  },
  stellar: {
    name: "Stellar Testnet",
    domain: 27,
    networkPassphrase: "Test SDF Network ; September 2015",
    rpcUrl: "https://soroban-testnet.stellar.org",
    horizonUrl: "https://horizon-testnet.stellar.org",
    explorerUrl: "https://stellar.expert/explorer/testnet",
    friendbotUrl: "https://friendbot.stellar.org",
    /** Stellar Asset Contract for testnet USDC, from the official quickstart. */
    usdcContract: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    usdcAsset: {
      code: "USDC",
      issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
    },
    tokenMessengerMinter: "CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP",
    messageTransmitter: "CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY",
    cctpForwarder: "CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ",
  },
  irisApiUrl: "https://iris-api-sandbox.circle.com",
  /**
   * Standard Transfer (finality threshold 2000). Stellar does not support Fast
   * Transfer, so this is the only route. Circle's Arc->Stellar quickstart uses
   * the same 500 subunit max fee with threshold 2000. Standard transfers are free.
   */
  minFinalityThreshold: 2000,
  maxFee: 500n,
  evmDecimals: 6,
  stellarDecimals: 7,
  /** Circle documents a $10M cap per CCTP burn. */
  maxBurnUsdc: 10_000_000n,
} as const;

export type TestnetConfig = typeof TESTNET;

export const CCTP_SOURCE_DOMAIN = TESTNET.baseSepolia.domain;
export const CCTP_DESTINATION_DOMAIN = TESTNET.stellar.domain;

export function baseTxUrl(hash: string): string {
  return `${TESTNET.baseSepolia.explorerUrl}/tx/${hash}`;
}

export function baseAddressUrl(address: string): string {
  return `${TESTNET.baseSepolia.explorerUrl}/address/${address}`;
}

export function baseTokenUrl(address: string = TESTNET.baseSepolia.usdc): string {
  return `${TESTNET.baseSepolia.explorerUrl}/token/${address}`;
}

export function stellarTxUrl(hash: string): string {
  return `${TESTNET.stellar.explorerUrl}/tx/${hash}`;
}

export function stellarAccountUrl(address: string): string {
  return `${TESTNET.stellar.explorerUrl}/account/${address}`;
}

export function stellarContractUrl(address: string): string {
  return `${TESTNET.stellar.explorerUrl}/contract/${address}`;
}

export function stellarAssetUrl(): string {
  return `${TESTNET.stellar.explorerUrl}/asset/${TESTNET.stellar.usdcAsset.code}-${TESTNET.stellar.usdcAsset.issuer}`;
}

/** The forwarder as a 0x-prefixed bytes32 value (use for EVM bytes32 fields). */
export type ExpectedForwarder = Hex;
