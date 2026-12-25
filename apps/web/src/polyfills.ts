/**
 * Browser polyfills for @stellar/stellar-sdk and viem.
 * Must be imported before any module that loads @landingcheck/core.
 */
import { Buffer } from "buffer";

type PolyfilledGlobal = typeof globalThis & {
  Buffer?: typeof Buffer;
  global?: typeof globalThis;
  process?: { env: Record<string, string | undefined> };
};

const g = globalThis as PolyfilledGlobal;

if (!g.Buffer) g.Buffer = Buffer;
if (!g.global) g.global = globalThis;
if (!g.process) g.process = { env: {} };
