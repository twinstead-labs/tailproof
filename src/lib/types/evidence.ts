/**
 * Core data-grounding & fail-closed evidence contracts for TailProof.
 *
 * Strict rule: Financial metrics must never silently default to 0 when
 * missing, null, undefined, or unparseable. Any missing field MUST be
 * represented with status: "UNAVAILABLE" and value: null.
 */

export type EvidenceStatus = "OK" | "UNAVAILABLE" | "ERROR";

export type DataSource =
  | "COINGECKO_MEGAFILTER"
  | "COINGECKO_TOKEN_INFO"
  | "COINGECKO_TOKEN_POOLS"
  | "COINGECKO_TOP_HOLDERS"
  | "COINGECKO_OHLCV"
  | "COINGECKO_TRADES"
  | "SOLANA_RPC"
  | "JUPITER_QUOTE"
  | "TAILPROOF_COMPUTED";

export interface EvidenceField<T> {
  /** Unique key for clickable provenance citations, e.g., "cg.token.fdv_usd" */
  id: string;
  label: string;
  value: T | null;
  status: EvidenceStatus;
  source: DataSource;
  /** Exact relative API path or RPC method (never includes API keys) */
  endpoint: string;
  /** JSON path inside the raw upstream payload */
  rawPath: string;
  /** ISO 8601 timestamp when fetched */
  fetchedAt: string;
  error?: string;
}

export type Verdict = "PASS" | "WARN" | "BLOCK" | "INSUFFICIENT_DATA";

export type RiskSeverity = "INFO" | "WARN" | "CRITICAL";

export interface RiskFlag {
  code: string;
  severity: RiskSeverity;
  title: string;
  detail: string;
  evidenceIds: string[];
}

export type AuditRealityStatus =
  | "PENDING"
  | "MATERIALIZED_RISK"
  | "HOLDING_STABLE"
  | "DATA_UNAVAILABLE";

export interface AuditCheckpoint {
  checkedAt: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  priceChangePct: number | null;
  liquidityChangePct: number | null;
  realityStatus: AuditRealityStatus;
  reason?: string | null;
}

export interface AuditLedgerEntry {
  id: string;
  tokenAddress: string;
  poolAddress: string | null;
  poolName?: string | null;
  symbol: string | null;
  verdict: Verdict;
  riskScore: number | null;
  initialPriceUsd: number | null;
  initialLiquidityUsd: number | null;
  liquidityToFdvPct: number | null;
  roundTripLossPct: number | null;
  tokenProgram: string | null;
  riskFlags: RiskFlag[];
  createdAt: string;
  check1h: AuditCheckpoint | null;
  check4h: AuditCheckpoint | null;
}

/**
 * Safely parses numeric strings or numbers into finite numbers.
 * Strictly returns null for null, undefined, "", whitespace, NaN, Infinity,
 * booleans, or non-numeric strings — never defaults to 0.
 */
export function parseFiniteNumber(input: unknown): number | null {
  if (typeof input === "number") {
    return Number.isFinite(input) ? input : null;
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Safely trims and validates non-empty string values.
 * Returns null for null, undefined, whitespace-only strings, or non-strings.
 */
export function parseNonEmptyString(input: unknown): string | null {
  if (typeof input !== "string") {
    return null;
  }
  const trimmed = input.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface EvidenceBaseParams {
  id: string;
  label: string;
  source: DataSource;
  endpoint: string;
  rawPath: string;
  fetchedAt: string;
}

export function okEvidence<T>(
  params: EvidenceBaseParams & { value: T }
): EvidenceField<T> {
  return {
    id: params.id,
    label: params.label,
    value: params.value,
    status: "OK",
    source: params.source,
    endpoint: params.endpoint,
    rawPath: params.rawPath,
    fetchedAt: params.fetchedAt,
  };
}

export function unavailableEvidence<T>(
  params: EvidenceBaseParams & { error?: string }
): EvidenceField<T> {
  return {
    id: params.id,
    label: params.label,
    value: null,
    status: "UNAVAILABLE",
    source: params.source,
    endpoint: params.endpoint,
    rawPath: params.rawPath,
    fetchedAt: params.fetchedAt,
    ...(params.error ? { error: params.error } : {}),
  };
}

export function errorEvidence<T>(
  params: EvidenceBaseParams & { error: string }
): EvidenceField<T> {
  return {
    id: params.id,
    label: params.label,
    value: null,
    status: "ERROR",
    source: params.source,
    endpoint: params.endpoint,
    rawPath: params.rawPath,
    fetchedAt: params.fetchedAt,
    error: params.error,
  };
}
