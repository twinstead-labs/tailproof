import { NextRequest, NextResponse } from "next/server";
import {
  CoinGeckoError,
  fetchSolanaTokenWithPools,
} from "@/lib/clients/coingecko";
import {
  DEFAULT_SOL_AMOUNT,
  WSOL_MINT,
  enrichJupiterRoundTripWithSpread,
  simulateJupiterRoundTrip,
} from "@/lib/clients/jupiter";
import {
  SOLANA_BASE58_ADDRESS_PATTERN,
  fetchSolanaMintOnchain,
} from "@/lib/clients/solana-rpc";
import { parseFiniteNumber } from "@/lib/types/evidence";

const DEFAULT_SOLANA_TOKEN = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const MIN_SOL_AMOUNT = 0.1;
const MAX_SOL_AMOUNT = 10;
const ATTRIBUTION = "Powered by CoinGecko API";

interface SpotErrorSummary {
  source: string;
  code: string;
  message: string;
}

function classifySpotError(err: unknown): { code: string; message: string } {
  if (err instanceof CoinGeckoError) {
    return { code: err.code, message: err.message };
  }
  if (err instanceof Error) {
    return { code: "UPSTREAM_ERROR", message: err.message };
  }
  return { code: "UPSTREAM_ERROR", message: "Unknown upstream error." };
}

export async function GET(request: NextRequest) {
  const startedAt = Date.now();

  const rawAddress = request.nextUrl.searchParams.get("address");
  const address = rawAddress ? rawAddress.trim() : DEFAULT_SOLANA_TOKEN;

  if (!SOLANA_BASE58_ADDRESS_PATTERN.test(address)) {
    return NextResponse.json(
      {
        status: "error" as const,
        latencyMs: Date.now() - startedAt,
        address,
        onchain: null,
        executionGuard: null,
        errors: [
          {
            source: "REQUEST_VALIDATION",
            code: "INVALID_ADDRESS",
            message:
              "Invalid Solana mint address format. Expected Base58 address (32-44 chars).",
          },
        ],
        attribution: ATTRIBUTION,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const rawSolAmount = request.nextUrl.searchParams.get("solAmount");
  let solAmount = DEFAULT_SOL_AMOUNT;

  if (rawSolAmount !== null && rawSolAmount.trim().length > 0) {
    const parsedAmount = parseFiniteNumber(rawSolAmount);
    if (parsedAmount === null || parsedAmount <= 0) {
      return NextResponse.json(
        {
          status: "error" as const,
          latencyMs: Date.now() - startedAt,
          address,
          onchain: null,
          executionGuard: null,
          errors: [
            {
              source: "REQUEST_VALIDATION",
              code: "INVALID_SOL_AMOUNT",
              message: "solAmount must be a positive finite number.",
            },
          ],
          attribution: ATTRIBUTION,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    solAmount = Math.min(MAX_SOL_AMOUNT, Math.max(MIN_SOL_AMOUNT, parsedAmount));
  }

  // Run Solana RPC, CoinGecko token spot, CoinGecko WSOL spot, and Jupiter round-trip
  // concurrently to stay within the <3s audit latency budget.
  const [onchainRes, cgTokenRes, cgSolRes, jupiterRes] =
    await Promise.allSettled([
      fetchSolanaMintOnchain(address),
      fetchSolanaTokenWithPools(address),
      fetchSolanaTokenWithPools(WSOL_MINT),
      simulateJupiterRoundTrip(address, { solAmount }),
    ]);

  const onchain =
    onchainRes.status === "fulfilled" ? onchainRes.value : null;

  const spotErrors: SpotErrorSummary[] = [];
  let cgTokenPriceUsd: number | null = null;
  let cgSolPriceUsd: number | null = null;

  if (cgTokenRes.status === "fulfilled") {
    cgTokenPriceUsd = cgTokenRes.value.evidence.priceUsd.value;
  } else {
    const err = classifySpotError(cgTokenRes.reason);
    spotErrors.push({
      source: "COINGECKO_TOKEN_POOLS",
      code: err.code,
      message: err.message,
    });
  }

  if (cgSolRes.status === "fulfilled") {
    cgSolPriceUsd = cgSolRes.value.evidence.priceUsd.value;
  } else {
    const err = classifySpotError(cgSolRes.reason);
    spotErrors.push({
      source: "COINGECKO_WSOL_POOLS",
      code: err.code,
      message: err.message,
    });
  }

  const rawJupiter =
    jupiterRes.status === "fulfilled" ? jupiterRes.value : null;
  const executionGuard = rawJupiter
    ? enrichJupiterRoundTripWithSpread(rawJupiter, {
        tokenDecimals: onchain?.evidence.decimals.value ?? null,
        cgTokenPriceUsd,
        cgSolPriceUsd,
      })
    : null;

  const latencyMs = Date.now() - startedAt;

  const onchainOk = onchain?.ok === true;
  const executionOk = executionGuard?.ok === true;
  const cgOk = cgTokenPriceUsd !== null && cgSolPriceUsd !== null;

  const successCount =
    (onchainOk ? 1 : 0) + (executionOk ? 1 : 0) + (cgOk ? 1 : 0);

  const status =
    successCount === 3 ? "ok" : successCount > 0 ? "degraded" : "error";

  return NextResponse.json(
    {
      status,
      latencyMs,
      address,
      onchain,
      executionGuard,
      spotReference: {
        cgTokenPriceUsd,
        cgSolPriceUsd,
        errors: spotErrors,
      },
      attribution: ATTRIBUTION,
    },
    {
      status: status === "error" ? 503 : 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
