# Pending GitHub Push

All commits below are local only and have **not yet been pushed** to GitHub.

Once auth is set up, push everything with:

```bash
cd /Users/kieranboyle/Documents/quilam-dashboard
git push
```

---

## Unpushed Commits (newest first)

| Hash | Description |
|------|-------------|
| `4acb534` | Remove Qualifying Equipment Type and Mandatory FPA Notification flags |
| `5948a94` | Add Excl. only checkbox to Eligibility filter bar for direct exclusive drill-down |
| `3721509` | Fix exclusive flag calculation: exclude derived summary flags |
| `ec61e1e` | Redesign Bridge Drilldown tabs and make All/Excl drill-through buttons prominent |
| `5c3d3b0` | Add exclusive flag drill-through to Eligibility Summary |
| `9f529d5` | Fix Eligibility Summary footer to reconcile to actual net BBL movement |
| `54d7877` | Add flag legend, Eligibility Summary view, and dual CSV export to Bridge Drilldown |
| `de35ece` | Add full eligibility disaggregation to Bridge Drilldown modal |
| `000edc5` | Covenant R = Q + S (simple sum, not union) |
| `941a108` | Add comprehensive README for project onboarding |
| `b28607e` | Add Dockerfile and Cloud Run deployment config |
| `ea69742` | Reduce forecast horizon to 60 days and raise fetch timeout to 90s |
| `7c7a526` | Extend forecast horizon to Dec 2026 and add BBL column to Monthly Forecast table |
| `efc3d84` | Show actuals + remaining forecast + total for partial months in Monthly Forecast table |
| `c2602f3` | Blend Honeybear + Quilam per-DOW patterns for component decomposition |
| `6e7550d` | Calibrate component decomposition to reconcile with P50 BBL trajectory |
| `902fc20` | Remove seasonal multiplier from amortisation and defaults in decomposition |
| `5f49edf` | Add Monthly Forecast table with actuals, extend horizon to 210 days |
| `acd36a7` | Fix forecast P50 overshoot: increase seasonal weight, extend horizon to 180 days |
| `a46e758` | Add CLAUDE.md project context for new Claude Code sessions |
| `8e14b12` | Fix forecast accuracy BBL to use Quilam BBL instead of Honeybear principal |
| `274f5f1` | Add BBL forecast vs actual columns to forecast accuracy table |
| `5a78f28` | Increase covenant history from 20 to 90 days |
| `eb72473` | Fix Non-SME Mandatory Enrolment flag and Other Ineligible sub-breakdown |
| `07d8e13` | Extend forecast run cache TTL from 5 minutes to 24 hours |
| `747d306` | Fix origination reconciliation with bridge and add stochastic component variation |
| `8d59a18` | Allow negative defaults to reflect cures (advance rate 0→1) |
| `746ba5b` | Fix Saturday decomposition, align counts with GBP, move accuracy to chart |
| `797148c` | Fix BBL trajectory over-prediction and remove fragile corrections file |
| `0b81e78` | Code review fixes: 42 issues across critical, major, minor, and nit severity |
| `0d65f01` | Full codebase snapshot: search, error handling, UI improvements, and type safety |
| `2da81db` | Add origination growth model and extend forecast horizon to 150 days |
| `53e6716` | Stable baseline: full Quilam dashboard with forecast decomposition fixes |

---

> This file is updated by Claude after each commit session.
> Once successfully pushed, this file can be cleared.
