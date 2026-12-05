# SMARTFLOW Ω — research prototype (read-only)

**Economic verdict: NO_GO_FOR_LIVE_CAPITAL.** This is a research prototype, not a profitable or production-ready solver. No real orders, signatures, wallet funding, transaction broadcasts, paid subscriptions, or legacy bot execution. No merge or permanent service enabled.

## Reproduce the isolated research
Node.js 20+ with no npm dependencies. Run only these isolated scripts:
```sh
node omega/scanner.cjs --self-test
node omega/valuation.cjs --self-test
node omega/dashboard.cjs --self-test
node omega/census.cjs --self-test
node omega/cow-census.cjs --self-test
node omega/economics.cjs --self-test
node omega/receipt-audit.cjs --self-test
node omega/fork-candidate.cjs --self-test
node omega/monitor.cjs --self-test
node omega/extended-cycles.cjs --self-test
node omega/cow-historical-limits.cjs --self-test
node omega/cow-historical-limits.cjs --recent-arbitrum
```
The EVM lab is synthetic; its CI replay of a third-party historical settlement was local-only. A current UniswapX fork candidate has not been successfully simulated. See the pinned workflows and ACCEPTANCE.md for exact evidence.

## Observed results as of 2026-12-05
- 210 reported primary test/assertion checks across modules and EVM lab; 9,216 mathematical grid cases and 256 synthetic fuzz cases. Test counts are not an economic benchmark.
- UniswapX Ethereum Dutch V2: 60/60 observations over ten minutes, 38 distinct hashes, zero observed candidates in the tested cycle classes.
- Fixed CoW history: 1,781 sampled records across four networks; 33 mathematical partial-fill witnesses. The largest marked hypothetical residual (0.332954 ETH) is not solver revenue.
- Latest three-auction research campaign: nine shortlisted pair observations, seven rejected, two partial state passes, two capacity-adjusted mathematical witnesses, zero verified settlements. Observations may share orders or recur across auctions.
- Actual net profit unknown; no real transactions or real funds used. Reference residuals are not solver entitlement or earnings.

## Evidence
- [UniswapX monitor](https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47478383044)
- [Fixed historical valuation](https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47530669724)
- [Capacity-adjusted research](https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47532123085)
- [Three-auction campaign](https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47532766955)
- [Acceptance and blockers](ACCEPTANCE.md)

## Scope and limits
UniswapX scan uses public order data, bounded combinations, conservative and decay-end scenarios and partial state checks. It does not certify signatures or actual realizable execution. Valuation uses indicative prices and gas assumptions. Extended cycles are bounded diagnostics. CoW research uses public retrospective competition reports, original signed amounts and end-of-block state where available, not permissioned live auctions. The current program never produces or submits executable CoW solutions. The Arabic HTML dashboard is offline. Historical archives and free RPC can fail, including rate limiting. All missing evidence stays unknown.

## Next legitimate gate
Seek authorized non-settling Shadow access (currently Plasma according to official onboarding FAQ), and determine whether sponsorship or grant funding can cover all future upfront costs and liabilities. The current draft inquiry is [SPONSORSHIP-INQUIRY.md](SPONSORSHIP-INQUIRY.md). See [GRANT-RESEARCH.md](GRANT-RESEARCH.md) for a conditional research proposal; neither has been submitted. No staging, live settlement, signing, identity disclosure, agreement acceptance, or wallet use is authorized. No automatic seven-day monitoring is active. Future work must establish fee-aware simulated settlements and sustainable economics under competition, not just increase test counts.
