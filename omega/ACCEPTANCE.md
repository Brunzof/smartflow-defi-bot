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


## Updated economic acceptance — 2026-12-05 (stage 29)
Verified evidence, not a production trading authorization:
- 210 reported primary assertions/tests across the isolated research modules and EVM lab; 256 synthetic fuzz cases and 9,216 shared reciprocal zero-fee mathematical grid cases. Counts are not proof of production readiness.
- UniswapX: 60/60 observations, 38 distinct order hashes, no candidate in the ten-minute campaign (run 47478383044).
- Fixed CoW sample: 1,781 order records on four chains; 33 positive partial-limit witnesses, no executable settlement established (run 47530488882). Largest reference residual 0.332954224694486139 ETH on Arbitrum, not solver revenue (run 47530669724).
- Historical capacity: public trade histories did not disprove three top witnesses, but historical Arbitrum RPC state was unavailable (runs 47530866932, 47531442489).
- Recent published Arbitrum auctions: one top witness rejected due to balance (47531665661); all three shortlisted witnesses rejected (47531993985); both witnesses in latest sample rejected, capacity-adjusted witnesses zero, block age 15 seconds, 74 module assertions and 9,216 grid cases passed (47532123085).
- No confirmed executable real-world opportunity, no measured net profit, no real funds used. Indexed trade history returned HTTP 429 in recent samples. Published competitions are retrospective and cannot be treated as a live authorized auction feed.
- CoW settlement requires a whitelisted solver; rewards are competition-dependent, not the entire user surplus. Official rules: https://docs.cow.fi/cow-protocol/reference/core/auctions/competition-rules ; https://docs.cow.fi/cow-protocol/concepts/introduction/solvers ; https://docs.cow.fi/cow-protocol/tutorials/solvers/optimal-bidding . Authorized access, bonding/sponsorship, eligibility and real operating costs remain unverified for this project.

**Decision: NO_GO_FOR_LIVE_CAPITAL. No evidence-based date for real profitability.** Stop counting additional synthetic tests as economic progress. Do not deploy live or fund a wallet. Resume production-readiness work only after legitimate access and a finite paper-only evidence campaign establish executable candidates, fee-aware settlement simulation and credible net returns under competition. A proposed research gate (not a guarantee): at least seven calendar days of observations and at least 20 independent positive, fee-aware simulated settlements, with documented coverage, deduplication and failed attempts; extend or reject based on uncertainty, not a calendar deadline. A continuous observation service is not active and its free resource limits must be verified before any schedule is enabled. No paid services, no main-branch changes, no submissions or real trades.


## Stage 31: bounded campaign and authorization gate
Run [47532766955](https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47532766955), commit 08f78a3adb7f9bfeb978c655b5733c7292162aca: 3 distinct published auctions, 9 shortlisted pair observations, 7 rejected, 2 partial state passes and 2 capacity-limited mathematical witnesses, no unknown samples/states, zero verified atomic settlements, netProfit=null. The two observations may overlap and are not independent profitable settlements. Evidence artifact 15937614538 (14-day retention). 74 module assertions and 9,216 mathematical grid cases passed.
Authorization gate: https://docs.cow.fi/cow-protocol/reference/core/auctions/bonding-pools documents full independent pool collateral of USD 500,000 in stablecoins plus 1,500,000 COW, and a reduced-pool arrangement starting at USD 50,000 plus 500,000 COW subject to prior DAO approval. A solver may be vouched for by an existing bonding pool; sponsorship is not established for SMARTFLOW. No attempt to bypass whitelisting or use user funds is authorized. See https://docs.cow.fi/cow-protocol/reference/core/auctions/competition-rules for competition, hooks, fees, winning-solution and deadline constraints.
Decision remains NO_GO_FOR_LIVE_CAPITAL. Next research gate: obtain legitimate zero-user-capital eligibility and realistic fee-aware settlement evidence, rather than expand synthetic tests indefinitely. No schedule on main, no deployment, no funding, no real transactions. 


## Stage 32: authorization and funding routes (2026-12-05)
- Official bonding documentation: https://docs.cow.fi/cow-protocol/reference/core/auctions/bonding-pools . An existing pool may vouch for a solver, but no sponsor, approval or zero-cost operation has been secured for SMARTFLOW.
- CIP-94 revised proposal (November 9; vote announced November 24): https://forum.cow.fi/t/cip-94-simplifying-the-operations-of-the-cow-dao-bonding-pool/3455 . Proposed no-independent-bond route uses core-team driver, 10% service fee and 20% reward lock. Vote outcome and exact applicable onboarding terms were not verified; do not treat the proposal as operative.
- BYOS guide: https://bleu.github.io/byos-docs/overview ; https://github.com/bleu/byos-docs/blob/main/guides/sub-solver-integration.md . Sub-solvers must post native-token escrow against failure costs; CoW rewards are not passed through. BYOS production operation on BNB with two internal sub-solvers was reported November 6: https://forum.cow.fi/t/grant-application-cow-byos-bring-your-own-solver/3476/23 . November 30 update reports audit and further onboarding work: https://forum.cow.fi/t/grant-application-cow-byos-bring-your-own-solver/3476/25 . No established production access or escrow-free exception for SMARTFLOW. BYOS is not accepted under the zero-user-capital constraint.
- Legitimate next gate: ask the CoW team whether hosted driver, existing-pool vouching, staging access and all operating expenses can be covered without a user deposit, borrowing, or paid services. Do not create accounts, publish applications on behalf of user, connect wallets, sign proposals, deposit escrow or deploy without explicit authority.
- Decision: research prototype retained; no-go for live capital, no guaranteed or demonstrated net income. Do not add features solely to increase test counts.


