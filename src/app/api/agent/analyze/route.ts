import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  type AgentStreamEvent,
  runTailProofAgentJson,
  runTailProofAgentStream,
} from "@/lib/agent/tailproof-agent";
import { DEFAULT_SOL_AMOUNT } from "@/lib/clients/jupiter";
import { SOLANA_BASE58_ADDRESS_PATTERN } from "@/lib/clients/solana-rpc";
import {
  TAILPROOF_ATTRIBUTION,
  TAILPROOF_DISCLAIMER,
} from "@/lib/engine/risk-engine";
import { checkAnalyzeRateLimit } from "@/lib/storage/rate-limit";
import { parseFiniteNumber } from "@/lib/types/evidence";

export const maxDuration = 60;

const DEFAULT_SOLANA_TOKEN = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";
const MIN_SOL_AMOUNT = 0.1;
const MAX_SOL_AMOUNT = 10;

async function enforceRateLimit(
  request: NextRequest
): Promise<NextResponse | null> {
  const rl = await checkAnalyzeRateLimit(request);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: {
          code: "RATE_LIMITED",
          message: `Rate limit exceeded (max ${rl.limit} audit requests per 10 minutes). Please retry in ${rl.retryAfterSeconds}s.`,
        },
        attribution: TAILPROOF_ATTRIBUTION,
        disclaimer: TAILPROOF_DISCLAIMER,
      },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(rl.retryAfterSeconds),
        },
      }
    );
  }
  return null;
}

const AnalyzeBodySchema = z.object({
  address: z
    .string()
    .trim()
    .regex(
      SOLANA_BASE58_ADDRESS_PATTERN,
      "Invalid Solana mint address format. Expected Base58 string (32-44 chars)."
    ),
  solAmount: z.number().finite().positive().optional(),
});

function clampSolAmount(amount: number | undefined): number {
  if (amount === undefined) {
    return DEFAULT_SOL_AMOUNT;
  }
  return Math.min(MAX_SOL_AMOUNT, Math.max(MIN_SOL_AMOUNT, amount));
}

export async function POST(request: NextRequest) {
  const limited = await enforceRateLimit(request);
  if (limited) {
    return limited;
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
        attribution: TAILPROOF_ATTRIBUTION,
        disclaimer: TAILPROOF_DISCLAIMER,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = AnalyzeBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_INPUT",
          message:
            parsed.error.issues[0]?.message ??
            "Invalid request payload. Expected { address, solAmount? }.",
        },
        attribution: TAILPROOF_ATTRIBUTION,
        disclaimer: TAILPROOF_DISCLAIMER,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const address = parsed.data.address;
  const solAmount = clampSolAmount(parsed.data.solAmount);
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const writeEvent = (event: AgentStreamEvent) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      try {
        await runTailProofAgentStream(address, {
          solAmount,
          onEvent: writeEvent,
        });
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : "Agent execution failed.";
        controller.enqueue(
          encoder.encode(
            `${JSON.stringify({ type: "error", message })}\n`
          )
        );
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function GET(request: NextRequest) {
  const limited = await enforceRateLimit(request);
  if (limited) {
    return limited;
  }

  const rawAddress = request.nextUrl.searchParams.get("address");
  const address = rawAddress ? rawAddress.trim() : DEFAULT_SOLANA_TOKEN;

  if (!SOLANA_BASE58_ADDRESS_PATTERN.test(address)) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_ADDRESS",
          message:
            "Invalid Solana mint address format. Expected Base58 address (32-44 chars).",
        },
        attribution: TAILPROOF_ATTRIBUTION,
        disclaimer: TAILPROOF_DISCLAIMER,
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
          error: {
            code: "INVALID_SOL_AMOUNT",
            message: "solAmount must be a positive finite number.",
          },
          attribution: TAILPROOF_ATTRIBUTION,
          disclaimer: TAILPROOF_DISCLAIMER,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    solAmount = clampSolAmount(parsedAmount);
  }

  const result = await runTailProofAgentJson(address, { solAmount });

  return NextResponse.json(result, {
    status: result.verdict === "INSUFFICIENT_DATA" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
