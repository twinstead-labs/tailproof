import { NextRequest, NextResponse } from "next/server";
import {
  CoinGeckoError,
  fetchSolanaMegafilter,
  fetchSolanaTokenInfo,
  fetchSolanaTokenWithPools,
  type SolanaTokenInfoEvidence,
  type SolanaTokenPoolsEvidence,
} from "@/lib/clients/coingecko";

const DEFAULT_SOLANA_TOKEN = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const SOLANA_MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ATTRIBUTION = "Powered by CoinGecko API";

interface EndpointErrorSummary {
  source: string;
  code: string;
  message: string;
}

function classifyError(err: unknown): { code: string; message: string } {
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

  if (!SOLANA_MINT_PATTERN.test(address)) {
    return NextResponse.json(
      {
        status: "error" as const,
        latencyMs: Date.now() - startedAt,
        megafilter: {
          ok: false,
          count: 0,
          samplePools: [],
        },
        tokenCheck: {
          address,
          infoEvidence: null,
          marketEvidence: null,
          errors: [
            {
              source: "REQUEST_VALIDATION",
              code: "INVALID_ADDRESS",
              message:
                "Invalid Solana mint address format. Expected base58 address (32-44 chars).",
            },
          ],
        },
        attribution: ATTRIBUTION,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const [megafilterRes, tokenInfoRes, tokenPoolsRes] = await Promise.allSettled(
    [
      fetchSolanaMegafilter(),
      fetchSolanaTokenInfo(address),
      fetchSolanaTokenWithPools(address),
    ]
  );

  const latencyMs = Date.now() - startedAt;

  let megafilter: {
    ok: boolean;
    count: number;
    samplePools: Array<{
      address: string | null;
      name: string | null;
      liquidityUsd: number | null;
      fdvUsd: number | null;
      poolCreatedAt: string | null;
    }>;
    error?: { code: string; message: string };
  };

  if (megafilterRes.status === "fulfilled") {
    megafilter = {
      ok: true,
      count: megafilterRes.value.meta.count,
      samplePools: megafilterRes.value.pools.slice(0, 3).map((pool) => ({
        address: pool.address,
        name: pool.name,
        liquidityUsd: pool.liquidityUsd,
        fdvUsd: pool.fdvUsd,
        poolCreatedAt: pool.poolCreatedAt,
      })),
    };
  } else {
    const err = classifyError(megafilterRes.reason);
    megafilter = {
      ok: false,
      count: 0,
      samplePools: [],
      error: err,
    };
  }

  const tokenErrors: EndpointErrorSummary[] = [];
  let infoEvidence: SolanaTokenInfoEvidence | null = null;
  let marketEvidence: SolanaTokenPoolsEvidence | null = null;

  if (tokenInfoRes.status === "fulfilled") {
    infoEvidence = tokenInfoRes.value.evidence;
  } else {
    const err = classifyError(tokenInfoRes.reason);
    tokenErrors.push({
      source: "COINGECKO_TOKEN_INFO",
      code: err.code,
      message: err.message,
    });
  }

  if (tokenPoolsRes.status === "fulfilled") {
    marketEvidence = tokenPoolsRes.value.evidence;
  } else {
    const err = classifyError(tokenPoolsRes.reason);
    tokenErrors.push({
      source: "COINGECKO_TOKEN_POOLS",
      code: err.code,
      message: err.message,
    });
  }

  const successCount =
    (megafilterRes.status === "fulfilled" ? 1 : 0) +
    (tokenInfoRes.status === "fulfilled" ? 1 : 0) +
    (tokenPoolsRes.status === "fulfilled" ? 1 : 0);

  const status =
    successCount === 3 ? "ok" : successCount > 0 ? "degraded" : "error";

  return NextResponse.json(
    {
      status,
      latencyMs,
      megafilter,
      tokenCheck: {
        address,
        infoEvidence,
        marketEvidence,
        errors: tokenErrors,
      },
      attribution: ATTRIBUTION,
    },
    {
      status: status === "error" ? 503 : 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
