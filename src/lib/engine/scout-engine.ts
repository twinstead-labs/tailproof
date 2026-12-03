import "server-only";

import { randomUUID } from "node:crypto";
import {
  CoinGeckoError,
  type SimpleTokenPriceEntry,
  fetchSolanaLongTailPools,
  fetchSolanaSimpleTokenPrices,
  fetchSolanaTokenWithPools,
} from "@/lib/clients/coingecko";
import { runDeterministicAudit } from "@/lib/engine/audit-runner";
import {
  type LedgerStats,
  ONE_HOUR_MS,
  classifyAuditReality,
  computeLedgerStats,
  planAuditCheckpoints,
} from "@/lib/engine/scout-metrics";
import {
  type ScoutRunRecord,
  type StorageMode,
  acquireScoutLock,
  getLedgerState,
  releaseScoutLock,
  saveLedgerState,
} from "@/lib/storage/ledger-store";
import type { AuditCheckpoint, AuditLedgerEntry } from "@/lib/types/evidence";

export { classifyAuditReality, computeLedgerStats };
export type { LedgerStats };

export interface ScoutCycleOptions {
  maxNewCalls?: number;
  maxAuditsPerRun?: number;
  dedupHours?: number;
}

export interface ScoutCycleResult {
  ok: boolean;
  run: ScoutRunRecord;
  stats: LedgerStats;
  storageMode: StorageMode;
}

function createPendingCheckpoint(): AuditCheckpoint {
  return {
    checkedAt: null,
    priceUsd: null,
    liquidityUsd: null,
    priceChangePct: null,
    liquidityChangePct: null,
    realityStatus: "PENDING",
    reason: null,
  };
}

/**
 * Executes one autonomous TailProof Scout & Self-Audit cycle under a distributed lock:
 * - Phase A: Discovers long-tail Solana pools, audits up to `maxNewCalls` tokens,
 *   and records T+0 snapshots with PENDING 1h/4h checkpoints.
 * - Phase B: Re-checks up to `maxAuditsPerRun` entries inside strict T+1h (1h–3h)
 *   and T+4h (4h–12h) windows, expiring missed >3h 1h checks without double-stamping.
 */
