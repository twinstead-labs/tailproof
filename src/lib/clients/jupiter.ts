import "server-only";

import { z } from "zod";
import {
  type EvidenceField,
  errorEvidence,
  okEvidence,
  parseFiniteNumber,
  parseNonEmptyString,
  unavailableEvidence,
} from "@/lib/types/evidence";

export const DEFAULT_JUPITER_QUOTE_API_URL =
  "https://lite-api.jup.ag/swap/v1/quote";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const LAMPORTS_PER_SOL = 1_000_000_000;
export const DEFAULT_SOL_AMOUNT = 1;
export const DEFAULT_SLIPPAGE_BPS = 100;
export const DEFAULT_JUPITER_LEG_TIMEOUT_MS = 1800;
export const JUPITER_RETRY_BACKOFF_MS = 200;

const SOLANA_BASE58_ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type JupiterErrorCode =
  | "INVALID_MINT"
  | "WSOL_SELF_SWAP"
  | "NO_ROUTE"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "UPSTREAM_ERROR";

export interface JupiterRoundTripOptions {
  solAmount?: number;
  slippageBps?: number;
  tokenDecimals?: number | null;
  cgTokenPriceUsd?: number | null;
  cgSolPriceUsd?: number | null;
  legTimeoutMs?: number;
}

export interface JupiterQuoteLeg {
  ok: boolean;
  endpoint: string;
  fetchedAt: string;
  outAmountRaw: EvidenceField<string>;
  priceImpactPct: EvidenceField<number>;
  routeCount: EvidenceField<number>;
  error?: {
    code: JupiterErrorCode;
    message: string;
    statusCode?: number;
  };
}

export interface JupiterRoundTripResult {
  ok: boolean;
  tokenMint: string;
  solAmount: number;
  inputLamports: number;
  slippageBps: number;
  fetchedAt: string;
  returnSol: EvidenceField<number>;
  roundTripLossPct: EvidenceField<number>;
  sellRouteBlocked: EvidenceField<boolean>;
  impliedBuyPriceSol: EvidenceField<number>;
  cgBuySpreadPct: EvidenceField<number>;
  leg1: JupiterQuoteLeg;
  leg2: JupiterQuoteLeg | null;
  error?: {
    code: JupiterErrorCode;
    message: string;
  };
}

const JupiterQuoteResponseSchema = z
  .object({
    inAmount: z.string().optional(),
    outAmount: z.string(),
    priceImpactPct: z.union([z.string(), z.number()]).nullable().optional(),
    routePlan: z.array(z.unknown()).optional(),
  })
  .passthrough();

const JupiterErrorBodySchema = z
  .object({
    error: z.string().optional(),
    errorCode: z.string().optional(),
    message: z.string().optional(),
  })
  .passthrough();

function getQuoteEndpointPath(baseUrl: string): string {
  try {
    return new URL(baseUrl).pathname;
  } catch {
    return "/swap/v1/quote";
  }
}

function isNoRouteErrorBody(statusCode: number, bodyText: string): boolean {
  if (statusCode !== 400 && statusCode !== 404) {
    return false;
  }
  const normalized = bodyText.toLowerCase();
  return (
    normalized.includes("could_not_find_any_route") ||
    normalized.includes("no route") ||
    normalized.includes("token_not_tradable") ||
    normalized.includes("route_not_found")
  );
}

