"use client";

import { BarChart3, ExternalLink } from "lucide-react";
import { useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import type { SolanaPoolOhlcvResult } from "@/lib/clients/coingecko";
import { formatPct, formatUsd, shortenAddress } from "@/lib/format";

interface OhlcvChartProps {
  ohlcv: SolanaPoolOhlcvResult | null;
  primaryPoolAddress: string | null;
}

function formatAxisPrice(val: number): string {
  if (!Number.isFinite(val)) return "—";
  if (val >= 100) return `$${val.toFixed(2)}`;
  if (val >= 1) return `$${val.toFixed(3)}`;
  if (val >= 0.01) return `$${val.toFixed(4)}`;
  if (val >= 0.0001) return `$${Number(val.toPrecision(3))}`;
  return `$${val.toExponential(2)}`;
}

function formatCandleTime(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatCandleUtcFull(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  if (Number.isNaN(d.getTime())) return "—";
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${month}-${day} ${hh}:${mm} UTC`;
}

export function OhlcvChart({ ohlcv, primaryPoolAddress }: OhlcvChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const candles = ohlcv?.candles ?? [];
  const periodChange =
    ohlcv?.evidence.periodPriceChangePct.status === "OK"
      ? ohlcv.evidence.periodPriceChangePct.value
      : null;

  const poolAddr = ohlcv?.poolAddress ?? primaryPoolAddress;

  // Chart dimensions
  const width = 680;
  const height = 240;
  const padLeft = 10;
  const padRight = 68;
  const padTop = 14;
  const priceHeight = 152;
  const volTop = padTop + priceHeight + 10;
  const volHeight = 40;
  const plotWidth = width - padLeft - padRight;

  if (!ohlcv || candles.length === 0) {
    return (
      <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/35">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-900/60 px-4 py-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-zinc-500" />
            <h2 className="text-sm font-semibold text-white">
              24h Hourly OHLCV &amp; Volume
            </h2>
          </div>
          <a
            href="https://www.coingecko.com/en/api"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-emerald-400"
          >
            <span>Data powered by CoinGecko API</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
        <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
          <span className="rounded border border-slate-600/50 bg-slate-800/70 px-2.5 py-1 font-mono text-xs font-medium text-slate-300">
            OHLCV DATA UNAVAILABLE (Fail-Closed)
          </span>
          <p className="text-xs text-zinc-500">
            Pool candlestick data could not be retrieved or no trades occurred
            in this window.
          </p>
        </div>
      </section>
    );
  }

  let minLow = Infinity;
  let maxHigh = -Infinity;
  let maxVol = 0;

  for (const c of candles) {
    if (c.low < minLow) minLow = c.low;
    if (c.high > maxHigh) maxHigh = c.high;
    if (c.volume > maxVol) maxVol = c.volume;
  }

  if (!Number.isFinite(minLow) || !Number.isFinite(maxHigh)) {
    minLow = 0;
    maxHigh = 1;
  }
  const priceSpan = maxHigh - minLow;
  const pricePad = priceSpan > 0 ? priceSpan * 0.08 : Math.max(maxHigh * 0.05, 1e-9);
  const yMin = Math.max(0, minLow - pricePad);
  const yMax = maxHigh + pricePad;
  const yRange = yMax - yMin || 1;

  const priceToY = (p: number) =>
    padTop + priceHeight - ((p - yMin) / yRange) * priceHeight;

  const step = plotWidth / candles.length;
  const candleWidth = Math.max(3, Math.min(14, step * 0.62));

  const gridPrices = [
    yMax,
    yMin + yRange * 0.66,
    yMin + yRange * 0.33,
    yMin,
  ];

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < candles.length
      ? hoverIdx
      : null;
  const activeCandle = activeIdx !== null ? candles[activeIdx] : null;

  const labelIndices = Array.from(
    new Set([
      0,
      Math.floor((candles.length - 1) / 2),
      candles.length - 1,
    ])
  );

  return (
    <section className="overflow-hidden rounded-xl border border-zinc-800/90 bg-zinc-900/35">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-900/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <BarChart3 className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">
            24h Hourly OHLCV &amp; Volume
          </h2>
          {poolAddr ? (
            <div className="flex items-center gap-1.5">
              <span
                title={poolAddr}
                className="font-mono text-[11px] text-zinc-400"
              >
                Pool {shortenAddress(poolAddr)}
              </span>
              <CopyButton value={poolAddr} label="pool address" />
            </div>
          ) : null}
          {periodChange !== null ? (
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
                periodChange >= 0
                  ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                  : "border-rose-500/35 bg-rose-500/15 text-rose-300"
              }`}
            >
              {formatPct(periodChange, { signed: true })}
            </span>
          ) : null}
          <span className="font-mono text-[11px] tabular-nums text-zinc-500">
            {candles.length} candles
          </span>
        </div>

        <a
          href="https://www.coingecko.com/en/api"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-zinc-500 transition-colors hover:text-emerald-400"
        >
          <span>Data powered by CoinGecko API</span>
          <ExternalLink className="h-3 w-3" />
        </a>
      </div>

      {/* Hover Readout Strip */}
      <div className="flex min-h-[32px] flex-wrap items-center gap-x-4 gap-y-1 border-b border-zinc-800/60 bg-zinc-950/60 px-4 py-1.5 font-mono text-[11px] tabular-nums">
        {activeCandle ? (
          <>
            <span className="text-zinc-400">
              {formatCandleUtcFull(activeCandle.timestamp)}
            </span>
            <span className="text-zinc-300">
              O <span className="text-white">{formatUsd(activeCandle.open)}</span>
            </span>
            <span className="text-zinc-300">
              H <span className="text-emerald-300">{formatUsd(activeCandle.high)}</span>
            </span>
            <span className="text-zinc-300">
              L <span className="text-rose-300">{formatUsd(activeCandle.low)}</span>
            </span>
            <span className="text-zinc-300">
              C <span className="text-white">{formatUsd(activeCandle.close)}</span>
            </span>
            <span className="text-zinc-300">
              Vol <span className="text-zinc-100">{formatUsd(activeCandle.volume)}</span>
            </span>
          </>
        ) : (
          <span className="text-zinc-500">
            Hover any candle to inspect OHLCV values
          </span>
        )}
      </div>

      {/* SVG Canvas */}
      <div className="p-3">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal gridlines & right-side price axis */}
          {gridPrices.map((gp, idx) => {
            const y = priceToY(gp);
            return (
              <g key={`grid-${idx}`}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#27272a"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={width - padRight + 6}
                  y={y + 3}
                  fill="#71717a"
                  fontSize="10"
                  fontFamily="var(--font-geist-mono), monospace"
                >
                  {formatAxisPrice(gp)}
                </text>
              </g>
            );
          })}

          {/* Separator between price and volume */}
          <line
            x1={padLeft}
            y1={volTop - 4}
            x2={width - padRight}
            y2={volTop - 4}
            stroke="#18181b"
            strokeWidth={1}
          />

          {/* Candles + Volume bars */}
          {candles.map((c, idx) => {
            const xCenter = padLeft + idx * step + step / 2;
            const isUp = c.close >= c.open;
            const color = isUp ? "#10b981" : "#f43f5e";
            const yHigh = priceToY(c.high);
            const yLow = priceToY(c.low);
            const yOpen = priceToY(c.open);
            const yClose = priceToY(c.close);
            const bodyTop = Math.min(yOpen, yClose);
            const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));

            const vHeight =
              maxVol > 0 ? Math.max(1, (c.volume / maxVol) * volHeight) : 0;
            const vY = volTop + volHeight - vHeight;

            return (
              <g key={`c-${c.timestamp}-${idx}`}>
                {/* Wick */}
                <line
                  x1={xCenter}
                  y1={yHigh}
                  x2={xCenter}
                  y2={yLow}
                  stroke={color}
                  strokeWidth={1.2}
                />
                {/* Body */}
                <rect
                  x={xCenter - candleWidth / 2}
                  y={bodyTop}
                  width={candleWidth}
                  height={bodyHeight}
                  fill={color}
                  rx={1}
                />
                {/* Volume bar */}
                <rect
                  x={xCenter - candleWidth / 2}
                  y={vY}
                  width={candleWidth}
                  height={vHeight}
                  fill={isUp ? "rgba(16, 185, 129, 0.35)" : "rgba(244, 63, 94, 0.35)"}
                  rx={1}
                />
              </g>
            );
          })}

          {/* Crosshair vertical line */}
          {activeIdx !== null ? (
            <line
              x1={padLeft + activeIdx * step + step / 2}
              y1={padTop}
              x2={padLeft + activeIdx * step + step / 2}
              y2={volTop + volHeight}
              stroke="#52525b"
              strokeDasharray="2 2"
              strokeWidth={1}
            />
          ) : null}

          {/* Bottom UTC time labels */}
          {labelIndices.map((idx) => {
            const c = candles[idx];
            if (!c) return null;
            const x = padLeft + idx * step + step / 2;
            return (
              <text
                key={`t-${idx}`}
                x={x}
                y={height - 4}
                textAnchor={
                  idx === 0
                    ? "start"
                    : idx === candles.length - 1
                      ? "end"
                      : "middle"
                }
                fill="#71717a"
                fontSize="10"
                fontFamily="var(--font-geist-mono), monospace"
              >
                {formatCandleTime(c.timestamp)}
              </text>
            );
          })}

          {/* Invisible hover columns */}
          {candles.map((c, idx) => (
            <rect
              key={`hit-${c.timestamp}-${idx}`}
              x={padLeft + idx * step}
              y={padTop}
              width={step}
              height={volTop + volHeight - padTop}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          ))}
        </svg>
      </div>
    </section>
  );
}
