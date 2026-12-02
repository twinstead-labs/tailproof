import { NextRequest, NextResponse } from "next/server";
import { DEFAULT_SOL_AMOUNT } from "@/lib/clients/jupiter";
import { SOLANA_BASE58_ADDRESS_PATTERN } from "@/lib/clients/solana-rpc";
import { runDeterministicAudit } from "@/lib/engine/audit-runner";
import {
  TAILPROOF_ATTRIBUTION,
  TAILPROOF_DISCLAIMER,
} from "@/lib/engine/risk-engine";
import { parseFiniteNumber } from "@/lib/types/evidence";

const MIN_SOL_AMOUNT = 0.1;
const MAX_SOL_AMOUNT = 10;

export async function GET(request: NextRequest) {
  const rawAddress = request.nextUrl.searchParams.get("address");
  const address = rawAddress ? rawAddress.trim() : "";

  if (!address || !SOLANA_BASE58_ADDRESS_PATTERN.test(address)) {
    return NextResponse.json(
      {
        error: {
          code: "INVALID_ADDRESS",
          message:
            "Missing or invalid ?address=<solana_mint> query parameter. Expected Base58 address (32-44 chars).",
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
    solAmount = Math.min(MAX_SOL_AMOUNT, Math.max(MIN_SOL_AMOUNT, parsedAmount));
  }

  const packet = await runDeterministicAudit(address, { solAmount });

  return NextResponse.json(packet, {
    status: packet.verdict === "INSUFFICIENT_DATA" ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