## Stage 33: CIP-94 vote closed; production financing still blocked (2026-12-05)
- Snapshot proposal: https://snapshot.box/#/s:cow.eth/proposal/0x4fe01186f69599f031c3bfb33837f2717960fc9be113ae05c041d7291b9ee957 ; two independent public trackers report a closed vote on December 1, 18 voters, approximately 67.2M voting power for (100%), 35M quorum met. Sources: https://x-ray.me/event/f0b7088d-7272-4345-920a-5d56ddd173e1 and https://network.odei.ai/research/governance-tokenomics/mr_m2zbddmpgf6j5l2z . Operational implementation not independently established.
- Revised proposal: https://forum.cow.fi/t/cip-94-simplifying-the-operations-of-the-cow-dao-bonding-pool/3455/9 . No independent bond configuration uses core-managed driver, 10% service fee and 20% rewards held in dedicated bond Safe. The reduced-bond and full-bond options are not zero-capital routes.
- Official onboarding guide https://docs.cow.fi/cow-protocol/tutorials/solvers/onboard (checked December 5) still describes CIP-48 service fee and older reward locking terms, so confirm transition directly with the team rather than silently assume the new terms are live. The guide asks for company incorporation/shareholder details, passports after onboarding meeting, BNB first for DAO-pool entrants, a persistent solver endpoint, and adequate gas balances on core-managed submission addresses. Recommended Arbitrum balance: 0.05 ETH staging, 0.2 ETH production; gas reimbursement is weekly. Shadow does not settle on-chain; current FAQ states Plasma only. Staging settles real orders and is OUT OF SCOPE under the paper-only instruction.
- Existing operator of record candidate, not a confirmed sponsor: https://fiftysix.tech/solver/how-to-become-a-cow-protocol-solver/ ; https://fiftysix.tech/solver/what-it-costs-to-run-a-cow-protocol-solver/ . Operator reports real penalty exposure and upfront gas funding. No claim of free support or approval.
- Decision: retain NO_GO_FOR_LIVE_CAPITAL. No deployment, no account registration, no wallet, no transfer or real settlement. A zero-user-capital partnership would require written eligibility and coverage for gas float, penalties, hosting, compliance, and any upfront costs; no guarantee of acceptance or profitability. First complete legitimate research-only evaluation before any production proposal. No additional synthetic test count claimed.
- A draft inquiry is provided in omega/SPONSORSHIP-INQUIRY.md; it has NOT been sent.


## Stage 36: alternative product economics (2026-12-05)
- [Run 47535500310](https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47535500310) passed ten new assertions and returned three indicative Jupiter USDC-to-SOL quotes without a key or wallet. This demonstrates quote access in that specific experiment, not a guaranteed permanent free tier or income. Total reported primary checks across the research project: 220.
- Commit 488ca44b21ba162ce6647aab94bb3e553b2120dc adds sequential quote-only round-trip friction diagnostics and six extra assertions; CI results not yet verified at recording. No executable transactions, signing, referral account or fees charged. The two quotes are not simultaneous; actual transaction costs and realized execution are unmeasured.
- EVM 0x documentation supports integrator fees on the free plan: https://help.0x.org/articles/4165900987-how-to-monetize-your-app-with-0x-swap-api and https://docs.0x.org/evm/0x-swap-api/guides/monetize-your-app-using-swap . This is a product/user-demand model, not capital-free arbitrage or passive income. API credentials, commercial eligibility, customer acquisition, fee disclosure, wallet receipt and withdrawal costs remain unverified. No registration or fee collection is authorized.
- The original CoW research remains NO_GO_FOR_LIVE_CAPITAL; the new quote research is separate and does not replace it. No profits demonstrated.


## Stage 38: quote research acceptance
Run https://github.com/Brunzof/smartflow-defi-bot/actions/runs/47535785307 succeeded with 21 quote-module assertions, bringing reported project-wide checks to 231. Three sequential USDC/SOL/USDC quote differences: +3469, +18385, -534612 USDC atoms at nominal inputs 10, 100, 1000 USDC. Prior run 47535659688 returned +15755, -8057, -591271 atoms respectively. Exact rational basis-point representation fixes sign loss from integer truncation. Across six observations three positive and three negative; no simultaneous executable quotes, atomic settlement, actual fees or revenue verified. No statistical inference from this small sample.
Decision: quote-only technical feasibility established for these requests, commercial feasibility not established. Do not expand into fee collection without explicit approval, evidence of customer demand, applicable commercial terms and a verified zero-upfront-cost collection route. Preserve original CoW prototype and pending sponsorship gate. No permanent monitoring, paid service, real transaction or merge. Stop repetitive quote experiments unless a specific decision-relevant hypothesis is identified.
