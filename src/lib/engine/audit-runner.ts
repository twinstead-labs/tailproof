import "server-only";

import {
  CoinGeckoError,
  type SolanaPoolOhlcvResult,
  fetchSolanaPoolOhlcv,
  fetchSolanaRecentTrades,
  fetchSolanaTokenInfo,
  fetchSolanaTokenWithPools,
  fetchSolanaTopHolders,
} from "@/lib/clients/coingecko";
import {
  WSOL_MINT,
  enrichJupiterRoundTripWithSpread,
  simulateJupiterRoundTrip,
} from "@/lib/clients/jupiter";
import { fetchSolanaMintOnchain } from "@/lib/clients/solana-rpc";
import {
  type SourceErrorEntry,
  type TokenAuditPacket,
  evaluateTokenRisk,
} from "@/lib/engine/risk-engine";

function extractError(source: string, reason: unknown): SourceErrorEntry {
  if (reason instanceof CoinGeckoError) {
    return {
      source,
      code: reason.code,
      message: reason.message,
    };
  }
  if (reason instanceof Error) {
    return {
      source,
      code: "UPSTREAM_ERROR",
      message: reason.message,
    };
  }
  return {
    source,
    code: "UPSTREAM_ERROR",
    message: "Unknown upstream failure.",
  };
}

/**
 * Orchestrates a fast, two-wave parallel audit across CoinGecko Analyst API,
 * Solana JSON-RPC, and Jupiter Round-Trip Quote API, returning a deterministic
 * TokenAuditPacket with complete provenance.
 */
export async function runDeterministicAudit(
  mintAddress: string,
  options: { solAmount?: number } = {}
): Promise<TokenAuditPacket> {
  const startedAt = Date.now();
  const trimmedMint = mintAddress.trim();
  const sourceErrors: SourceErrorEntry[] = [];

  // Wave 1: Execute all independent token-level fetches in parallel
  const [
    tokenInfoRes,
    tokenPoolsRes,
    wsolPoolsRes,
    topHoldersRes,
    recentTradesRes,
    onchainRes,
    jupiterRes,
  ] = await Promise.allSettled([
    fetchSolanaTokenInfo(trimmedMint),
    fetchSolanaTokenWithPools(trimmedMint),
    fetchSolanaTokenWithPools(WSOL_MINT),
    fetchSolanaTopHolders(trimmedMint),
    fetchSolanaRecentTrades(trimmedMint),
    fetchSolanaMintOnchain(trimmedMint),
    simulateJupiterRoundTrip(trimmedMint, { solAmount: options.solAmount }),
  ]);

  const tokenInfo =
    tokenInfoRes.status === "fulfilled" ? tokenInfoRes.value : null;
  if (tokenInfoRes.status === "rejected") {
    sourceErrors.push(
      extractError("COINGECKO_TOKEN_INFO", tokenInfoRes.reason)
    );
  }

  const tokenPools =
    tokenPoolsRes.status === "fulfilled" ? tokenPoolsRes.value : null;
  if (tokenPoolsRes.status === "rejected") {
    sourceErrors.push(
      extractError("COINGECKO_TOKEN_POOLS", tokenPoolsRes.reason)
    );
  }

  const wsolPools =
    wsolPoolsRes.status === "fulfilled" ? wsolPoolsRes.value : null;
  if (wsolPoolsRes.status === "rejected") {
    sourceErrors.push(
      extractError("COINGECKO_WSOL_POOLS", wsolPoolsRes.reason)
    );
  }

  const topHolders =
    topHoldersRes.status === "fulfilled" ? topHoldersRes.value : null;
  if (topHoldersRes.status === "rejected") {
    sourceErrors.push(
      extractError("COINGECKO_TOP_HOLDERS", topHoldersRes.reason)
    );
  }

  const recentTrades =
    recentTradesRes.status === "fulfilled" ? recentTradesRes.value : null;
  if (recentTradesRes.status === "rejected") {
    sourceErrors.push(
      extractError("COINGECKO_TRADES", recentTradesRes.reason)
    );
  }

  const onchain = onchainRes.status === "fulfilled" ? onchainRes.value : null;
  if (onchainRes.status === "rejected") {
    sourceErrors.push(extractError("SOLANA_RPC", onchainRes.reason));
  } else if (onchain && !onchain.ok && onchain.error) {
    sourceErrors.push({
      source: "SOLANA_RPC",
      code: onchain.error.code,
      message: onchain.error.message,
    });
  }

  const rawJupiter =
    jupiterRes.status === "fulfilled" ? jupiterRes.value : null;
  if (jupiterRes.status === "rejected") {
    sourceErrors.push(extractError("JUPITER_QUOTE", jupiterRes.reason));
  } else if (rawJupiter && !rawJupiter.ok && rawJupiter.error) {
    sourceErrors.push({
      source: "JUPITER_QUOTE",
      code: rawJupiter.error.code,
      message: rawJupiter.error.message,
    });
  }

  // Wave 2: Enrich Jupiter spread + fetch primary pool OHLCV if pool address resolved
  const executionGuard = rawJupiter
    ? enrichJupiterRoundTripWithSpread(rawJupiter, {
        tokenDecimals: onchain?.evidence.decimals.value ?? null,
        cgTokenPriceUsd: tokenPools?.evidence.priceUsd.value ?? null,
        cgSolPriceUsd: wsolPools?.evidence.priceUsd.value ?? null,
      })
    : null;

  let ohlcv: SolanaPoolOhlcvResult | null = null;
  const primaryPoolAddr =
    tokenPools?.evidence.primaryPoolAddress.status === "OK"
      ? tokenPools.evidence.primaryPoolAddress.value
      : null;

  if (primaryPoolAddr) {
    try {
      ohlcv = await fetchSolanaPoolOhlcv(primaryPoolAddr, { timeoutMs: 1500 });
    } catch (err: unknown) {
      sourceErrors.push(extractError("COINGECKO_OHLCV", err));
    }
  }

  const packet = evaluateTokenRisk({
    tokenAddress: trimmedMint,
    tokenInfo,
    tokenPools,
    topHolders,
    ohlcv,
    recentTrades,
    onchain,
    executionGuard,
    sourceErrors,
  });

  return {
    ...packet,
    latencyMs: Date.now() - startedAt,
  };
}
