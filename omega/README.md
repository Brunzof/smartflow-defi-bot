# SMARTFLOW Ω — Rapid MVP (research only)

Standalone Node.js 20+ scanner. No dependencies, wallet, private key, RPC writes, transaction signing, flash loan or capital.

From repository root:

```sh
node omega/scanner.cjs --self-test
node omega/scanner.cjs
```

Reads the official public UniswapX Ethereum Dutch_V2 open-orders endpoint once per invocation (GET only). Source: https://developers.uniswap.org/docs/liquidity/uniswapx/filling/overview

Scans all two- and three-order combinations in a page of at most 50 orders, skipping unsupported/malformed entries and duplicate hashes. Uses integer token base units, all reported effective outputs, distinct makers, and connected nonnegative token balance groups with positive residual. No conversion to USD. Two scenarios: worst endpoint amounts (conservative, excluding exclusivity overrides) and hypothetical end-of-decay amounts. Neither proves executable orders.

Output is a JSON research report. Candidate status is always UNVERIFIED_MATH_ONLY. Net and realized profit remain null. Never add candidates across scans: they can overlap or disappear. The first 100 candidates per scenario are shown, not ranked.

Limitations: no actual chain-state/signature/nonce/deadline/allowance/reactor verification, no exclusivity verification, no atomic simulation, no fee estimation, no settlement or competition integration, no support for native input or special token semantics. End-of-decay scenario does not establish a common executable window. The public API's live availability and payload have not yet been verified from the development environment. A failed fetch exits nonzero; no synthetic orders are substituted for live data. The self-test fixtures are synthetic and isolated.

No existing bots are launched. Continuous hosting, dashboard, real-time economic validation and atomic simulation are follow-up items. Do not start the repository's existing trading scripts for this scanner.

## Market valuation (paper research)

```sh
node omega/valuation.cjs --self-test
node omega/scanner.cjs > omega-raw.json
node omega/valuation.cjs omega-raw.json > omega-report.json
```

Uses public DefiLlama price marks and PublicNode Ethereum eth_gasPrice (read-only RPC). Rejects stale (>15 min), missing, or low-confidence (<0.9) marks. Gas units are an explicit hypothetical budget of 150,000 + 150,000 per order, not measured execution gas. No entitlement to residual, transaction inclusion, protocol fees or executable price is established. Net scenario is not net profit; realizedProfit remains null. Source health is reported even when there are no candidates. The cloud workflow runs only on the isolated branch or manual dispatch; no schedule or permanent hosting is enabled.
