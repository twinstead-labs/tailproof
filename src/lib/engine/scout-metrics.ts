import type {
  AuditCheckpoint,
  AuditLedgerEntry,
  AuditRealityStatus,
  Verdict,
} from "@/lib/types/evidence";

export interface ClassifyAuditRealityInput {
  initialPriceUsd: number | null;
  initialLiquidityUsd: number | null;
  currentPriceUsd: number | null;
  currentLiquidityUsd: number | null;
  delisted?: boolean;
}

export interface ClassifyAuditRealityResult {
  realityStatus: AuditRealityStatus;
  priceChangePct: number | null;
  liquidityChangePct: number | null;
  reason: string;
}

export interface LedgerStats {
  totalCalls: number;
  byVerdict: Record<Verdict, number>;
  audited1hCount: number;
  audited4hCount: number;
  warnOrBlockAudited: number;
  warnOrBlockMaterializedRisk: number;
  passAudited: number;
  passHeldStable: number;
  pendingAuditsCount: number;
}

function isResolvedCheckpoint(
  checkpoint: AuditCheckpoint | null
): checkpoint is AuditCheckpoint & {
  realityStatus: "MATERIALIZED_RISK" | "HOLDING_STABLE";
} {
  return (
    checkpoint !== null &&
    (checkpoint.realityStatus === "MATERIALIZED_RISK" ||
      checkpoint.realityStatus === "HOLDING_STABLE")
  );
}

/**
 * Deterministically classifies T+1h / T+4h post-audit reality against T+0 snapshot.
 * Strictly fail-closed: missing live metrics become DATA_UNAVAILABLE (never 0).
 */
export function classifyAuditReality(
  input: ClassifyAuditRealityInput
): ClassifyAuditRealityResult {
  if (input.delisted === true) {
    return {
      realityStatus: "MATERIALIZED_RISK",
      priceChangePct: null,
      liquidityChangePct: null,
      reason: "Pool/token no longer indexed or delisted after initial call.",
    };
  }

  if (input.currentPriceUsd === null && input.currentLiquidityUsd === null) {
    return {
      realityStatus: "DATA_UNAVAILABLE",
      priceChangePct: null,
      liquidityChangePct: null,
      reason: "Live price and liquidity metrics are unavailable.",
    };
  }

  const priceChangePct =
    input.initialPriceUsd !== null &&
    input.initialPriceUsd > 0 &&
    input.currentPriceUsd !== null &&
    Number.isFinite(input.currentPriceUsd)
      ? ((input.currentPriceUsd - input.initialPriceUsd) /
          input.initialPriceUsd) *
        100
      : null;

  const liquidityChangePct =
    input.initialLiquidityUsd !== null &&
    input.initialLiquidityUsd > 0 &&
    input.currentLiquidityUsd !== null &&
    Number.isFinite(input.currentLiquidityUsd)
      ? ((input.currentLiquidityUsd - input.initialLiquidityUsd) /
          input.initialLiquidityUsd) *
        100
      : null;

  if (liquidityChangePct !== null && liquidityChangePct <= -30) {
    return {
      realityStatus: "MATERIALIZED_RISK",
      priceChangePct,
      liquidityChangePct,
      reason: `Liquidity drained by ${Math.abs(liquidityChangePct).toFixed(2)}% (>= 30% threshold).`,
    };
  }

  if (priceChangePct !== null && priceChangePct <= -40) {
    return {
      realityStatus: "MATERIALIZED_RISK",
      priceChangePct,
      liquidityChangePct,
      reason: `Price dropped by ${Math.abs(priceChangePct).toFixed(2)}% (>= 40% threshold).`,
    };
  }

  return {
    realityStatus: "HOLDING_STABLE",
    priceChangePct,
    liquidityChangePct,
    reason: "Price and liquidity remained within stability thresholds.",
  };
}

/**
 * Computes transparent "Calls vs Reality" metrics across the autonomous ledger.
 */
export function computeLedgerStats(entries: AuditLedgerEntry[]): LedgerStats {
  const byVerdict: Record<Verdict, number> = {
    PASS: 0,
    WARN: 0,
    BLOCK: 0,
    INSUFFICIENT_DATA: 0,
  };

  let audited1hCount = 0;
  let audited4hCount = 0;
  let warnOrBlockAudited = 0;
  let warnOrBlockMaterializedRisk = 0;
  let passAudited = 0;
  let passHeldStable = 0;
  let pendingAuditsCount = 0;

  for (const entry of entries) {
    byVerdict[entry.verdict] = (byVerdict[entry.verdict] ?? 0) + 1;

    const resolved1h = isResolvedCheckpoint(entry.check1h);
    const resolved4h = isResolvedCheckpoint(entry.check4h);

    if (resolved1h) {
      audited1hCount += 1;
    }
    if (resolved4h) {
      audited4hCount += 1;
    }

    if (
      entry.check1h?.realityStatus === "PENDING" ||
      entry.check4h?.realityStatus === "PENDING"
    ) {
      pendingAuditsCount += 1;
    }

    const latestOutcome = resolved4h
      ? entry.check4h!.realityStatus
      : resolved1h
        ? entry.check1h!.realityStatus
        : null;

    if (latestOutcome !== null) {
      if (entry.verdict === "WARN" || entry.verdict === "BLOCK") {
        warnOrBlockAudited += 1;
        if (latestOutcome === "MATERIALIZED_RISK") {
          warnOrBlockMaterializedRisk += 1;
        }
      } else if (entry.verdict === "PASS") {
        passAudited += 1;
        if (latestOutcome === "HOLDING_STABLE") {
          passHeldStable += 1;
        }
      }
    }
  }

  return {
    totalCalls: entries.length,
    byVerdict,
    audited1hCount,
    audited4hCount,
    warnOrBlockAudited,
    warnOrBlockMaterializedRisk,
    passAudited,
    passHeldStable,
    pendingAuditsCount,
  };
}
