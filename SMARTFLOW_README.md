# SMARTFLOW — read-only monitor v0.1

Base commit: 477fe6929c8adfa9b70ff237c7c2299cd186bd0b. Branch: smartflow/read-only-monitor. Independent Python 3 standard-library implementation, no imports of legacy Node code, no keys, signing or transactions. The RPC allowlist contains five read methods only. Never run the legacy financial scripts or configure wallet secrets.

## Run

    python3 -m unittest discover -s smartflow_monitor -v
    python3 smartflow_monitor/monitor.py
    python3 smartflow_monitor/monitor.py --live-read

23 tests passed locally on mocked RPC. Live reads failed locally on all three chains; cloud run not verified at publication. The synthetic 500 USDT paper scenario is not a backtest or a forecast. The monitor samples completed historical ClaimedPrize transactions on Base, Optimism and Gnosis. It does not discover unclaimed opportunities. Receipt fees may be incomplete, wrapped-token parity is assumed rather than verified, and the proxy is not profit. Net profit, available opportunities and realized profit remain null. Windows can overlap; do not aggregate without deduplication. No durable ledger or dashboard yet.

## Review

Legacy claimer.js calls SendClaims and CollectRewards and logs a partial Alchemy key. functions/sendClaims.js sends real claims; constants/providers.js constructs signers from PRIVATE_KEY; rngAuction.js has DONTSEND=false; claimerResults.js can misprice non-ETH rewards; package.json has no functional test command. Targeted review only, not a complete audit. No legacy files changed.

## Cloud

Public standard Linux runner, read-only contents permission, anonymous fetch of the exact triggering commit and extraction of only monitor.py and test_monitor.py, no submodule checkout, no credentials or dependencies, eight-minute timeout. A push to this development branch is the first proposed CI event. Fork Actions may require owner enablement. Schedule/dispatch require the workflow on the default branch. Do not merge until owner review. No billing changes or paid infrastructure. No actual reward collection or wallet linkage is authorized.

## Cloud pilot and v0.2
Run 47471774951 failed at legacy submodule checkout; run 47471836970 fixed checkout and passed 23 tests, observed Optimism and Gnosis with zero claims in their sampled 120-block ranges, and returned exit 2 for unavailable Base. See https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47471836970 . V0.2 adds fixed PublicNode fallback endpoints, per-method error reporting and bounded 5000-block scans in contiguous 500-block chunks. This is still a historical sample, not a profit or opportunity discovery engine. No schedule enabled on main, no financial transactions. PublicNode sources: https://base.publicnode.com/ ; https://optimism.publicnode.com/ ; https://gnosis.publicnode.com/ . Cloud verification succeeded; see the acceptance record below.

## Cloud acceptance record — 2026-12-05 UTC
Tested code commit: ad76aa24b4741c2fe51f49f317ea3a7f57f45409
Run: https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47471973448
Job: 145522441224. Conclusion: success. 29/29 mocked unit tests passed and live-read step exited 0. No transaction submission or wallet configuration. Main verified unchanged at 477fe6929c8adfa9b70ff237c7c2299cd186bd0b.
Observed snapshot, 03:12:58 UTC:
- Base: blocks 66245004–66250003, 0 claim events. Primary RPC HTTP 429 on eth_getLogs; whole snapshot succeeded with PublicNode.
- Optimism: blocks 160415790–160420789, 0 claim events.
- Gnosis: blocks 49620207–49625206, 0 claim events.
- Total sampled blocks: 15000; 0 observed claims, 0 receipts. This verifies connectivity and empty-result handling only, not live nonempty receipt decoding. Does not imply zero activity outside these windows or no opportunities.
- Synthetic paper example 500 -> 531.2 USDT_ASSUMED is not a realized profit or a live backtest.
Next: validate event ABI and deployments, sample a longer historical period with bounded requests and timestamps, validate nonempty receipts, include fee and pricing completeness, then develop prospective read-only opportunity detection. Continuous schedule not active; default branch remains untouched. Documentation-only update after tested commit.