function buildEmptyLeg(
  legName: "leg1" | "leg2",
  endpoint: string,
  fetchedAt: string,
  errorCode: JupiterErrorCode,
  errorMessage: string,
  statusCode?: number
): JupiterQuoteLeg {
  const prefix = legName === "leg1" ? "jup.leg1" : "jup.leg2";
  const labelPrefix = legName === "leg1" ? "Buy Leg" : "Sell Leg";
  return {
    ok: false,
    endpoint,
    fetchedAt,
    outAmountRaw: unavailableEvidence({
      id: `${prefix}.out_amount`,
      label: `${labelPrefix} Out Amount`,
      source: "JUPITER_QUOTE",
      endpoint,
      rawPath: "outAmount",
      fetchedAt,
      error: errorMessage,
    }),
    priceImpactPct: unavailableEvidence({
      id: `${prefix}.price_impact_pct`,
      label: `${labelPrefix} Price Impact (%)`,
      source: "JUPITER_QUOTE",
      endpoint,
      rawPath: "priceImpactPct (x100)",
      fetchedAt,
      error: errorMessage,
    }),
    routeCount: unavailableEvidence({
      id: `${prefix}.route_count`,
      label: `${labelPrefix} Route Hops`,
      source: "JUPITER_QUOTE",
      endpoint,
      rawPath: "routePlan.length",
      fetchedAt,
      error: errorMessage,
    }),
    error: {
      code: errorCode,
      message: errorMessage,
      ...(statusCode !== undefined ? { statusCode } : {}),
    },
  };
}

