#!/usr/bin/env node
import { existsSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { Asset, Keypair } from "@stellar/stellar-sdk";
import { createWalletClient, http, isAddress, type Address } from "viem";
import { baseSepolia } from "viem/chains";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import {
  AttestationPendingError,
  TESTNET,
  TransferBlockedError,
  addUsdcTrustline,
  approveAndBurn,
  baseAddressUrl,
  baseTokenUrl,
  baseTxUrl,
  buildCctpForwarderHookData,
  createBaseSepoliaPublicClient,
  createStellarRpcServer,
  fetchStellarAccount,
  formatStellarUsdc,
  formatUsdc,
  fundWithFriendbot,
  inspectRescue,
  keypairSigner,
  parseUsdcAmount,
  readEvmEthBalance,
  readEvmUsdcAllowance,
  readEvmUsdcBalance,
  readStellarLocalDomain,
  readStellarUsdcBalance,
  rescueTransfer,
  runChecks,
  sendTransfer,
  simulateContractCall,
  stellarAccountUrl,
  stellarTxUrl,
  type BaseSepoliaPublicClient,
  type EvmProgressEvent,
  type EvmTxSender,
  type RescueInspectArgs,
  type RescueProgress,
  type StellarSigner,
  type TransferProgress,
  type TransferRequest,
} from "@landingcheck/core";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const ENV_PATH = resolve(ROOT, ".env");

dotenv.config({ path: ENV_PATH, quiet: true });

// ---------------------------------------------------------------------------
// Tiny arg + output helpers
// ---------------------------------------------------------------------------

interface ParsedArgs {
  positional: string[];
  flags: Record<string, string | boolean>;
}

function parseArgs(argv: string[]): ParsedArgs {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function flagString(args: ParsedArgs, key: string): string | undefined {
  const value = args.flags[key];
  return typeof value === "string" ? value : undefined;
}

function flagBool(args: ParsedArgs, key: string): boolean {
  return args.flags[key] === true || args.flags[key] === "true";
}

function log(line = ""): void {
  process.stdout.write(`${line}\n`);
}

function heading(title: string): void {
  log(`\n── ${title} ${"─".repeat(Math.max(0, 66 - title.length))}`);
}

function explorer(label: string, url: string): void {
  log(`  ${label}: ${url}`);
}

function env(key: string, fallback?: string): string | undefined {
  const value = process.env[key];
  if (value === undefined || value.trim() === "") return fallback;
  return value.trim();
}

function requiredEnv(key: string): string {
  const value = env(key);
  if (!value) {
    throw new Error(`Missing ${key} in ${ENV_PATH}. Run "pnpm keys" to generate testnet keys (see .env.example).`);
  }
  return value;
}

function timeoutMs(args: ParsedArgs, fallbackMinutes = 45): number {
  const raw = flagString(args, "timeout-min");
  if (raw === undefined) return fallbackMinutes * 60_000;
  const minutes = Number(raw);
  if (!Number.isFinite(minutes) || minutes < 0) throw new Error("--timeout-min must be a number >= 0");
  return Math.round(minutes * 60_000);
}

function pollIntervalMs(args: ParsedArgs): number {
  const raw = flagString(args, "poll-ms");
  if (raw === undefined) return 5_000;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 50) throw new Error("--poll-ms must be a number >= 50");
  return Math.round(value);
}

function evmAccount(): PrivateKeyAccount {
  const key = requiredEnv("EVM_PRIVATE_KEY");
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("EVM_PRIVATE_KEY must be a 0x-prefixed 32-byte hex private key");
  return privateKeyToAccount(key as `0x${string}`);
}

function stellarKeypair(envName = "STELLAR_SECRET_KEY"): Keypair {
  return Keypair.fromSecret(requiredEnv(envName));
}

function stellarSender(): { signer: StellarSigner; publicKey: string } {
  const signer = keypairSigner(requiredEnv("STELLAR_SECRET_KEY"));
  return { signer, publicKey: signer.publicKey };
}

function makeEvmSender(account: PrivateKeyAccount, rpcUrl: string): EvmTxSender {
  const wallet = createWalletClient({ account, chain: baseSepolia, transport: http(rpcUrl) });
  return {
    address: account.address,
    sendTransaction: (tx) =>
      wallet.sendTransaction({
        account,
        chain: baseSepolia,
        to: tx.to,
        data: tx.data,
        value: tx.value,
      }),
  };
}

function runtime() {
  return {
    evmRpcUrl: env("BASE_SEPOLIA_RPC_URL", TESTNET.baseSepolia.rpcUrl)!,
    stellarRpcUrl: env("STELLAR_RPC_URL", TESTNET.stellar.rpcUrl)!,
    horizonUrl: env("STELLAR_HORIZON_URL", TESTNET.stellar.horizonUrl)!,
    irisBaseUrl: env("IRIS_API_URL", TESTNET.irisApiUrl)!,
  };
}

function printChecks(request: TransferRequest, checks: Awaited<ReturnType<typeof runChecks>>): void {
  heading("LandingCheck pre-sign safety gate");
  log(`  amount: ${request.amount} USDC | recipient: ${request.forwardRecipient} | EVM: ${request.evmAddress ?? "(not connected)"}`);
  for (const item of checks.checks) {
    const icon = item.status === "pass" ? "PASS" : "BLOCK";
    log(`  [${icon}] ${item.label}`);
    log(`         ${item.detail}`);
    if (item.fix) log(`         FIX: ${item.fix}`);
  }
  log("");
  log(checks.passed ? "  RESULT: PASS — safe to sign and broadcast." : `  RESULT: BLOCK — ${checks.failures.length} issue(s). Nothing was signed or broadcast.`);
}

function printStep(event: TransferProgress): void {
  if (event.type === "checks") return;
  const icon =
    event.status === "success" ? "OK" : event.status === "error" || event.status === "blocked" ? "XX" : event.status === "waiting" ? ".." : ">>";
  log(`  [${icon}] ${event.step.padEnd(11)} ${event.detail}`);
  if (event.explorerUrl) log(`       ${event.explorerUrl}`);
}

function printRescueProgress(event: RescueProgress): void {
  const icon = event.status === "success" ? "OK" : event.status === "waiting" ? ".." : event.status === "active" ? ">>" : "--";
  log(`  [${icon}] ${event.step.padEnd(11)} ${event.detail}`);
  if (event.explorerUrl) log(`       ${event.explorerUrl}`);
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function writeFreshEnv(): void {
  if (existsSync(ENV_PATH)) {
    throw new Error(`${ENV_PATH} already exists. Refusing to overwrite keys. Delete it yourself only if you are sure it is disposable testnet data.`);
  }
  const evmKey = generatePrivateKey();
  const sender = Keypair.random();
  const recipient = Keypair.random();
  const stuck = Keypair.random();
  const content = [
    "# LandingCheck testnet secrets. TESTNET ONLY. Never commit this file.",
    `EVM_PRIVATE_KEY=${evmKey}`,
    `STELLAR_SECRET_KEY=${sender.secret()}`,
    `STELLAR_RECIPIENT_SECRET_KEY=${recipient.secret()}`,
    `STELLAR_STUCK_RECIPIENT_SECRET_KEY=${stuck.secret()}`,
    "BASE_SEPOLIA_RPC_URL=https://sepolia.base.org",
    "STELLAR_RPC_URL=https://soroban-testnet.stellar.org",
    "STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org",
    "IRIS_API_URL=https://iris-api-sandbox.circle.com",
    "DEMO_SIGNER_ENABLED=true",
    "DEMO_API_PORT=8787",
    "",
  ].join("\n");
  writeFileSync(ENV_PATH, content, { mode: 0o600 });
  log(`Wrote fresh testnet-only keys to ${ENV_PATH} (gitignored).`);
}

function cmdKeys(args: ParsedArgs): void {
  if (!existsSync(ENV_PATH) || flagBool(args, "new")) {
    if (flagBool(args, "new") && existsSync(ENV_PATH)) {
      throw new Error("Refusing to overwrite an existing .env; remove it manually if it is disposable testnet data.");
    }
    writeFreshEnv();
  }
  dotenv.config({ path: ENV_PATH, override: true, quiet: true });
  const evm = evmAccount();
  const sender = stellarKeypair("STELLAR_SECRET_KEY");
  const recipient = stellarKeypair("STELLAR_RECIPIENT_SECRET_KEY");
  const stuck = stellarKeypair("STELLAR_STUCK_RECIPIENT_SECRET_KEY");
  log("\nTestnet-only accounts (secrets stay in .env and are never printed):\n");
  log(`  EVM burner (Base Sepolia)        ${evm.address}`);
  log(`    Explorer: ${baseAddressUrl(evm.address)}`);
  log(`  Stellar sender / fee payer       ${sender.publicKey()}`);
  log(`    Explorer: ${stellarAccountUrl(sender.publicKey())}`);
  log(`  Stellar good recipient           ${recipient.publicKey()}`);
  log(`    Explorer: ${stellarAccountUrl(recipient.publicKey())}`);
  log(`  Stellar stuck recipient          ${stuck.publicKey()}`);
  log(`    Explorer: ${stellarAccountUrl(stuck.publicKey())}`);
  log("\nNext steps:");
  log(`  1) Fund the EVM burner with Base Sepolia USDC: https://faucet.circle.com (asset USDC, network Base Sepolia)`);
  log(`  2) Fund the EVM burner with a little Base Sepolia ETH for approve/burn gas.`);
  log(`  3) Run "pnpm cli fund-stellar" to create Stellar accounts and fund them with testnet XLM via Friendbot.`);
}

async function cmdFundStellar(args: ParsedArgs): Promise<void> {
  const r = runtime();
  const names = ["STELLAR_SECRET_KEY", "STELLAR_RECIPIENT_SECRET_KEY", "STELLAR_STUCK_RECIPIENT_SECRET_KEY"] as const;
  heading("Friendbot funding for Stellar Testnet accounts");
  const json: Array<Record<string, unknown>> = [];
  for (const name of names) {
    const kp = stellarKeypair(name);
    const result = await fundWithFriendbot(kp.publicKey());
    const info = await fetchStellarAccount(kp.publicKey(), r.horizonUrl);
    const row = {
      env: name,
      publicKey: kp.publicKey(),
      friendbotTxHash: result.hash,
      alreadyFunded: result.alreadyFunded,
      xlmBalance: info.xlmBalance,
      explorer: result.hash ? stellarTxUrl(result.hash) : stellarAccountUrl(kp.publicKey()),
    };
    json.push(row);
    log(`  ${name}: ${kp.publicKey()}`);
    log(`    ${result.alreadyFunded ? "Already funded" : "Funded via Friendbot"}${result.hash ? ` (tx ${result.hash})` : ""}; XLM balance ${info.xlmBalance ?? "unknown"}`);
    if (result.hash) explorer("Friendbot tx", stellarTxUrl(result.hash));
    if (flagString(args, "trustline") === "good" || flagString(args, "trustline") === "all") {
      if (name === "STELLAR_RECIPIENT_SECRET_KEY") {
        const tl = await addUsdcTrustline({ signer: keypairSigner(kp.secret()), horizonUrl: r.horizonUrl });
        (row as Record<string, unknown>).trustlineTxHash = tl.hash;
        log(`    USDC trustline added: ${tl.hash}`);
        explorer("Trustline tx", tl.explorerUrl);
      }
    }
  }
  if (flagBool(args, "json")) log(JSON.stringify(json, null, 2));
}

async function cmdVerifyConfig(): Promise<void> {
  const r = runtime();
  heading("On-chain configuration verification (testnet)");
  const asset = new Asset(TESTNET.stellar.usdcAsset.code, TESTNET.stellar.usdcAsset.issuer);
  const derivedUsdc = asset.contractId(TESTNET.stellar.networkPassphrase);
  if (derivedUsdc !== TESTNET.stellar.usdcContract) {
    throw new Error(`USDC SAC mismatch: derived ${derivedUsdc}, configured ${TESTNET.stellar.usdcContract}`);
  }
  log(`  [OK] Stellar USDC SAC derived from issuer: ${derivedUsdc}`);

  const evm = createBaseSepoliaPublicClient(r.evmRpcUrl);
  const chainId = await evm.getChainId();
  if (chainId !== TESTNET.baseSepolia.chainId) throw new Error(`Base RPC chainId ${chainId} != ${TESTNET.baseSepolia.chainId}`);
  log(`  [OK] Base RPC chainId ${chainId} (Base Sepolia)`);
  for (const [name, address] of Object.entries({
    USDC: TESTNET.baseSepolia.usdc,
    TokenMessengerV2: TESTNET.baseSepolia.tokenMessengerV2,
    MessageTransmitterV2: TESTNET.baseSepolia.messageTransmitterV2,
  })) {
    const code = await evm.getCode({ address });
    if (!code || code === "0x") throw new Error(`No contract code at ${name} ${address}`);
    log(`  [OK] ${name} has ${(code.length - 2) / 2} bytes of code at ${address}`);
  }

  const server = createStellarRpcServer(r.stellarRpcUrl);
  const network = await server.getNetwork();
  if (network.passphrase !== TESTNET.stellar.networkPassphrase) throw new Error(`Stellar RPC passphrase mismatch: ${network.passphrase}`);
  const domain = await readStellarLocalDomain(server);
  if (domain !== TESTNET.stellar.domain) throw new Error(`Stellar local domain ${domain} != 27`);
  const msgVersion = await simulateContractCall(server, TESTNET.stellar.cctpForwarder, "get_expected_message_version", []);
  const burnVersion = await simulateContractCall(server, TESTNET.stellar.cctpForwarder, "get_expected_burn_msg_version", []);
  const decimals = await simulateContractCall(server, TESTNET.stellar.usdcContract, "decimals", []);
  log(`  [OK] Stellar RPC passphrase "${network.passphrase}", local domain ${domain}, forwarder versions ${msgVersion}/${burnVersion}, USDC decimals ${decimals}`);
  log(`  [OK] Hook layout sample (${TESTNET.stellar.cctpForwarder}): ${buildCctpForwarderHookData(TESTNET.stellar.cctpForwarder).slice(0, 74)}…`);
  log("  All official testnet constants match the live chains.");
}

async function cmdCheck(args: ParsedArgs): Promise<void> {
  const r = runtime();
  const account = evmAccount();
  const to = flagString(args, "to") ?? stellarKeypair().publicKey();
  const request: TransferRequest = {
    amount: flagString(args, "amount") ?? "1",
    forwardRecipient: to,
    mintRecipient: flagString(args, "mint") ?? TESTNET.stellar.cctpForwarder,
    destinationCaller: flagString(args, "caller") ?? TESTNET.stellar.cctpForwarder,
    evmAddress: flagString(args, "evm") ?? account.address,
  };
  const client = createBaseSepoliaPublicClient(r.evmRpcUrl);
  const checks = await runChecks(request, { client, horizonUrl: r.horizonUrl });
  if (flagBool(args, "json")) {
    log(JSON.stringify({ request, ...checks }, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  } else {
    printChecks(request, checks);
  }
  process.exitCode = checks.passed ? 0 : 2;
}

async function cmdBalances(args: ParsedArgs): Promise<void> {
  const r = runtime();
  const evm = createBaseSepoliaPublicClient(r.evmRpcUrl);
  const evmAddrInput = flagString(args, "evm") ?? evmAccount().address;
  if (!isAddress(evmAddrInput)) throw new Error(`Invalid EVM address: ${evmAddrInput}`);
  const evmAddr = evmAddrInput as Address;
  const usdc = await readEvmUsdcBalance(evm, evmAddr);
  const eth = await readEvmEthBalance(evm, evmAddr);
  const allowance = await readEvmUsdcAllowance(evm, evmAddr);
  heading("Base Sepolia balances");
  log(`  ${evmAddr}`);
  log(`  USDC: ${formatUsdc(usdc)} (${usdc} subunits) | ETH: ${(Number(eth) / 1e18).toFixed(6)} | allowance to TokenMessengerV2: ${allowance} subunits`);
  explorer("USDC token", baseTokenUrl());
  explorer("Address", baseAddressUrl(evmAddr));

  const server = createStellarRpcServer(r.stellarRpcUrl);
  heading("Stellar Testnet accounts");
  for (const name of ["STELLAR_SECRET_KEY", "STELLAR_RECIPIENT_SECRET_KEY", "STELLAR_STUCK_RECIPIENT_SECRET_KEY"]) {
    const kp = stellarKeypair(name);
    const info = await fetchStellarAccount(kp.publicKey(), r.horizonUrl);
    const raw = await readStellarUsdcBalance(server, kp.publicKey());
    log(`  ${name}: ${kp.publicKey()}`);
    log(`    exists=${info.exists} | XLM=${info.xlmBalance ?? "-"} | trustline=${info.usdcTrustline} | SAC balance=${raw === null ? "unavailable" : formatStellarUsdc(raw)} (7 decimals)`);
  }
}

async function cmdSend(args: ParsedArgs): Promise<void> {
  const r = runtime();
  const account = evmAccount();
  const stellar = stellarSender();
  const recipient = flagString(args, "to") ?? stellarKeypair("STELLAR_RECIPIENT_SECRET_KEY").publicKey();
  const amount = flagString(args, "amount") ?? "1";
  const request: TransferRequest = {
    amount,
    forwardRecipient: recipient,
    mintRecipient: flagString(args, "mint") ?? TESTNET.stellar.cctpForwarder,
    destinationCaller: flagString(args, "caller") ?? TESTNET.stellar.cctpForwarder,
    evmAddress: flagString(args, "evm") ?? account.address,
  };
  const client = createBaseSepoliaPublicClient(r.evmRpcUrl);
  const server = createStellarRpcServer(r.stellarRpcUrl);

  heading("LandingCheck send: Base Sepolia → Stellar Testnet");
  log(`  amount ${amount} USDC | EVM burner ${account.address} | Stellar fee payer ${stellar.publicKey}`);
  log(`  final recipient ${recipient}`);
  log(`  mode: Standard Transfer (minFinalityThreshold=${TESTNET.minFinalityThreshold}, maxFee=${TESTNET.maxFee} subunits); attestation can take 15–19 minutes.`);

  try {
    const result = await sendTransfer({
      request,
      evm: { client, sender: makeEvmSender(account, r.evmRpcUrl) },
      stellar: { server, signer: stellar.signer },
      horizonUrl: r.horizonUrl,
      iris: {
        baseUrl: r.irisBaseUrl,
        intervalMs: pollIntervalMs(args),
        timeoutMs: timeoutMs(args),
      },
      onProgress: (event) => {
        if (!flagBool(args, "json")) printStep(event);
      },
    });

    heading("Transfer complete");
    log(`  USDC sent: ${amount} (${result.checks.normalized!.amount6} CCTP subunits → ${result.checks.normalized!.amountStellar7} Stellar SAC units)`);
    log(`  recipient: ${result.checks.normalized!.forwardRecipient}`);
    if (result.approveTxHash) explorer("Approve tx", baseTxUrl(result.approveTxHash));
    explorer("Burn tx", result.burnExplorerUrl);
    explorer("Mint tx", result.mintExplorerUrl);
    log(`  BURN_TX=${result.burnTxHash}`);
    log(`  MINT_TX=${result.mintTxHash}`);
    if (flagBool(args, "json")) {
      log(JSON.stringify(result, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
    }
  } catch (error) {
    if (error instanceof TransferBlockedError) {
      if (flagBool(args, "json")) {
        log(JSON.stringify({ blocked: true, checks: error.checks }, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
      } else {
        printChecks(request, error.checks);
      }
      process.exitCode = 2;
      return;
    }
    if (error instanceof AttestationPendingError) {
      heading("Burn confirmed; attestation still pending");
      log(`  ${error.message}`);
      explorer("Burn tx", error.burnExplorerUrl);
      log(`  BURN_TX=${error.burnTxHash}`);
      log(`  Resume with: pnpm cli rescue ${error.burnTxHash} --timeout-min 45`);
      process.exitCode = 3;
      return;
    }
    throw error;
  }
}

/**
 * Deliberately create a correctly forwarded burn whose recipient has no USDC
 * trustline, so it becomes stuck at mint_and_forward and can be rescued.
 */
async function cmdBurnStuck(args: ParsedArgs): Promise<void> {
  const r = runtime();
  const account = evmAccount();
  const recipient = flagString(args, "to") ?? stellarKeypair("STELLAR_STUCK_RECIPIENT_SECRET_KEY").publicKey();
  const amount = flagString(args, "amount") ?? "1";
  const parsedAmount6 = parseUsdcAmount(amount);
  if (parsedAmount6 <= 0n) throw new Error("Amount must be > 0");

  const info = await fetchStellarAccount(recipient, r.horizonUrl);
  if (info.usdcTrustline) {
    throw new Error(`Refusing to create a stuck transfer: recipient ${recipient} already has a USDC trustline.`);
  }
  if (!info.exists) throw new Error(`Recipient ${recipient} does not exist; fund it with Friendbot first.`);

  heading("Create a stuck transfer (valid burn, recipient has no USDC trustline)");
  log(`  amount ${amount} USDC | EVM burner ${account.address} | forwardRecipient ${recipient}`);
  log(`  This bypasses the pre-sign gate on purpose (low-level approveAndBurn) but still uses CctpForwarder + hook data.`);
  const client = createBaseSepoliaPublicClient(r.evmRpcUrl);
  const sender = makeEvmSender(account, r.evmRpcUrl);
  const result = await approveAndBurn({
    client,
    sender,
    params: { amount6: parsedAmount6, forwardRecipient: recipient },
    onProgress: (event: EvmProgressEvent) => {
      if (event.type === "approving") {
        if (event.hash) {
          log(`  [..] approve tx ${event.hash}`);
          explorer("Approve tx", baseTxUrl(event.hash));
        } else {
          log(`  [>>] ${event.detail}`);
        }
      } else if (event.type === "burn_confirmed") {
        log(`  [OK] ${event.detail}`);
      } else if (event.type === "approval_confirmed") {
        log(`  [OK] ${event.detail}`);
      } else {
        log(`  [>>] ${event.detail}`);
      }
    },
  });
  heading("Stuck burn confirmed (intentionally not minted)");
  if (result.approveTxHash) explorer("Approve tx", baseTxUrl(result.approveTxHash));
  explorer("Burn tx", baseTxUrl(result.burnTxHash));
  log(`  BURN_TX=${result.burnTxHash}`);
  log(`  message bytes: ${(result.messageHex.length - 2) / 2}`);
  log(`  Next: wait for attestation, then run: pnpm cli rescue ${result.burnTxHash} --timeout-min 45`);
  log(`  Or inspect now: pnpm cli status ${result.burnTxHash}`);
  if (flagBool(args, "json")) {
    log(
      JSON.stringify(
        { burnTxHash: result.burnTxHash, approveTxHash: result.approveTxHash, messageHex: result.messageHex, hookData: result.hookData, recipient },
        (_k, v) => (typeof v === "bigint" ? v.toString() : v),
        2,
      ),
    );
  }
}

function rescueInspectArgs(r: ReturnType<typeof runtime>, burnTxHash: string): RescueInspectArgs {
  return {
    burnTxHash,
    evmClient: createBaseSepoliaPublicClient(r.evmRpcUrl),
    stellarServer: createStellarRpcServer(r.stellarRpcUrl),
    irisBaseUrl: r.irisBaseUrl,
    horizonUrl: r.horizonUrl,
  };
}

function findRecipientSigner(requiredAccount: string | null | undefined): StellarSigner | undefined {
  if (!requiredAccount) return undefined;
  for (const name of ["STELLAR_RECIPIENT_SECRET_KEY", "STELLAR_STUCK_RECIPIENT_SECRET_KEY", "STELLAR_SECRET_KEY"] as const) {
    const value = env(name);
    if (!value) continue;
    const kp = Keypair.fromSecret(value);
    if (kp.publicKey() === requiredAccount) return keypairSigner(value);
  }
  return undefined;
}

function printRescueReport(report: Awaited<ReturnType<typeof inspectRescue>>, json: boolean): void {
  if (json) {
    log(JSON.stringify(report, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
    return;
  }
  heading(`Rescue status: ${report.status}`);
  log(`  ${report.reason}`);
  if (report.fix) log(`  FIX: ${report.fix}`);
  log(`  burn: ${report.burnTxHash}`);
  explorer("Burn tx", report.burnExplorerUrl);
  if (report.amountLabel) log(`  amount: ${report.amountLabel} | recipient: ${report.forwardRecipient ?? "?"} (${report.recipientKind ?? "?"}…)`);
  log(`  attestation: ${report.attestationReady ? "complete" : report.irisStatus ?? "not checked"} | nonce used: ${report.nonceUsed === null ? "unknown" : report.nonceUsed}`);
  if (report.recipientAccount) log(`  recipient account exists: ${report.accountExists} | USDC trustline: ${report.hasTrustline}`);
  for (const detail of report.details) log(`  • ${detail}`);
}

async function cmdStatus(args: ParsedArgs): Promise<void> {
  const r = runtime();
  const hash = args.positional[0];
  if (!hash) throw new Error("Usage: pnpm cli status <burnTxHash>");
  const report = await inspectRescue(rescueInspectArgs(r, hash));
  printRescueReport(report, flagBool(args, "json"));
}

async function cmdRescue(args: ParsedArgs): Promise<void> {
  const r = runtime();
  const hash = args.positional[0];
  if (!hash) throw new Error("Usage: pnpm cli rescue <burnTxHash> [--no-trustline] [--timeout-min 45] [--json]");
  const argsForRescue = rescueInspectArgs(r, hash);
  const stellar = stellarSender();
  const pre = await inspectRescue(argsForRescue);
  const recipientSigner = findRecipientSigner(pre.recipientAccount);

  if (pre.status === "unrecoverable" || pre.status === "completed") {
    printRescueReport(pre, flagBool(args, "json"));
    return;
  }

  log(`  Stellar fee payer for mint_and_forward: ${stellar.publicKey}`);
  if (pre.hasTrustline === false && pre.recipientAccount) {
    log(`  Trustline signer: ${recipientSigner ? recipientSigner.publicKey : "(no matching recipient key in .env)"}`);
  }

  const result = await rescueTransfer({
    ...argsForRescue,
    stellarSigner: stellar.signer,
    recipientSigner,
    autoTrustline: !flagBool(args, "no-trustline"),
    pollIntervalMs: pollIntervalMs(args),
    pollTimeoutMs: timeoutMs(args),
    onProgress: (event) => {
      if (!flagBool(args, "json")) printRescueProgress(event);
    },
  });

  if (flagBool(args, "json")) {
    log(JSON.stringify(result, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
    return;
  }
  heading(`Rescue result: ${result.status}`);
  log(`  ${result.reason}`);
  if (result.fix) log(`  FIX: ${result.fix}`);
  if (result.trustlineTxHash) explorer("Trustline tx", stellarTxUrl(result.trustlineTxHash));
  if (result.mintTxHash) explorer("Mint tx", stellarTxUrl(result.mintTxHash));
  if (result.balanceBefore !== undefined) log(`  recipient USDC balance: ${result.balanceBefore ?? "unavailable"} → ${result.balanceAfter ?? "unavailable"}`);
  if (result.mintTxHash) {
    log(`  TRUSTLINE_TX=${result.trustlineTxHash ?? "(not needed)"}`);
    log(`  MINT_TX=${result.mintTxHash}`);
  }
  for (const detail of result.details) log(`  • ${detail}`);
}

async function cmdInitGoodTrustline(): Promise<void> {
  const r = runtime();
  const kp = stellarKeypair("STELLAR_RECIPIENT_SECRET_KEY");
  heading("Add testnet USDC trustline for the good recipient");
  log(`  account: ${kp.publicKey()}`);
  const result = await addUsdcTrustline({ signer: keypairSigner(kp.secret()), horizonUrl: r.horizonUrl });
  log(`  [OK] Trustline confirmed: ${result.hash}`);
  explorer("Trustline tx", result.explorerUrl);
}

function usage(): void {
  log(`LandingCheck CLI (Base Sepolia → Stellar Testnet via Circle CCTP V2)

Usage: pnpm cli <command> [options]

Commands:
  keys [--new]             Show testnet addresses from .env, or generate .env if missing
  fund-stellar [--trustline good|all]
                           Fund all three Stellar accounts with XLM via Friendbot
  verify-config            Verify Circle addresses/domains/decimals against live testnets
  balances                 Show Base Sepolia + Stellar balances for .env accounts
  check [options]          Run the 8 pre-sign checks only
  send [options]           Check → approve/burn → attestation → mint_and_forward
  burn-stuck [--amount N] [--to G…]
                           Test helper: valid burn to a recipient with no USDC trustline
  status <burnTxHash>      Report rescue state without broadcasting anything
  rescue <burnTxHash> [--no-trustline] [--timeout-min 45]
                           Add trustline if missing, wait for attestation, mint, verify
  trustline-good           Add USDC trustline for STELLAR_RECIPIENT_SECRET_KEY

Check/send options:
  --amount <USDC>          Default 1
  --to <G…|M…|C…>          Default good recipient (send) / stuck recipient (burn-stuck)
  --mint <strkey|bytes32>  Default CctpForwarder (edit to test blocking)
  --caller <strkey|bytes32> Default CctpForwarder (edit to test blocking)
  --evm <address>          Override displayed/checked EVM burner
  --timeout-min <minutes>  Attestation poll timeout; default 45, use 0 for one check
  --poll-ms <ms>           Attestation poll interval; default 5000
  --json                   Machine-readable output

All commands are testnet only. Secrets live in .env and are never printed.`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const command = args.positional.shift() ?? "help";
  switch (command) {
    case "keys":
      cmdKeys(args);
      break;
    case "fund-stellar":
      await cmdFundStellar(args);
      break;
    case "verify-config":
      await cmdVerifyConfig();
      break;
    case "balances":
      await cmdBalances(args);
      break;
    case "check":
      await cmdCheck(args);
      break;
    case "send":
      await cmdSend(args);
      break;
    case "burn-stuck":
      await cmdBurnStuck(args);
      break;
    case "status":
      await cmdStatus(args);
      break;
    case "rescue":
      await cmdRescue(args);
      break;
    case "trustline-good":
      await cmdInitGoodTrustline();
      break;
    case "help":
    case "--help":
    case "-h":
      usage();
      break;
    default:
      throw new Error(`Unknown command "${command}". Run "pnpm cli help".`);
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`\nERROR: ${message}\n`);
  if (process.env.DEBUG && error instanceof Error && error.stack) process.stderr.write(`${error.stack}\n`);
  process.exitCode = 1;
});
