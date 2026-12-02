import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  TAILPROOF_ATTRIBUTION,
  TAILPROOF_DISCLAIMER,
} from "@/lib/engine/risk-engine";
import { runAutonomousScoutCycle } from "@/lib/engine/scout-engine";

export const maxDuration = 60;

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

function authorizeCronRequest(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET?.trim();

  if (secret) {
    const authHeader = request.headers.get("authorization")?.trim() ?? "";
    const expected = `Bearer ${secret}`;
    if (!safeEqualStrings(authHeader, expected)) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "UNAUTHORIZED",
            message: "Missing or invalid Authorization Bearer token.",
          },
          attribution: TAILPROOF_ATTRIBUTION,
          disclaimer: TAILPROOF_DISCLAIMER,
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }
    return null;
  }

  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "CRON_SECRET_NOT_CONFIGURED",
          message:
            "CRON_SECRET is required in production to execute autonomous scout runs.",
        },
        attribution: TAILPROOF_ATTRIBUTION,
        disclaimer: TAILPROOF_DISCLAIMER,
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  return null;
}

async function handleScoutTrigger(request: NextRequest) {
  const authError = authorizeCronRequest(request);
  if (authError) {
    return authError;
  }

  const result = await runAutonomousScoutCycle();

  return NextResponse.json(
    {
      ...result,
      attribution: TAILPROOF_ATTRIBUTION,
      disclaimer: TAILPROOF_DISCLAIMER,
    },
    {
      status: result.ok ? 200 : 500,
      headers: { "Cache-Control": "no-store" },
    }
  );
}

export async function GET(request: NextRequest) {
  return handleScoutTrigger(request);
}

export async function POST(request: NextRequest) {
  return handleScoutTrigger(request);
}