async function fetchJupiterLeg(params: {
  legName: "leg1" | "leg2";
  baseUrl: string;
  inputMint: string;
  outputMint: string;
  amount: string;
  slippageBps: number;
  timeoutMs: number;
}): Promise<JupiterQuoteLeg> {
  const query = new URLSearchParams({
    inputMint: params.inputMint,
    outputMint: params.outputMint,
    amount: params.amount,
    slippageBps: String(params.slippageBps),
  });
  const basePath = getQuoteEndpointPath(params.baseUrl);
  const endpoint = `${basePath}?${query.toString()}`;
  const fullUrl = `${params.baseUrl}?${query.toString()}`;

  const prefix = params.legName === "leg1" ? "jup.leg1" : "jup.leg2";
  const labelPrefix = params.legName === "leg1" ? "Buy Leg" : "Sell Leg";

  const maxAttempts = 2;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);

    try {
      const response = await fetch(fullUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: controller.signal,
      });
      const fetchedAt = new Date().toISOString();

      if (response.status >= 500 && attempt === 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, JUPITER_RETRY_BACKOFF_MS)
        );
        continue;
      }

      if (!response.ok) {
        const rawText = await response.text().catch(() => "");
        let parsedMsg: string | null = null;
        try {
          const jsonErr = JupiterErrorBodySchema.safeParse(JSON.parse(rawText));
          if (jsonErr.success) {
            parsedMsg =
              parseNonEmptyString(jsonErr.data.error) ??
              parseNonEmptyString(jsonErr.data.message) ??
              parseNonEmptyString(jsonErr.data.errorCode);
          }
        } catch {
          // Ignore non-JSON error body
        }

        if (response.status === 429) {
          return buildEmptyLeg(
            params.legName,
            endpoint,
            fetchedAt,
            "RATE_LIMITED",
            parsedMsg ?? "Jupiter quote API rate limit exceeded (HTTP 429).",
            response.status
          );
        }

        if (isNoRouteErrorBody(response.status, rawText)) {
          return buildEmptyLeg(
            params.legName,
            endpoint,
            fetchedAt,
            "NO_ROUTE",
            parsedMsg ??
              "Jupiter found no swap route for this pair and amount.",
            response.status
          );
        }

        return buildEmptyLeg(
          params.legName,
          endpoint,
          fetchedAt,
          "UPSTREAM_ERROR",
          parsedMsg ?? `Jupiter quote API returned HTTP ${response.status}.`,
          response.status
        );
      }

      let rawJson: unknown;
      try {
        rawJson = await response.json();
      } catch {
        return buildEmptyLeg(
          params.legName,
          endpoint,
          fetchedAt,
          "UPSTREAM_ERROR",
          "Jupiter quote API returned invalid JSON.",
          response.status
        );
      }

      const parsed = JupiterQuoteResponseSchema.safeParse(rawJson);
      if (!parsed.success) {
        return buildEmptyLeg(
          params.legName,
          endpoint,
          fetchedAt,
          "UPSTREAM_ERROR",
          `Jupiter quote response schema mismatch: ${parsed.error.issues[0]?.message ?? "invalid payload"}`,
          response.status
        );
      }

      const outAmountStr = parseNonEmptyString(parsed.data.outAmount);
      // Jupiter returns priceImpactPct as a decimal ratio string (e.g. "0.001" = 0.1%).
      const rawImpactRatio = parseFiniteNumber(parsed.data.priceImpactPct);
      const priceImpactPctVal =
        rawImpactRatio !== null ? rawImpactRatio * 100 : null;
      const routeCountVal = Array.isArray(parsed.data.routePlan)
        ? parsed.data.routePlan.length
        : null;

      return {
        ok: outAmountStr !== null,
        endpoint,
        fetchedAt,
        outAmountRaw:
          outAmountStr !== null
            ? okEvidence({
                id: `${prefix}.out_amount`,
                label: `${labelPrefix} Out Amount`,
                value: outAmountStr,
                source: "JUPITER_QUOTE",
                endpoint,
                rawPath: "outAmount",
                fetchedAt,
              })
            : unavailableEvidence({
                id: `${prefix}.out_amount`,
                label: `${labelPrefix} Out Amount`,
                source: "JUPITER_QUOTE",
                endpoint,
                rawPath: "outAmount",
                fetchedAt,
              }),
        priceImpactPct:
          priceImpactPctVal !== null
            ? okEvidence({
                id: `${prefix}.price_impact_pct`,
                label: `${labelPrefix} Price Impact (%)`,
                value: priceImpactPctVal,
                source: "JUPITER_QUOTE",
                endpoint,
                rawPath: "priceImpactPct (x100)",
                fetchedAt,
              })
            : unavailableEvidence({
                id: `${prefix}.price_impact_pct`,
                label: `${labelPrefix} Price Impact (%)`,
                source: "JUPITER_QUOTE",
                endpoint,
                rawPath: "priceImpactPct (x100)",
                fetchedAt,
              }),
        routeCount:
          routeCountVal !== null
            ? okEvidence({
                id: `${prefix}.route_count`,
                label: `${labelPrefix} Route Hops`,
                value: routeCountVal,
                source: "JUPITER_QUOTE",
                endpoint,
                rawPath: "routePlan.length",
                fetchedAt,
              })
            : unavailableEvidence({
                id: `${prefix}.route_count`,
                label: `${labelPrefix} Route Hops`,
                source: "JUPITER_QUOTE",
                endpoint,
                rawPath: "routePlan.length",
                fetchedAt,
              }),
      };
    } catch (err: unknown) {
      if (attempt === 0) {
        await new Promise((resolve) =>
          setTimeout(resolve, JUPITER_RETRY_BACKOFF_MS)
        );
        continue;
      }

      const errTime = new Date().toISOString();
      if (err instanceof Error && err.name === "AbortError") {
        return buildEmptyLeg(
          params.legName,
          endpoint,
          errTime,
          "TIMEOUT",
          `Jupiter quote request timed out after ${params.timeoutMs}ms.`
        );
      }
      return buildEmptyLeg(
        params.legName,
        endpoint,
        errTime,
        "UPSTREAM_ERROR",
        err instanceof Error ? err.message : "Unknown Jupiter fetch failure."
      );
    } finally {
      clearTimeout(timer);
    }
  }

  return buildEmptyLeg(
    params.legName,
    endpoint,
    new Date().toISOString(),
    "UPSTREAM_ERROR",
    "Jupiter quote request failed after retry."
  );
}

/**
 * Computes deterministic implied buy price in SOL and CoinGecko spread (%)
 * given a completed (or attempted) Jupiter round-trip simulation and
 * external decimals + CoinGecko USD spot references.
 */
