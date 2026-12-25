import type { RescueProgress, RescueStatus, StepEvent, TransferStepId, TransferStepStatus } from "@landingcheck/core";

export type StepViewStatus = "idle" | "active" | "waiting" | "success" | "error" | "blocked" | "info";

export interface StepView {
  status: StepViewStatus;
  detail?: string;
  hash?: string;
  explorerUrl?: string;
  chain?: "base-sepolia" | "stellar" | "circle";
}

export type TransferStepMap = Record<TransferStepId, StepView>;
export type RescueStepId = RescueProgress["step"];
export type RescueStepMap = Record<RescueStepId, StepView>;

export interface StepMeta<T extends string> {
  id: T;
  label: string;
  hint: string;
}

export const TRANSFER_STEPS: StepMeta<TransferStepId>[] = [
  { id: "check", label: "Safety checks", hint: "Eight pre-sign checks run before anything is signed" },
  { id: "approve", label: "Approve USDC", hint: "USDC allowance for TokenMessengerV2 on Base Sepolia" },
  { id: "burn", label: "Burn on Base Sepolia", hint: "depositForBurnWithHook · Standard Transfer · domain 27" },
  { id: "attestation", label: "Circle attestation", hint: "Circle Iris signs the burn (typically 15–19 min)" },
  { id: "mint", label: "Mint on Stellar", hint: "CctpForwarder.mint_and_forward with the recipient hook" },
  { id: "complete", label: "Complete", hint: "Destination nonce consumed on Stellar" },
];

export const RESCUE_STEPS: StepMeta<RescueStepId>[] = [
  { id: "inspect", label: "Inspect burn", hint: "Read the Base Sepolia receipt, Iris, and Stellar nonce" },
  { id: "trustline", label: "Recipient trustline", hint: "Add the USDC trustline if the recipient is missing it" },
  { id: "attestation", label: "Circle attestation", hint: "Keep polling Circle Iris until the attestation is complete" },
  { id: "mint", label: "Mint on Stellar", hint: "mint_and_forward once the recipient can receive USDC" },
  { id: "verify", label: "Verify completion", hint: "Nonce consumed and recipient USDC balance checked" },
];

export function initialTransferSteps(): TransferStepMap {
  return {
    check: { status: "idle" },
    approve: { status: "idle" },
    burn: { status: "idle" },
    attestation: { status: "idle" },
    mint: { status: "idle" },
    complete: { status: "idle" },
  };
}

export function initialRescueSteps(): RescueStepMap {
  return {
    inspect: { status: "idle" },
    trustline: { status: "idle" },
    attestation: { status: "idle" },
    mint: { status: "idle" },
    verify: { status: "idle" },
  };
}

function statusFromTransfer(status: TransferStepStatus): StepViewStatus {
  return status === "pending" ? "idle" : status;
}

export function applyTransferStep(previous: TransferStepMap, event: StepEvent): TransferStepMap {
  const prior = previous[event.step];
  return {
    ...previous,
    [event.step]: {
      status: statusFromTransfer(event.status),
      detail: event.detail,
      hash: event.hash ?? prior?.hash,
      explorerUrl: event.explorerUrl ?? prior?.explorerUrl,
      chain: event.chain ?? prior?.chain,
    },
  };
}

export function applyRescueProgress(previous: RescueStepMap, event: RescueProgress): RescueStepMap {
  const prior = previous[event.step];
  return {
    ...previous,
    [event.step]: {
      status: event.status,
      detail: event.detail,
      hash: event.hash ?? prior?.hash,
      explorerUrl: event.explorerUrl ?? prior?.explorerUrl,
      chain: event.chain ?? prior?.chain,
    },
  };
}

export function statusLabel(status: StepViewStatus): string {
  switch (status) {
    case "idle":
      return "Pending";
    case "active":
      return "In progress";
    case "waiting":
      return "Waiting";
    case "success":
      return "Confirmed";
    case "error":
      return "Failed";
    case "blocked":
      return "Blocked";
    case "info":
      return "Info";
  }
}

export function chainLabel(chain?: StepView["chain"]): string | null {
  switch (chain) {
    case "base-sepolia":
      return "Base Sepolia explorer";
    case "stellar":
      return "Stellar Expert";
    case "circle":
      return "Circle Iris";
    default:
      return null;
  }
}

export interface RescueStatusMeta {
  label: string;
  tone: "ok" | "info" | "warn" | "danger";
  blurb: string;
}

export const RESCUE_STATUS: Record<RescueStatus, RescueStatusMeta> = {
  completed: {
    label: "Completed",
    tone: "ok",
    blurb: "The CCTP nonce is consumed on Stellar, so the mint already happened. Nothing more to sign.",
  },
  ready_to_mint: {
    label: "Ready to mint",
    tone: "info",
    blurb: "Valid burn and complete attestation. Run rescue to call mint_and_forward.",
  },
  needs_trustline: {
    label: "Needs USDC trustline",
    tone: "warn",
    blurb: "Recipient exists but lacks a USDC trustline. Rescue adds it, then mints.",
  },
  attestation_pending: {
    label: "Attestation pending",
    tone: "warn",
    blurb: "The burn is confirmed and safe. Circle's attestation is still pending — run rescue again to keep waiting and finish the mint.",
  },
  recipient_account_missing: {
    label: "Recipient account missing",
    tone: "warn",
    blurb: "Fund the recipient Stellar account with XLM, then run rescue again. The burn stays safe.",
  },
  unrecoverable: {
    label: "Unrecoverable",
    tone: "danger",
    blurb: "LandingCheck will not sign or broadcast anything for this burn.",
  },
};

/** Map an idle step to a "blocked" look after a blocked check (used only for timeline polish). */
export function markTransferError(steps: TransferStepMap, message: string): TransferStepMap {
  return {
    ...steps,
    check: { ...steps.check, status: "info", detail: message },
  };
}
