import type { AuditRealityStatus, Verdict } from "@/lib/types/evidence";

const VERDICT_STYLES: Record<Verdict, string> = {
  PASS: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  WARN: "border-amber-500/35 bg-amber-500/15 text-amber-300",
  BLOCK: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  INSUFFICIENT_DATA: "border-slate-600/50 bg-slate-800/70 text-slate-300",
};

const REALITY_STYLES: Record<AuditRealityStatus, string> = {
  MATERIALIZED_RISK: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  HOLDING_STABLE: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  PENDING: "border-zinc-700 bg-zinc-800/70 text-zinc-300",
  DATA_UNAVAILABLE: "border-slate-600/50 bg-slate-800/70 text-slate-300",
};

const REALITY_LABELS: Record<AuditRealityStatus, string> = {
  MATERIALIZED_RISK: "MATERIALIZED RISK",
  HOLDING_STABLE: "HOLDING STABLE",
  PENDING: "PENDING",
  DATA_UNAVAILABLE: "DATA UNAVAILABLE",
};

export function VerdictBadge({
  verdict,
  size = "sm",
}: {
  verdict: Verdict;
  size?: "xs" | "sm";
}) {
  const sizeClass =
    size === "xs"
      ? "px-1.5 py-0.5 text-[10px]"
      : "px-2 py-0.5 text-[11px]";

  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded border font-mono font-semibold tracking-wide ${sizeClass} ${VERDICT_STYLES[verdict]}`}
    >
      {verdict === "INSUFFICIENT_DATA" ? "INSUFFICIENT DATA" : verdict}
    </span>
  );
}

export function RealityBadge({
  status,
  size = "xs",
}: {
  status: AuditRealityStatus;
  size?: "xs" | "sm";
}) {
  const sizeClass =
    size === "xs"
      ? "px-1.5 py-0.5 text-[10px]"
      : "px-2 py-0.5 text-[11px]";

  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded border font-mono font-medium tracking-wide ${sizeClass} ${REALITY_STYLES[status]}`}
    >
      {REALITY_LABELS[status]}
    </span>
  );
}

export function ProgramBadge({ program }: { program: string | null }) {
  if (!program) {
    return (
      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
        UNAVAILABLE
      </span>
    );
  }

  const is2022 = program === "TOKEN_2022";
  const label =
    program === "TOKEN_2022"
      ? "TOKEN-2022"
      : program === "SPL_TOKEN"
        ? "SPL"
        : "UNKNOWN";

  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
        is2022
          ? "border-violet-500/40 bg-violet-500/15 text-violet-300"
          : "border-zinc-700/80 bg-zinc-800/80 text-zinc-300"
      }`}
    >
      {label}
    </span>
  );
}