export function enrichJupiterRoundTripWithSpread(
  result: JupiterRoundTripResult,
  refs: {
    tokenDecimals?: number | null;
    cgTokenPriceUsd?: number | null;
    cgSolPriceUsd?: number | null;
  }
): JupiterRoundTripResult {
  const computedAt = new Date().toISOString();
  const buyOutNum = parseFiniteNumber(result.leg1.outAmountRaw.value);
  const decimals =
    typeof refs.tokenDecimals === "number" &&
    Number.isInteger(refs.tokenDecimals) &&
    refs.tokenDecimals >= 0 &&
    refs.tokenDecimals <= 18
      ? refs.tokenDecimals
      : null;

  let impliedBuyPriceSol: EvidenceField<number>;
  if (
    result.leg1.ok &&
    buyOutNum !== null &&
    buyOutNum > 0 &&
    decimals !== null &&
    result.solAmount > 0
  ) {
    const tokenUiAmount = buyOutNum / Math.pow(10, decimals);
    if (Number.isFinite(tokenUiAmount) && tokenUiAmount > 0) {
      impliedBuyPriceSol = okEvidence({
        id: "jup.computed.implied_buy_price_sol",
        label: "Implied Jupiter Buy Price (SOL)",
        value: result.solAmount / tokenUiAmount,
        source: "TAILPROOF_COMPUTED",
        endpoint: result.leg1.endpoint,
        rawPath: "solAmount / (leg1.outAmount / 10^decimals)",
        fetchedAt: computedAt,
      });
    } else {
      impliedBuyPriceSol = unavailableEvidence({
        id: "jup.computed.implied_buy_price_sol",
        label: "Implied Jupiter Buy Price (SOL)",
        source: "TAILPROOF_COMPUTED",
        endpoint: result.leg1.endpoint,
        rawPath: "solAmount / (leg1.outAmount / 10^decimals)",
        fetchedAt: computedAt,
      });
    }
  } else {
    impliedBuyPriceSol = unavailableEvidence({
      id: "jup.computed.implied_buy_price_sol",
      label: "Implied Jupiter Buy Price (SOL)",
      source: "TAILPROOF_COMPUTED",
      endpoint: result.leg1.endpoint,
      rawPath: "solAmount / (leg1.outAmount / 10^decimals)",
      fetchedAt: computedAt,
    });
  }

  const cgTokenUsd = parseFiniteNumber(refs.cgTokenPriceUsd);
  const cgSolUsd = parseFiniteNumber(refs.cgSolPriceUsd);

  let cgBuySpreadPct: EvidenceField<number>;
  if (
    impliedBuyPriceSol.status === "OK" &&
    impliedBuyPriceSol.value !== null &&
    cgTokenUsd !== null &&
    cgTokenUsd > 0 &&
    cgSolUsd !== null &&
    cgSolUsd > 0
  ) {
    const jupBuyUsd = impliedBuyPriceSol.value * cgSolUsd;
    const spreadPct = ((jupBuyUsd - cgTokenUsd) / cgTokenUsd) * 100;
    cgBuySpreadPct = okEvidence({
      id: "jup.computed.cg_buy_spread_pct",
      label: "Jupiter vs CoinGecko Buy Spread (%)",
      value: spreadPct,
      source: "TAILPROOF_COMPUTED",
      endpoint: result.leg1.endpoint,
      rawPath:
        "((impliedBuyPriceSol * cgSolPriceUsd - cgTokenPriceUsd) / cgTokenPriceUsd) * 100",
      fetchedAt: computedAt,
    });
  } else {
    cgBuySpreadPct = unavailableEvidence({
      id: "jup.computed.cg_buy_spread_pct",
      label: "Jupiter vs CoinGecko Buy Spread (%)",
      source: "TAILPROOF_COMPUTED",
      endpoint: result.leg1.endpoint,
      rawPath:
        "((impliedBuyPriceSol * cgSolPriceUsd - cgTokenPriceUsd) / cgTokenPriceUsd) * 100",
      fetchedAt: computedAt,
    });
  }

  return {
    ...result,
    impliedBuyPriceSol,
    cgBuySpreadPct,
  };
}

