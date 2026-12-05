# TailProof — Autonomous Solana Long-Tail Risk & Execution-Guard AI Agent

> **Track:** `AI Agents` · **Long Tail: A Solana Hackathon — CoinGecko API × Superteam**

[![Live App](https://img.shields.io/badge/Live%20App-tailproof--nu.vercel.app-10b981?style=flat-square)](https://tailproof-nu.vercel.app)
[![Demo Video](https://img.shields.io/badge/Demo%20Video-YouTube%20%C2%B7%201m%2045s-ef4444?style=flat-square)](https://youtu.be/lLCLSq1u5Cc)
[![Unit Tests](https://img.shields.io/badge/Unit%20Tests-22%2F22%20Passing-22c55e?style=flat-square)](#local-setup-fresh-clone--testing)
[![Autonomous Scout](https://img.shields.io/badge/Autonomous%20Scout-24%2F7%20QStash%2030m-3b82f6?style=flat-square)](#why-tailproof--architecture-overview)
[![Powered by CoinGecko API](https://img.shields.io/badge/Powered%20by-CoinGecko%20API-8dc63f?style=flat-square)](https://www.coingecko.com/en/api)

- **Live Production App:** https://tailproof-nu.vercel.app
- **Demo Video:** [Watch 1m 45s Demo Video on YouTube](https://youtu.be/lLCLSq1u5Cc)
- **Attribution:** Data powered by [CoinGecko API](https://www.coingecko.com/en/api).
- **Disclaimer:** *Risk scores, flags, and PASS/WARN/BLOCK verdicts are computed by TailProof — not CoinGecko fields. TailProof is an analytical risk tool and does not constitute financial advice.*

---

## Visual Preview

![TailProof 24/7 Autonomous Self-Auditing Ledger](docs/screenshots/dashboard-v2.png)
*Live 24/7 Autonomous Self-Auditing Ledger (`/`): 100-call Upstash Redis rolling track record (`QStash 30m`)*

![TailProof Deterministic BLOCK Verdict & Interactive Evidence Provenance Inspector](docs/screenshots/provenance-drawer.png)
*Deterministic `BLOCK` Verdict & Interactive Evidence Provenance Inspector (`rawPath`, endpoint, UTC timestamp)*

---

## Why TailProof? & Architecture Overview

Solana's long tail launches thousands of new pools daily. Most risk checkers either rely on ungrounded LLM summaries that hallucinate metrics, silently default missing API fields to `0`, or check only basic SPL authorities — completely missing **sell-blocked honeypots** and **Token-2022 `PermanentDelegate` / mutable `TransferFeeConfig` traps**.

**TailProof** is an autonomous, fail-closed Solana due-diligence and execution-guard agent built on three strict engineering invariants:
1. **Zero-Synthetic-Defaults / Fail-Closed:** Every metric is wrapped in a typed `EvidenceField<T>` (`OK | UNAVAILABLE | ERROR`). Missing fields are never coerced to `$0` or `0%`; missing core pillars cap verdicts at `WARN` (`PARTIAL_VERIFICATION`), and total pillar loss yields `INSUFFICIENT_DATA` with `riskScore: null` (`— / 100`).
2. **Deterministic Verdict + Grounded AI Memo:** All `PASS / WARN / BLOCK / INSUFFICIENT_DATA` decisions and `0–100` scores are computed deterministically before Gemini (`gemini-3.5-flash-lite`) synthesizes the human-readable memo. A post-generation **Citation Guard** (`src/lib/agent/citation-guard.ts`) verifies every inline `[[evidence_id]]` tag against `packet.evidenceMap`.
3. **24/7 Self-Auditing Accountability ("Calls vs Reality"):** An autonomous Upstash QStash cron runs every 30 minutes, scouts live long-tail Solana pools, locks `T+0` verdicts into Upstash Redis, and automatically re-audits each call at **`T+1h`** and **`T+4h`** to measure real-world LP drains (`>= 30%`) and price drops (`>= 40%`).

```text
  Upstash QStash Cron (*/30 * * * *)
                 │  Authorization: Bearer <CRON_SECRET>
                 ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 Next.js 16 App Router (Server-Only)                 │
  │   /api/cron/scout  ·  /api/agent/analyze (NDJSON)  ·  /api/ledger   │
  └──────────────────────────────┬──────────────────────────────────────┘
                                 │ Parallel Fan-Out
        ┌────────────────────────┼────────────────────────┐
        ▼                        ▼                        ▼
┌───────────────────┐  ┌───────────────────────┐  ┌─────────────────────┐
│ CoinGecko Pro /   │  │ Helius / Solana RPC   │  │ Jupiter Quote API   │
│ Analyst API v3    │  │ getAccountInfo        │  │ SOL -> Token -> SOL │
│ (8 endpoints)     │  │ (jsonParsed, 1 call)  │  │ (0.5 / 1 / 5 SOL)   │
└─────────┬─────────┘  └───────────┬───────────┘  └──────────┬──────────┘
          └────────────────────────┼─────────────────────────┘
                                   ▼
                 ┌───────────────────────────────────┐
                 │ Deterministic Risk Engine v2      │
                 │ (src/lib/engine/risk-engine.ts)   │
                 │ · On-Chain Derived FDV Fallback   │
                 │ · 4-Pillar Fail-Closed PASS Gate  │
                 │ · Locked Verdict & EvidenceMap    │
                 └─────────────────┬─────────────────┘
                                   │
                ┌──────────────────┴──────────────────┐
                ▼                                     ▼
┌────────────────────────────────────┐  ┌────────────────────────────────┐
│ Gemini 3.5 Flash-Lite +            │  │ Upstash Redis Self-Auditing    │
│ Deterministic Citation Guard       │  │ Ledger (Calls vs Reality)      │
│ (src/lib/agent/tailproof-agent.ts) │  │ · T+0 Locked Calls             │
│ · Strict [[evidence_id]] grounding │  │ · T+1h & T+4h Reality Re-Audit │
│ · Zero-hallucination verification  │  │ · 6h Address & Symbol Dedup    │
└────────────────────────────────────┘  └────────────────────────────────┘
```

---

## How CoinGecko API is Used

All CoinGecko requests run **strictly server-side** (`import "server-only"`) in [`src/lib/clients/coingecko.ts`](src/lib/clients/coingecko.ts) against base URL **`https://pro-api.coingecko.com/api/v3`** authenticated with the **`x-cg-pro-api-key`** header (`COINGECKO_API_KEY`, never exposed to the browser) with a `4000ms` per-request timeout.

| CoinGecko API Endpoint | Role in TailProof |
| --- | --- |
| `GET /onchain/pools/megafilter` | Primary 24/7 autonomous scout discovering active Solana long-tail pools (`networks=solana`, `sort=h24_tx_count_desc`, liquidity/volume filters). |
| `GET /onchain/networks/solana/new_pools` | Automatic discovery fallback if megafilter returns fewer than 3 qualifying long-tail candidates. |
| `GET /onchain/networks/solana/tokens/{address}?include=top_pools` | Core market pillar: spot `price_usd`, `fdv_usd`, `market_cap_usd`, `total_reserve_in_usd`, primary pool address, and primary pool liquidity. |
| `GET /onchain/networks/solana/tokens/{address}/info` | Token identity (`name`, `symbol`, `image_url`), GeckoTerminal quality score (`gt_score`), CoinGecko-reported authorities, and holder distribution summary. |
| `GET /onchain/networks/solana/tokens/{address}/top_holders` | Analyst-tier top-holder concentration (`cg.top_holders.top10_pct`) and top wallet breakdown for whale-concentration risk rules. |
| `GET /onchain/networks/solana/tokens/{address}/trades` | Recent DEX trade tape (buy/sell ratio, trade volume, and large-swap activity) displayed in the Inspector. |
| `GET /onchain/networks/solana/pools/{pool_address}/ohlcv/{timeframe}` | Pool OHLCV candles (`minute` / `hour`) powering the interactive Inspector price chart. |
| `GET /onchain/simple/networks/solana/token_price/{addresses}` | Batch spot USD pricing (up to 20 mints per call) for `T+1h` / `T+4h` self-audits plus 60-second cached WSOL spot price for CoinGecko-vs-Jupiter execution spread checks. |

---

## How Solana is Used

TailProof pairs CoinGecko market intelligence with two real-time Solana execution and on-chain verification pillars:

1. **Single-Call On-Chain Mint & Token-2022 Forensics ([`src/lib/clients/solana-rpc.ts`](src/lib/clients/solana-rpc.ts)):**
   - Executes a single `getAccountInfo` JSON-RPC call with `encoding: "jsonParsed"` (with a `1800ms` per-attempt timeout and 1× `250ms` retry).
   - Verifies program ownership (`SPL_TOKEN` vs `TOKEN_2022`), live `mintAuthority`, `freezeAuthority`, `supply`, and `decimals`.
   - Parses high-risk **Token-2022 Extensions** directly from `result.value.data.parsed.info.extensions`:
     - **`PermanentDelegate`** (allows an authority to burn/transfer user balances — flagged `CRITICAL`, with issuer-controlled context noted for regulated stablecoins like `PYUSD`).
     - **`TransferFeeConfig`** (flags active transfer fees and mutable `transferFeeConfigAuthority`).
     - **`TransferHook`** (flags custom transfer hook program execution on every transfer).
   - Supplies live `rpc.mint.supply_raw` and `rpc.mint.decimals` to compute **On-Chain Derived FDV** (`tp.computed.derived_fdv_usd`) whenever CoinGecko's `fdv_usd` is missing.
2. **Live Jupiter Two-Leg Round-Trip Execution Guard ([`src/lib/clients/jupiter.ts`](src/lib/clients/jupiter.ts)):**
   - CoinGecko's `no_honeypot` filter is unavailable on Solana, so TailProof executes a live two-leg quote simulation against `https://lite-api.jup.ag/swap/v1/quote`:
     - **Leg 1 (Buy):** `SOL -> Token` (configurable `0.5 / 1 / 5 SOL` in Inspector; `1 SOL` in autonomous scout).
     - **Leg 2 (Sell):** `Token -> SOL` using Leg 1's exact `outAmount`.
   - Detects **sell-blocked honeypots** (`Leg 1 OK` + `Leg 2 NO_ROUTE` -> instant `CRITICAL` `SELL_ROUTE_BLOCKED` -> `BLOCK`), measures real round-trip execution loss (`> 15%` -> `BLOCK`, `> 5%` -> `WARN`), and compares implied Jupiter execution price against CoinGecko spot (`cgBuySpreadPct`).

---

## Real Production Evidence & Engineering Rigor (`v1 -> v2` Calibration Case Study)

### Wild Honeypot Caught Live
During live production scouting, TailProof intercepted **`Claude | Official` (`$Claude AI`, `Gc3bP6...STGvGw`)**:
- **Surface signals looked clean:** `MintAuthority: REVOKED`, `FreezeAuthority: REVOKED`.
- **Execution Guard caught the trap in `68ms`:** Jupiter Leg 1 buy succeeded, while **Leg 2 sell returned `NO_ROUTE` (`SELL_ROUTE_BLOCKED`)**.
- **Result:** Deterministic **`BLOCK 100/100`** with **`10/10` Citations Verified · `0` Hallucinations**.

### Self-Auditing Calibration (`v1 -> v2`)
Because TailProof audits its own calls at `T+1h` and `T+4h`, our first 25 live production calls exposed real-world edge cases that static unit tests never see:
- **Initial hits:** `3/3` early `WARN/BLOCK` calls (`VIDA`, `ABR`, `Obvious`) materialized as `-100%` LP rugs within 4 hours.
- **Gap 1 — Missing `fdv_usd` bypassing `Liq/FDV`:** `4/4` v1 `PASS` calls that later rugged had `cg.token.fdv_usd: null` (`Liq/FDV: UNAVAILABLE`).
  - **v2 Fix:** Added **On-Chain Derived FDV Fallback** (`tp.computed.derived_fdv_usd = (rpc.mint.supply_raw / 10^decimals) * cg.token.price_usd`) AND hardened `PARTIAL_VERIFICATION` into a strict **4-pillar gate** (Solana RPC, Jupiter Execution Guard, `Liquidity/FDV`, and `Top-10 Holders`) so missing any core pillar caps the verdict at `WARN` (never `PASS`).
- **Gap 2 — Spoofed `$1M+` LP exception:** `GOTF` launched with `$1.42M` spoofed LP and drained `-99.92%` in 1 hour, bypassing v1's `$1M` blue-chip `Liq/FDV` downgrade.
  - **v2 Fix:** Tightened `LOW_DEX_FLOAT_VS_FDV` so it applies **only** when BOTH `effectiveLiquidityUsd >= $1,000,000` **AND** `cg.token_info.gt_score >= 65` (citing `cg.token_info.gt_score`). Otherwise `Liq/FDV < 0.5%` remains a hard `CRITICAL_LIQ_TO_FDV` (`BLOCK`).
- **Queue Hygiene & Clone Dedup:** Tuned autonomous sweeps to `maxNewCalls = 2` and `maxAuditsPerRun = 10` (preventing `T+1h`/`T+4h` audit backlog), added 6-hour normalized symbol deduplication to block clone-launch spam, and performed a clean Upstash Redis reset for pure v2 telemetry.

### Live v2 100-Call Telemetry Snapshot (Dec 5, 2026)
- **Total Autonomous Calls:** `100` (`PASS 17`, `WARN 48`, `BLOCK 35`)
- **Verified PASS Survival (≤4h):** **`14/16 (88%)`**
- **Flagged Risk Materialized (≤4h):** **`36/80 (45%)`** (`~3.6×` risk separation vs `PASS` failure rate)
- *Live rolling figures update automatically every 30 minutes at [https://tailproof-nu.vercel.app](https://tailproof-nu.vercel.app).*

---

## 60-Second Judge Verification Guide

Zero wallet connection required. Open **https://tailproof-nu.vercel.app** and run these 4 checks:

1. **Live 24/7 Self-Auditing Ledger (`/`):**
   - Confirm live **`Upstash Redis`** storage badge, **`QStash Cron: Every 30m`**, and click **`Audit Trail`** to inspect recent autonomous run logs.
   - Review the **Calls vs Reality** KPI cards: **`Flagged Risk Materialized (≤4h)`** (with `BLOCK` / `WARN` split) vs **`Verified PASS Survival (≤4h)`**.
2. **`JUP` Quick-Sample (Provenance & Export):**
   - Click **`JUP (SPL Blue-Chip)`** to stream the live agent trace (`CoinGecko`, `Solana RPC`, `Jupiter Round-Trip`, `Risk Engine`, `Gemini Memo`).
   - Click any green inline citation pill (e.g. `[[cg.token.price_usd]]`) to open the **Evidence Provenance Drawer** showing exact `rawPath`, API endpoint, and UTC timestamp.
   - Test **`Copy Audit Link`** and **`Export JSON`** in the Verdict Banner.
3. **`PYUSD` Quick-Sample (Token-2022 Extensions):**
   - Click **`PYUSD (Token-2022)`** and verify single-call `getAccountInfo(jsonParsed)` detects **`PermanentDelegate`** and **`TransferFeeConfig` (mutable authority)** — while **`TransferHook`** is clean/inactive — along with the **`Issuer-Controlled Token-2022`** context badge.
4. **`1111...1111` Quick-Sample (Fail-Closed Guarantee):**
   - Click **`Invalid / Non-Mint (Fail-Closed Test)`** and verify TailProof strictly fails closed with **`INSUFFICIENT_DATA`** and a nullable **`— / 100`** risk score (never `0/100` or synthetic `$0` metrics).

---

## Local Setup, Fresh Clone & Testing

### 1. Clone & Install

```bash
git clone https://github.com/twinstead-labs/tailproof.git
cd tailproof
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

| Variable | Required? | Description |
| --- | --- | --- |
| `COINGECKO_API_KEY` | **Required** | **CoinGecko Analyst / Pro API Key** (sent server-side via `x-cg-pro-api-key` to `https://pro-api.coingecko.com/api/v3`). |
| `GEMINI_API_KEY` | Optional locally | Google Gemini API key for AI-synthesized grounded memos. If omitted, TailProof automatically uses its deterministic grounded template memo fallback. |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.5-flash-lite`. |
| `SOLANA_RPC_URL` | Optional | Defaults to `https://api.mainnet-beta.solana.com` (recommended: private Helius RPC in production). |
| `JUPITER_QUOTE_API_URL` | Optional | Defaults to `https://lite-api.jup.ag/swap/v1/quote`. |
| `UPSTASH_REDIS_REST_URL` | Optional locally | Upstash Redis REST URL for serverless persistence. Locally falls back cleanly to `.tailproof-data/ledger.json` (or memory). |
| `UPSTASH_REDIS_REST_TOKEN` | Optional locally | Upstash Redis REST token paired with `UPSTASH_REDIS_REST_URL`. |
| `CRON_SECRET` | Optional locally | Bearer token (`Authorization: Bearer <CRON_SECRET>`) protecting `/api/cron/scout` in production. |

### 3. Run Locally & Verify

```bash
# Start development server
npm run dev

# Run deterministic unit test suite (22/22 passing: Risk Engine, Citation Guard, Scout Metrics)
npm run test

# Type-check, lint, and production build
npm run typecheck
npm run lint
npm run build
```

> **Windows PowerShell note:** If execution policy blocks `npm.ps1`, run commands with `npm.cmd` (e.g., `npm.cmd run test`, `npm.cmd run build`).

---

## Known Limitations, Roadmap, Attribution & Disclaimer

- **Known Limitation — Multi-AMM Solana LP Burn / Custody Detection:** Solana liquidity spans Raydium AMM/CLMM, Meteora DLMM, Orca Whirlpools, and PumpSwap, each with distinct LP token or position-NFT lock mechanics. Rather than guessing burn status with fragile heuristics, TailProof directly tracks real-world LP drain (`>= 30%`) across `T+1h` and `T+4h` self-audits and flags thin `Liquidity/FDV` ratios upfront.
- **Roadmap:**
  - Multi-DEX LP lock/burn verification across Raydium, Meteora, and Orca position accounts.
  - Webhook / Telegram alert subscriptions for `BLOCK` honeypot detections and `T+1h` LP-drain events.
  - Historical `T+24h` checkpoint tier and public CSV/JSON ledger export for researcher benchmarking.
- **Attribution:** Market, pool, holder, trade, and OHLCV data powered by **[CoinGecko API](https://www.coingecko.com/en/api)**.
- **Disclaimer:** Risk scores, flags, and `PASS / WARN / BLOCK / INSUFFICIENT_DATA` verdicts are computed independently by TailProof — not CoinGecko fields. Nothing in this repository or live deployment constitutes financial, investment, or trading advice.
