# SMARTFLOW Ω — Research MVP acceptance
Date: 2026-12-05. Scope: isolated development branch; no live trades, wallet, loan, real capital, or main-branch change.

## Verified baseline
| Evidence | Outcome | Run |
|---|---|---|
| Core modules + candidate capture tests | 98 assertions passed | 47477510937 |
| Synthetic EVM settlement | 10 tests passed; 256 fuzz cases in one test | 47477510937 |
| Historical Gnosis CoW transaction replay | successful; exact gas 734162 | 47477161174 |
| Real UniswapX fork harness | compiled, six capture assertions passed (included in 98); no eligible current candidate, actual settlement NOT_PERFORMED | 47477510937 |
| Bounded public monitor | 12 new assertions passed (120 total distinct baseline test cases); 12/12 samples, 14 observations, 8 unique hashes, 0 candidates | 47477779003 |

## Acceptance verdict
Research prototype demonstrated; live-profit system NOT accepted. NO_GO_FOR_LIVE_CAPITAL.

- No proof of a real self-funded executable candidate, attributable residual, net realized profit, or expected daily income.
- CoW historical competition data and historical transaction replay do not establish authorized solver access, profitability, or performance against competitors.
- Scheduled workflow is prepared but not active on the default branch. Hourly sampling is intermittent, not 24/7 real-time execution.
- No production contract or transaction broadcast authorized.
- Longer-cycle research diagnostic (4–6 simple orders, bounded search) has 12 additional assertions pending CI. It is not connected to the actual fork settlement harness (2–3 orders only).
- Artifact retention is three days; no permanent time-series database or long-term evidence archive yet.

## Finite next acceptance gates
1. Confirm extended diagnostic tests and one bounded live sampling run.
2. Collect a representative observation window using an explicitly authorized schedule or standalone free runtime; measure source uptime and unique groups without extrapolation from sparse samples.
3. If an actual eligible candidate appears, perform an isolated fork simulation at the pinned block and measure exact net balance changes and gas. No publication of signed payloads.
4. Establish legitimate protocol eligibility and entitlement, all costs and realistic competition-adjusted return before any separate live-trading proposal.
5. If empirical evidence shows no viable opportunities, conclude no-go rather than indefinitely expanding code.

Evidence links: https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47477510937 ; https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47477161174 ; https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47477779003
