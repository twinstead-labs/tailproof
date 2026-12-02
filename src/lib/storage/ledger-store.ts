import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Redis } from "@upstash/redis";
import type { AuditLedgerEntry } from "@/lib/types/evidence";

export type StorageMode = "upstash_redis" | "local_file" | "memory";

export interface ScoutRunRecord {
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  status: "ok" | "degraded" | "error";
  candidatesFound: number;
  recordedCalls: number;
  audited1hCount: number;
  audited4hCount: number;
  recordedSymbols: string[];
  errors: string[];
}

export interface LedgerState {
  entries: AuditLedgerEntry[];
  runs: ScoutRunRecord[];
  storageMode: StorageMode;
}

const REDIS_ENTRIES_KEY = "tailproof:ledger:entries";
const REDIS_RUNS_KEY = "tailproof:scout:runs";
const REDIS_SCOUT_LOCK_KEY = "tailproof:scout:lock";
const MAX_ENTRIES = 100;
const MAX_RUNS = 30;

const LOCAL_DATA_DIR = path.join(process.cwd(), ".tailproof-data");
const LOCAL_LEDGER_PATH = path.join(LOCAL_DATA_DIR, "ledger.json");

interface MemoryLedgerStore {
  entries: AuditLedgerEntry[];
  runs: ScoutRunRecord[];
}

interface MemoryScoutLock {
  token: string;
  expiresAtMs: number;
}

const globalForLedger = globalThis as typeof globalThis & {
  __tailproofMemoryLedger?: MemoryLedgerStore;
  __tailproofScoutLock?: MemoryScoutLock | null;
};

function getMemoryStore(): MemoryLedgerStore {
  if (!globalForLedger.__tailproofMemoryLedger) {
    globalForLedger.__tailproofMemoryLedger = { entries: [], runs: [] };
  }
  return globalForLedger.__tailproofMemoryLedger;
}

function getUpstashClient(): Redis | null {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) {
    return null;
  }
  return new Redis({ url, token });
}

function capEntries(entries: AuditLedgerEntry[]): AuditLedgerEntry[] {
  return [...entries]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_ENTRIES);
}

function capRuns(runs: ScoutRunRecord[]): ScoutRunRecord[] {
  return [...runs]
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
    .slice(0, MAX_RUNS);
}

function normalizeJsonPayload<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) {
    return raw as T[];
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Reads persisted audit ledger entries and scout run records.
 * Priority: Upstash Redis -> local JSON file (.tailproof-data/ledger.json) -> in-memory fallback.
 */
export async function getLedgerState(): Promise<LedgerState> {
  const redis = getUpstashClient();
  if (redis) {
    try {
      const [rawEntries, rawRuns] = await Promise.all([
        redis.get(REDIS_ENTRIES_KEY),
        redis.get(REDIS_RUNS_KEY),
      ]);
      return {
        entries: capEntries(normalizeJsonPayload<AuditLedgerEntry>(rawEntries)),
        runs: capRuns(normalizeJsonPayload<ScoutRunRecord>(rawRuns)),
        storageMode: "upstash_redis",
      };
    } catch {
      // Fall through to local file / memory on transient Redis error
    }
  }

  try {
    const content = await readFile(LOCAL_LEDGER_PATH, "utf8");
    const parsed = JSON.parse(content) as {
      entries?: unknown;
      runs?: unknown;
    };
    const entries = capEntries(
      normalizeJsonPayload<AuditLedgerEntry>(parsed.entries)
    );
    const runs = capRuns(normalizeJsonPayload<ScoutRunRecord>(parsed.runs));
    globalForLedger.__tailproofMemoryLedger = { entries, runs };
    return {
      entries,
      runs,
      storageMode: "local_file",
    };
  } catch (err: unknown) {
    // Missing local file on first boot still reports local_file if writable;
    // actual read-only fallback happens on write.
    const isNotFound =
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: unknown }).code === "ENOENT";

    const mem = getMemoryStore();
    return {
      entries: capEntries(mem.entries),
      runs: capRuns(mem.runs),
      storageMode: isNotFound ? "local_file" : "memory",
    };
  }
}

/**
 * Persists audit ledger entries and scout run records (newest first, capped at 100 entries / 30 runs).
 */
export async function saveLedgerState(
  entries: AuditLedgerEntry[],
  runs: ScoutRunRecord[]
): Promise<StorageMode> {
  const cappedEntries = capEntries(entries);
  const cappedRuns = capRuns(runs);

  globalForLedger.__tailproofMemoryLedger = {
    entries: cappedEntries,
    runs: cappedRuns,
  };

  const redis = getUpstashClient();
  if (redis) {
    try {
      await Promise.all([
        redis.set(REDIS_ENTRIES_KEY, JSON.stringify(cappedEntries)),
        redis.set(REDIS_RUNS_KEY, JSON.stringify(cappedRuns)),
      ]);
      return "upstash_redis";
    } catch {
      // Fall through to local file / memory if Redis write fails
    }
  }

  try {
    await mkdir(LOCAL_DATA_DIR, { recursive: true });
    await writeFile(
      LOCAL_LEDGER_PATH,
      JSON.stringify(
        { entries: cappedEntries, runs: cappedRuns },
        null,
        2
      ),
      "utf8"
    );
    return "local_file";
  } catch {
    return "memory";
  }
}

/**
 * Acquires a distributed scout lock (Upstash Redis NX EX, or in-memory TTL locally).
 * Returns a lock token if acquired, or null if another scout cycle is active.
 */
export async function acquireScoutLock(
  ttlSeconds = 90
): Promise<string | null> {
  const token = randomUUID();
  const redis = getUpstashClient();

  if (redis) {
    try {
      const res = await redis.set(REDIS_SCOUT_LOCK_KEY, token, {
        nx: true,
        ex: ttlSeconds,
      });
      return res === "OK" ? token : null;
    } catch {
      // Fall through to in-memory lock if Redis check transiently errors
    }
  }

  const nowMs = Date.now();
  const current = globalForLedger.__tailproofScoutLock;
  if (current && current.expiresAtMs > nowMs) {
    return null;
  }

  globalForLedger.__tailproofScoutLock = {
    token,
    expiresAtMs: nowMs + ttlSeconds * 1000,
  };
  return token;
}

/**
 * Safely releases the distributed scout lock only if it is still owned by `lockToken`.
 */
export async function releaseScoutLock(lockToken: string): Promise<void> {
  const redis = getUpstashClient();
  if (redis) {
    try {
      const current = await redis.get<string>(REDIS_SCOUT_LOCK_KEY);
      if (current === lockToken) {
        await redis.del(REDIS_SCOUT_LOCK_KEY);
      }
    } catch {
      // Best-effort release; TTL guarantees eventual expiry
    }
  }

  if (globalForLedger.__tailproofScoutLock?.token === lockToken) {
    globalForLedger.__tailproofScoutLock = null;
  }
}
