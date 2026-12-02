import { NextResponse } from "next/server";
import {
  TAILPROOF_ATTRIBUTION,
  TAILPROOF_DISCLAIMER,
} from "@/lib/engine/risk-engine";
import { computeLedgerStats } from "@/lib/engine/scout-metrics";
import { getLedgerState } from "@/lib/storage/ledger-store";

export async function GET() {
  const state = await getLedgerState();
  const stats = computeLedgerStats(state.entries);

  return NextResponse.json(
    {
      stats,
      entries: state.entries,
      recentRuns: state.runs,
      storageMode: state.storageMode,
      attribution: TAILPROOF_ATTRIBUTION,
      disclaimer: TAILPROOF_DISCLAIMER,
    },
    {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    }
  );
}