export async function runAutonomousScoutCycle(
  options: ScoutCycleOptions = {}
): Promise<ScoutCycleResult> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();

  const lockToken = await acquireScoutLock(90);
  if (!lockToken) {
    const currentState = await getLedgerState();
    const finishedMs = Date.now();
    return {
      ok: true,
      run: {
        runId: randomUUID(),
        startedAt,
        finishedAt: new Date(finishedMs).toISOString(),
        durationMs: finishedMs - startedMs,
        status: "degraded",
        candidatesFound: 0,
        recordedCalls: 0,
        audited1hCount: 0,
        audited4hCount: 0,
        recordedSymbols: [],
        errors: ["Another scout cycle is already in progress."],
      },
      stats: computeLedgerStats(currentState.entries),
      storageMode: currentState.storageMode,
    };
  }

  try {
    const maxNewCalls = options.maxNewCalls ?? 2;
    const maxAuditsPerRun = options.maxAuditsPerRun ?? 10;
    const dedupHours = options.dedupHours ?? 6;
    const dedupWindowMs = dedupHours * ONE_HOUR_MS;

    const errors: string[] = [];
    const state = await getLedgerState();
    const entries: AuditLedgerEntry[] = [...state.entries];

    // --- Phase A: Scout & Record (T+0) ---
    let candidatesFound = 0;
    let recordedCalls = 0;
    const recordedSymbols: string[] = [];

    try {
      const scoutResult = await fetchSolanaLongTailPools();
      candidatesFound = scoutResult.candidates.length;

      const recentTokens = new Set<string>();
      const recentSymbols = new Set<string>();
      for (const existing of entries) {
        const createdMs = Date.parse(existing.createdAt);
        if (
          Number.isFinite(createdMs) &&
          startedMs - createdMs <= dedupWindowMs
        ) {
          recentTokens.add(existing.tokenAddress);
          const normalizedSymbol = existing.symbol?.trim().toLowerCase();
          if (normalizedSymbol) {
            recentSymbols.add(normalizedSymbol);
          }
        }
      }

      const selected: typeof scoutResult.candidates = [];
      for (const candidate of scoutResult.candidates) {
        if (selected.length >= maxNewCalls) {
          break;
        }
        if (recentTokens.has(candidate.tokenAddress)) {
          continue;
        }
        const normalizedCandidateSymbol = candidate.baseSymbol
          ?.trim()
          .toLowerCase();
        if (
          normalizedCandidateSymbol &&
          recentSymbols.has(normalizedCandidateSymbol)
        ) {
          continue;
        }
        selected.push(candidate);
        recentTokens.add(candidate.tokenAddress);
        if (normalizedCandidateSymbol) {
          recentSymbols.add(normalizedCandidateSymbol);
        }
      }

      for (const candidate of selected) {
        try {
          const packet = await runDeterministicAudit(candidate.tokenAddress, {
            solAmount: 1,
          });

          const priceUsd =
            packet.pillars.tokenPools?.evidence.priceUsd.status === "OK"
              ? packet.pillars.tokenPools.evidence.priceUsd.value
              : candidate.priceUsd;

          const liquidityUsd =
            packet.pillars.tokenPools?.evidence.totalReserveInUsd.status ===
            "OK"
              ? packet.pillars.tokenPools.evidence.totalReserveInUsd.value
              : packet.pillars.tokenPools?.evidence.primaryPoolLiquidityUsd
                    .status === "OK"
                ? packet.pillars.tokenPools.evidence.primaryPoolLiquidityUsd
                    .value
                : candidate.liquidityUsd;

          const poolAddress =
            packet.pillars.tokenPools?.evidence.primaryPoolAddress.status ===
            "OK"
              ? packet.pillars.tokenPools.evidence.primaryPoolAddress.value
              : candidate.poolAddress;

          const symbol =
            packet.pillars.tokenInfo?.evidence.symbol.status === "OK"
              ? packet.pillars.tokenInfo.evidence.symbol.value
              : candidate.baseSymbol;

          const liquidityToFdvPct =
            packet.computedMetrics.liquidityToFdvPct.status === "OK"
              ? packet.computedMetrics.liquidityToFdvPct.value
              : null;

          const roundTripLossPct =
            packet.pillars.executionGuard?.roundTripLossPct.status === "OK"
              ? packet.pillars.executionGuard.roundTripLossPct.value
              : null;

          const tokenProgram =
            packet.pillars.onchain?.evidence.tokenProgram.status === "OK"
              ? packet.pillars.onchain.evidence.tokenProgram.value
              : null;

          const newEntry: AuditLedgerEntry = {
            id: randomUUID(),
            tokenAddress: candidate.tokenAddress,
            poolAddress,
            poolName: candidate.poolName,
            symbol,
            verdict: packet.verdict,
            riskScore: packet.riskScore,
            initialPriceUsd: priceUsd,
            initialLiquidityUsd: liquidityUsd,
            liquidityToFdvPct,
            roundTripLossPct,
            tokenProgram,
            riskFlags: packet.riskFlags,
            createdAt: packet.evaluatedAt,
            check1h: createPendingCheckpoint(),
            check4h: createPendingCheckpoint(),
          };

          entries.unshift(newEntry);
          recentTokens.add(candidate.tokenAddress);
          recordedCalls += 1;
          recordedSymbols.push(symbol ?? candidate.tokenAddress.slice(0, 6));
        } catch (err: unknown) {
          errors.push(
            `Scout audit failed for ${candidate.tokenAddress}: ${err instanceof Error ? err.message : "unknown error"}`
          );
        }
      }
    } catch (err: unknown) {
      errors.push(
        `Long-tail pool scouting failed: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }

    // --- Phase B: Self-Audit Verification (Strict T+1h & T+4h Windows) ---
    let audited1hCount = 0;
    let audited4hCount = 0;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const plan = planAuditCheckpoints(entries, nowMs, maxAuditsPerRun);

    for (const expiredIdx of plan.expired1hIndices) {
      entries[expiredIdx].check1h = {
        checkedAt: nowIso,
        priceUsd: null,
        liquidityUsd: null,
        priceChangePct: null,
        liquidityChangePct: null,
        realityStatus: "DATA_UNAVAILABLE",
        reason: "Missed T+1h verification window (> 3h elapsed).",
      };
    }

    if (plan.dueTargets.length > 0) {
      const dueAddresses = plan.dueTargets.map((d) => d.entry.tokenAddress);
      let batchPrices: Record<string, SimpleTokenPriceEntry> = {};
      try {
        batchPrices = await fetchSolanaSimpleTokenPrices(dueAddresses);
      } catch {
        // Non-fatal; primary per-token lookup runs below
      }

      const poolChecks = await Promise.allSettled(
        plan.dueTargets.map((d) =>
          fetchSolanaTokenWithPools(d.entry.tokenAddress)
        )
      );

      for (let i = 0; i < plan.dueTargets.length; i++) {
        const due = plan.dueTargets[i];
        const poolOutcome = poolChecks[i];
        const batchFallback = batchPrices[due.entry.tokenAddress];
        const checkedAt = new Date().toISOString();

        let delisted = false;
        let currentPriceUsd: number | null = null;
        let currentLiquidityUsd: number | null = null;

        if (poolOutcome.status === "fulfilled") {
          const ev = poolOutcome.value.evidence;
          currentPriceUsd =
            ev.priceUsd.status === "OK" ? ev.priceUsd.value : null;
          currentLiquidityUsd =
            ev.totalReserveInUsd.status === "OK"
              ? ev.totalReserveInUsd.value
              : ev.primaryPoolLiquidityUsd.status === "OK"
                ? ev.primaryPoolLiquidityUsd.value
                : null;
        } else if (
          poolOutcome.reason instanceof CoinGeckoError &&
          poolOutcome.reason.code === "NOT_FOUND"
        ) {
          delisted = true;
        } else {
          errors.push(
            `Self-audit fetch failed for ${due.entry.tokenAddress}: ${poolOutcome.reason instanceof Error ? poolOutcome.reason.message : "unknown error"}`
          );
        }

        if (!delisted && batchFallback) {
          if (currentPriceUsd === null && batchFallback.priceUsd !== null) {
            currentPriceUsd = batchFallback.priceUsd;
          }
          if (
            currentLiquidityUsd === null &&
            batchFallback.totalReserveInUsd !== null
          ) {
            currentLiquidityUsd = batchFallback.totalReserveInUsd;
          }
        }

        const reality = classifyAuditReality({
          initialPriceUsd: due.entry.initialPriceUsd,
          initialLiquidityUsd: due.entry.initialLiquidityUsd,
          currentPriceUsd,
          currentLiquidityUsd,
          delisted,
        });

        const checkpoint: AuditCheckpoint = {
          checkedAt,
          priceUsd: currentPriceUsd,
          liquidityUsd: currentLiquidityUsd,
          priceChangePct: reality.priceChangePct,
          liquidityChangePct: reality.liquidityChangePct,
          realityStatus: reality.realityStatus,
          reason: reality.reason,
        };

        const isResolved =
          reality.realityStatus === "MATERIALIZED_RISK" ||
          reality.realityStatus === "HOLDING_STABLE";

        const target = entries[due.entryIndex];
        if (due.due1h) {
          target.check1h = checkpoint;
          if (isResolved) {
            audited1hCount += 1;
          }
        }
        if (due.due4h) {
          target.check4h = checkpoint;
          if (isResolved) {
            audited4hCount += 1;
          }
        }
      }
    }

    const finishedMs = Date.now();
    const status: ScoutRunRecord["status"] =
      errors.length === 0
        ? "ok"
        : recordedCalls > 0 || audited1hCount > 0 || audited4hCount > 0
          ? "degraded"
          : "error";

    const run: ScoutRunRecord = {
      runId: randomUUID(),
      startedAt,
      finishedAt: new Date(finishedMs).toISOString(),
      durationMs: finishedMs - startedMs,
      status,
      candidatesFound,
      recordedCalls,
      audited1hCount,
      audited4hCount,
      recordedSymbols,
      errors,
    };

    const runs = [run, ...state.runs];
    const storageMode = await saveLedgerState(entries, runs);
    const stats = computeLedgerStats(entries);

    return {
      ok: status !== "error",
      run,
      stats,
      storageMode,
    };
  } finally {
    await releaseScoutLock(lockToken);
  }
}