## V0.3 — protocol lifecycle gate
Pool addresses checked against official deployment pages for seven networks (https://dev.pooltogether.com/protocol/deployments/). ClaimedPrize ABI checked against https://dev.pooltogether.com/protocol/reference/prize-pool/prizepool/ ; Keccak signature recomputed and matches existing topic. Added health.py, a read-only lifecycle inspector with pinned block and reorg check; eth_call is allowed only for six documented view functions on a fixed pool address. No signing or transaction methods. ACTIVE_STATE_UNPROVEN does not indicate an opportunity. SHUTDOWN and STALE_DRAWS identify reasons to avoid wasting monitoring capacity. Third-party reports of ended draws are not accepted without on-chain checks. No change to legacy scripts or main. 14 additional tests pending CI. Historical 30-day scan and nonempty receipt verification remain open. No payment, keys or trading.

## V0.4 — lifecycle decision and Beefy pilot
Run 47472590724: 43 tests passed, all seven PoolTogether lifecycle reads succeeded. Six pools returned isShutdown=true; Ethereum returned false but last draw closed 2026-08-06 and was stale. Base historical logs failed at both RPCs; this was not a successful full workflow. Source: https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47472590724 . New workflow skips historical reads for shutdown/stale pools. Beefy inventory uses the official https://api.beefy.finance/vaults API (https://docs.beefy.finance/developer-documentation/beefy-api). Samples at most 4 distinct active strategies per chain on Base, Optimism and Arbitrum, verifies vault->strategy linkage, reads paused/callReward/lastHarvest at a pinned block. Raw reward is not USD, no fee estimate, no simulated transaction, no profit conclusion. A positive raw quote is not a verified opportunity. Sample selection is deterministic recent API metadata, not random nor representative. No wallet or write RPC. 11 added unit tests pending CI. Historical 30-day PoolTogether expansion is deprioritized based on shutdown evidence. Main unchanged; schedule not active.

## V0.4 pilot record and V0.4.1
Run https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47472802690 : 54/54 unit tests passed. PoolTogether lifecycle Base block mismatch (unavailable), remaining six confirmed prior states. Beefy API returned 3418 rows, zero invalid rows; 12 strategy probes, four positive raw quotes, seven zero quotes, one unavailable due to changed snapshot. No USD value or profit established. V0.4.1 adds exactly one bounded whole-snapshot retry on block mismatch/changed snapshot only; deterministic errors remain unavailable. Adds three tests and permits active-state historical gate to run after a partial lifecycle result, while preserving the original failure status. No authorization to execute transactions. No merge or schedule activation.

## V0.4.1 cloud evidence — 2026-12-05
Tested code commit: 43d942b2e1eea289a81ebe1ee2560c5d4fa1448c. Run https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47472895854 , job 145525442103. 57/57 unit tests passed; all seven PoolTogether lifecycle reads succeeded (six SHUTDOWN, Ethereum STALE_DRAWS); historical gate correctly skipped all supported pools. Beefy inventory: 3418 API rows, 0 invalid rows, 12 sampled strategies; 5 positive raw quotes, 6 zero quotes, 1 unavailable after two attempts (Base morpho-base-gauntlet-prime-usdc block mismatch). One Base positive probe recovered on second attempt. Full workflow remains failed (exit 2) due to incomplete Beefy observation; this is intentional fail-closed behavior. Positive raw quotes are not verified executable opportunities or profits. Next: alternate Base provider or finalized block handling without weakening checks; verify strategy reward token and decimals, executable simulation and complete cost estimates before any profit assessment. Main unchanged at 477fe6929c8adfa9b70ff237c7c2299cd186bd0b. No actual transactions, keys, or billing changes. Documentation-only update after tested code.

## V0.5 — conservative economics pilot
Beefy official strategy docs https://docs.beefy.finance/developer-documentation/strategy-contract describe native-token caller quotes and harvest(address). Added pinned-block economics for positive quotes only, rechecking strategy, pause, raw quote, native getter and known wrapped ETH decimals. Fixed synthetic sender for eth_call and eth_estimateGas only; no signing or broadcast. Price source https://api-docs.defillama.com/ with freshness/confidence checks. Base-fee component is partial, excludes L1/operator/priority fees, conversion, competition and failure; never called net profit. Actual payout not verified. Increased Beefy confirmation lag to 64 blocks to reduce inconsistent snapshots, not a guarantee of finality. 14 added unit tests pending CI. No main merge or continuous schedule.

## V0.5 pilot evidence and V0.5.1 fee scenario
Run https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47473395620 (code 33766c57ca9f5d344d3c1f31f3261a4a137eac28): 71/71 unit tests passed, PoolTogether lifecycle and 12 Beefy probes succeeded. Five positive quotes with native token getter and decimals checked; ETH/USD reference 1388.1168504 from DefiLlama. USDC-ANTC quote USD 12.1787665, base fee model USD 0.0360250; AERO-WETH quote 0.5348110, base fee model 0.0276187. Four simulations returned without revert and estimated gas; WETH-OP failed RPC eth_call, full run exit 2. No payout verified. V0.5.1 adds separate OP Stack fee scenario using documented GasPriceOracle getL1FeeUpperBound(256 assumed unsigned bytes) and getOperatorFee(gas budget), 20% gas headroom and 0.01 gwei assumed priority. Sources https://specs.optimism.io/protocol/fjord/predeploys.html and https://specs.optimism.io/protocol/predeploys.html . Not actual future fees, not a proof of receipt or executable profitability; unknown components stay null. Arbitrum not covered by this model. Five additional unit tests pending CI. No financial action.
