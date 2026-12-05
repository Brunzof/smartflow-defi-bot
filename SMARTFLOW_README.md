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
Run 47471774951 failed at legacy submodule checkout; run 47471836970 fixed checkout and passed 23 tests, observed Optimism and Gnosis with zero claims in their sampled 120-block ranges, and returned exit 2 for unavailable Base. See https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47471836970 . V0.2 adds fixed PublicNode fallback endpoints, per-method error reporting and bounded 5000-block scans in contiguous 500-block chunks. This is still a historical sample, not a profit or opportunity discovery engine. No schedule enabled on main, no financial transactions. PublicNode sources: https://base.publicnode.com/ ; https://optimism.publicnode.com/ ; https://gnosis.publicnode.com/ . New tests require cloud verification.
