/**
 * Fail-closed display formatters for TailProof financial metrics & timestamps.
 * Never fabricates "$0" or "0%" for missing/null/undefined values.
 */

export function formatUsd(val: number | null | undefined): string {
  if (val === null || val === undefined || typeof val !== "number" || !Number.isFinite(val)) {
    return "UNAVAILABLE";
  }

  const sign = val < 0 ? "-" : "";
  const abs = Math.abs(val);

  if (abs === 0) {
    return "$0.00";
  }
  if (abs >= 1_000_000_000) {
    return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  }
  if (abs >= 1_000_000) {
    return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  }
  if (abs >= 1) {
    return `${sign}$${abs.toFixed(2)}`;
  }
  if (abs >= 0.01) {
    return `${sign}$${abs.toFixed(4)}`;
  }
  if (abs >= 0.0001) {
    return `${sign}$${Number(abs.toPrecision(3))}`;
  }
  if (abs >= 0.0000001) {
    return `${sign}$${abs.toFixed(8).replace(/0+$/, "")}`;
  }
  return `${sign}$${abs.toExponential(2)}`;
}

export function formatPct(
  val: number | null | undefined,
  opts: { signed?: boolean; decimals?: number } = {}
): string {
  if (val === null || val === undefined || typeof val !== "number" || !Number.isFinite(val)) {
    return "UNAVAILABLE";
  }
  const decimals = opts.decimals ?? 2;
  const prefix = opts.signed && val > 0 ? "+" : "";
  return `${prefix}${val.toFixed(decimals)}%`;
}

export function shortenAddress(
  addr: string | null | undefined,
  head = 4,
  tail = 4
): string {
  if (!addr || typeof addr !== "string") {
    return "—";
  }
  const trimmed = addr.trim();
  if (trimmed.length <= head + tail + 3) {
    return trimmed;
  }
  return `${trimmed.slice(0, head)}...${trimmed.slice(-tail)}`;
}

export function formatRelativeTime(
  iso: string | null | undefined,
  nowMs = Date.now()
): string {
  if (!iso) {
    return "—";
  }
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) {
    return "—";
  }
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) {
    return `${diffSec}s ago`;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const hours = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${mins}m ago` : `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h ago` : `${days}d ago`;
}

export function formatTimeUntilDue(
  createdAtIso: string,
  offsetMinutes: number,
  nowMs = Date.now()
): string {
  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs)) {
    return "Pending";
  }
  const dueMs = createdMs + offsetMinutes * 60_000;
  const remainingMin = Math.ceil((dueMs - nowMs) / 60_000);
  if (remainingMin <= 0) {
    return "Due now";
  }
  if (remainingMin < 60) {
    return `due in ${remainingMin}m`;
  }
  const hours = Math.floor(remainingMin / 60);
  const mins = remainingMin % 60;
  return mins > 0 ? `due in ${hours}h ${mins}m` : `due in ${hours}h`;
}

export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) {
    return "—";
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return "—";
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const min = String(d.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}
