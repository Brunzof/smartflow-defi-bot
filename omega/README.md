# SMARTFLOW Ω — Rapid MVP (read-only research)
 
Standalone Node.js 20+ modules, no dependencies, wallet, signing, transaction broadcasts, loans, or paid subscriptions. Never launch legacy repository bots for Omega.
 
## Run locally
```sh
node omega/scanner.cjs --self-test
node omega/valuation.cjs --self-test
node omega/dashboard.cjs --self-test
node omega/census.cjs --self-test
node omega/cow-census.cjs --self-test
node omega/economics.cjs --self-test
node omega/scanner.cjs > raw.json
node omega/valuation.cjs raw.json > report.json
node omega/census.cjs > census.json
node omega/cow-census.cjs > cow-census.json
node omega/economics.cjs census.json cow-census.json report.json > economics.json
node omega/dashboard.cjs report.json > index.html
```
 
## Scope
- UniswapX Ethereum Dutch V2: read-only page of at most 50 open orders, two- and three-order combinations, integer token amounts and common hypothetical time windows. Candidates remain UNVERIFIED_MATH_ONLY.
- Partial Ethereum state checks: balance, allowance and Permit2 nonce bitmap, pinned to a block and rechecked for consistency. No complete signature verification or atomic settlement simulation.
- DefiLlama USD price marks and PublicNode gas price. Quotes older than 15 minutes or low-confidence marks are rejected. Gas units are hypothetical, not measured execution gas. No verified net profit or entitlement to residual.
- UniswapX market census on Ethereum, Arbitrum, Base and Unichain. Dutch V3 support is observation only, not netting.
- CoW historical competition census on Ethereum, Gnosis, Arbitrum and Base. Public competition reports are not live order access, settlement eligibility or revenue. Solver participation rules remain an independent requirement.
- Economics report deduplicates displayed candidate groups, separates repeated observations from historical order counts, and keeps decision NO_GO_FOR_LIVE_CAPITAL. No daily return extrapolation.
- Arabic offline HTML dashboard for the latest sample and sample history. No continuous live web service.
 
## Cloud evidence
The isolated branch workflow performs tests, collects three bounded snapshots and retains JSON and HTML for three days. No recurring schedule or permanent hosting is enabled. No merge or deployment of legacy code.
 
Confirmed run 47476215042: 70 synthetic assertions passed; three Ethereum snapshots returned zero orders; four UniswapX networks returned zero open orders in the census; CoW reports contained 5905 Ethereum, 245 Gnosis, 1082 Arbitrum and 2082 Base orders in separate historical competitions. These do not imply simultaneous executable opportunities.
 
The economics module adds 12 assertions pending CI at time of writing. Full atomic simulation, economic viability, surplus entitlement and access eligibility are unverified. Missing data is unknown, not zero profit. Never fund or deploy this research as a live trading system on the basis of these reports.