// --- Public Simulation Method ---

/**
 * Simulates a SOL -> Token -> SOL round-trip swap via Jupiter Quote API
 * to measure exit liquidity loss and detect one-way / blocked sell routes.
 */
export async function simulateJupiterRoundTrip(
  tokenMint: string,
  options: JupiterRoundTripOptions = {}
): Promise<JupiterRoundTripResult> {
  const startedAt = new Date().toISOString();
  const trimmedMint = tokenMint.trim();
  const solAmount =
    typeof options.solAmount === "number" &&
    Number.isFinite(options.solAmount) &&
    options.solAmount > 0
      ? options.solAmount
      : DEFAULT_SOL_AMOUNT;
  const slippageBps =
    typeof options.slippageBps === "number" &&
    Number.isInteger(options.slippageBps) &&
    options.slippageBps >= 0
      ? options.slippageBps
      : DEFAULT_SLIPPAGE_BPS;
  const inputLamports = Math.round(solAmount * LAMPORTS_PER_SOL);
  const legTimeoutMs = options.legTimeoutMs ?? DEFAULT_JUPITER_LEG_TIMEOUT_MS;
  const baseUrl =
    process.env.JUPITER_QUOTE_API_URL?.trim() || DEFAULT_JUPITER_QUOTE_API_URL;
  const endpointPath = getQuoteEndpointPath(baseUrl);

  const buildUnavailableComputedFields = (
    ts: string,
    err?: string,
    useError = false
  ) => {
    const mk = useError
      ? <T,>(id: string, label: string, rawPath: string) =>
          errorEvidence<T>({
            id,
            label,
            source: "TAILPROOF_COMPUTED",
            endpoint: endpointPath,
            rawPath,
            fetchedAt: ts,
            error: err ?? "Simulation failed.",
          })
      : <T,>(id: string, label: string, rawPath: string) =>
          unavailableEvidence<T>({
            id,
            label,
            source: "TAILPROOF_COMPUTED",
            endpoint: endpointPath,
            rawPath,
            fetchedAt: ts,
            ...(err ? { error: err } : {}),
          });

    return {
      returnSol: mk<number>(
        "jup.computed.return_sol",
        "Simulated Return (SOL)",
        "leg2.outAmount / 1e9"
      ),
      roundTripLossPct: mk<number>(
        "jup.computed.round_trip_loss_pct",
        "Round-Trip Execution Loss (%)",
        "((inputLamports - leg2.outAmount) / inputLamports) * 100"
      ),
      sellRouteBlocked: mk<boolean>(
        "jup.computed.sell_route_blocked",
        "Sell Route Blocked",
        "leg1.ok && leg2.error.code === 'NO_ROUTE'"
      ),
      impliedBuyPriceSol: mk<number>(
        "jup.computed.implied_buy_price_sol",
        "Implied Jupiter Buy Price (SOL)",
        "solAmount / (leg1.outAmount / 10^decimals)"
      ),
      cgBuySpreadPct: mk<number>(
        "jup.computed.cg_buy_spread_pct",
        "Jupiter vs CoinGecko Buy Spread (%)",
        "((impliedBuyPriceSol * cgSolPriceUsd - cgTokenPriceUsd) / cgTokenPriceUsd) * 100"
      ),
    };
  };

  if (!SOLANA_BASE58_ADDRESS_PATTERN.test(trimmedMint)) {
    const msg =
      "Invalid Solana mint address format. Expected Base58 string (32-44 chars).";
    return {
      ok: false,
      tokenMint: trimmedMint,
      solAmount,
      inputLamports,
      slippageBps,
      fetchedAt: startedAt,
      ...buildUnavailableComputedFields(startedAt, msg, true),
      leg1: buildEmptyLeg(
        "leg1",
        endpointPath,
        startedAt,
        "INVALID_MINT",
        msg
      ),
      leg2: null,
      error: { code: "INVALID_MINT", message: msg },
    };
  }

  if (trimmedMint === WSOL_MINT) {
    const msg = "Cannot simulate SOL-to-SOL round-trip";
    return {
      ok: false,
      tokenMint: trimmedMint,
      solAmount,
      inputLamports,
      slippageBps,
      fetchedAt: startedAt,
      ...buildUnavailableComputedFields(startedAt, msg, false),
      leg1: buildEmptyLeg(
        "leg1",
        endpointPath,
        startedAt,
        "WSOL_SELF_SWAP",
        msg
      ),
      leg2: null,
      error: { code: "WSOL_SELF_SWAP", message: msg },
    };
  }

  // Leg 1: Buy (WSOL -> Token)
  const leg1 = await fetchJupiterLeg({
    legName: "leg1",
    baseUrl,
    inputMint: WSOL_MINT,
    outputMint: trimmedMint,
    amount: String(inputLamports),
    slippageBps,
    timeoutMs: legTimeoutMs,
  });

  const zeroBigInt = BigInt(0);
  let leg1AmountBigInt = zeroBigInt;
  if (leg1.ok && leg1.outAmountRaw.value !== null) {
    try {
      leg1AmountBigInt = BigInt(leg1.outAmountRaw.value);
    } catch {
      leg1AmountBigInt = zeroBigInt;
    }
  }

  if (
    !leg1.ok ||
    leg1AmountBigInt <= zeroBigInt ||
    leg1.outAmountRaw.value === null
  ) {
    const errMsg =
      leg1.error?.message ?? "Leg 1 buy quote failed or returned zero output.";
    const errCode = leg1.error?.code ?? "UPSTREAM_ERROR";
    const baseResult: JupiterRoundTripResult = {
      ok: false,
      tokenMint: trimmedMint,
      solAmount,
      inputLamports,
      slippageBps,
      fetchedAt: leg1.fetchedAt,
      ...buildUnavailableComputedFields(leg1.fetchedAt, errMsg, false),
      leg1,
      leg2: null,
      error: { code: errCode, message: errMsg },
    };
    return enrichJupiterRoundTripWithSpread(baseResult, options);
  }

  // Leg 2: Sell (Token -> WSOL) using exact Leg 1 outAmount
  const leg2 = await fetchJupiterLeg({
    legName: "leg2",
    baseUrl,
    inputMint: trimmedMint,
    outputMint: WSOL_MINT,
    amount: leg1.outAmountRaw.value,
    slippageBps,
    timeoutMs: legTimeoutMs,
  });

  const finishedAt = leg2.fetchedAt;
  const sellOutLamports = parseFiniteNumber(leg2.outAmountRaw.value);

  const returnSol: EvidenceField<number> =
    leg2.ok && sellOutLamports !== null
      ? okEvidence({
          id: "jup.computed.return_sol",
          label: "Simulated Return (SOL)",
          value: sellOutLamports / LAMPORTS_PER_SOL,
          source: "TAILPROOF_COMPUTED",
          endpoint: leg2.endpoint,
          rawPath: "leg2.outAmount / 1e9",
          fetchedAt: finishedAt,
        })
      : unavailableEvidence({
          id: "jup.computed.return_sol",
          label: "Simulated Return (SOL)",
          source: "TAILPROOF_COMPUTED",
          endpoint: leg2.endpoint,
          rawPath: "leg2.outAmount / 1e9",
          fetchedAt: finishedAt,
          ...(leg2.error?.message ? { error: leg2.error.message } : {}),
        });

  const roundTripLossPct: EvidenceField<number> =
    leg2.ok && sellOutLamports !== null && inputLamports > 0
      ? okEvidence({
          id: "jup.computed.round_trip_loss_pct",
          label: "Round-Trip Execution Loss (%)",
          value: ((inputLamports - sellOutLamports) / inputLamports) * 100,
          source: "TAILPROOF_COMPUTED",
          endpoint: leg2.endpoint,
          rawPath: "((inputLamports - leg2.outAmount) / inputLamports) * 100",
          fetchedAt: finishedAt,
        })
      : unavailableEvidence({
          id: "jup.computed.round_trip_loss_pct",
          label: "Round-Trip Execution Loss (%)",
          source: "TAILPROOF_COMPUTED",
          endpoint: leg2.endpoint,
          rawPath: "((inputLamports - leg2.outAmount) / inputLamports) * 100",
          fetchedAt: finishedAt,
          ...(leg2.error?.message ? { error: leg2.error.message } : {}),
        });

  // Only flag sellRouteBlocked=true when Leg 1 succeeded and Leg 2 explicitly failed with NO_ROUTE.
  // Transient timeouts / 429s leave sellRouteBlocked as UNAVAILABLE (fail-closed, no false positives).
  let sellRouteBlocked: EvidenceField<boolean>;
  if (leg2.ok && sellOutLamports !== null && sellOutLamports > 0) {
    sellRouteBlocked = okEvidence({
      id: "jup.computed.sell_route_blocked",
      label: "Sell Route Blocked",
      value: false,
      source: "TAILPROOF_COMPUTED",
      endpoint: leg2.endpoint,
      rawPath: "leg1.ok && leg2.ok && leg2.outAmount > 0",
      fetchedAt: finishedAt,
    });
  } else if (!leg2.ok && leg2.error?.code === "NO_ROUTE") {
    sellRouteBlocked = okEvidence({
      id: "jup.computed.sell_route_blocked",
      label: "Sell Route Blocked",
      value: true,
      source: "TAILPROOF_COMPUTED",
      endpoint: leg2.endpoint,
      rawPath: "leg1.ok && leg2.error.code === 'NO_ROUTE'",
      fetchedAt: finishedAt,
    });
  } else {
    sellRouteBlocked = unavailableEvidence({
      id: "jup.computed.sell_route_blocked",
      label: "Sell Route Blocked",
      source: "TAILPROOF_COMPUTED",
      endpoint: leg2.endpoint,
      rawPath: "leg1.ok && leg2.error.code === 'NO_ROUTE'",
      fetchedAt: finishedAt,
      ...(leg2.error?.message ? { error: leg2.error.message } : {}),
    });
  }

  const baseResult: JupiterRoundTripResult = {
    ok: leg1.ok && leg2.ok && sellOutLamports !== null,
    tokenMint: trimmedMint,
    solAmount,
    inputLamports,
    slippageBps,
    fetchedAt: finishedAt,
    returnSol,
    roundTripLossPct,
    sellRouteBlocked,
    impliedBuyPriceSol: unavailableEvidence({
      id: "jup.computed.implied_buy_price_sol",
      label: "Implied Jupiter Buy Price (SOL)",
      source: "TAILPROOF_COMPUTED",
      endpoint: leg1.endpoint,
      rawPath: "solAmount / (leg1.outAmount / 10^decimals)",
      fetchedAt: finishedAt,
    }),
    cgBuySpreadPct: unavailableEvidence({
      id: "jup.computed.cg_buy_spread_pct",
      label: "Jupiter vs CoinGecko Buy Spread (%)",
      source: "TAILPROOF_COMPUTED",
      endpoint: leg1.endpoint,
      rawPath:
        "((impliedBuyPriceSol * cgSolPriceUsd - cgTokenPriceUsd) / cgTokenPriceUsd) * 100",
      fetchedAt: finishedAt,
    }),
    leg1,
    leg2,
    ...(!leg2.ok && leg2.error
      ? { error: { code: leg2.error.code, message: leg2.error.message } }
      : {}),
  };

  return enrichJupiterRoundTripWithSpread(baseResult, options);
}
