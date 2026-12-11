# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/1oNd/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/1oNd/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Owner: 1oNd
Repo: token-radar

The best token launch radar: it reads a sealed snapshot of every protocol
DefiLlama tracks, ranks the protocols that record no token by what their
launch would be worth, and shows a reader how to farm each one — as a web
dashboard with a sortable, filterable board, a detail view for every
protocol, a live-token comparison, and the value model stated in full.

## Run

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

This writes `out/board.json`, `out/data.js`, `out/dashboard/`,
`out/screenshots/` and `out/dossier.json`. Run it twice and the outputs are
byte-identical.

## The model (radar-2)

`implied = round(TVL x 0.22 x category_factor x growth_mult x maturity_mult x breadth_mult)`

- Category factor (0.85–1.20), computed from the snapshot itself: categories
  whose protocols are typically large count for more.
- Growth is asymmetric: a 7-day gain counts at 0.60, a loss at only 0.35.
- Maturity is a square-root curve over age since listing, so a protocol that
  has held TVL for a year with no token counts for more, but age never
  dominates TVL.
- Breadth adds 1.5% per extra chain, capped at 12 chains.

No protocol name is special-cased. A protocol is pre-token when its record
carries no token; the board covers all 40 watchlist protocols plus 160
pre-token protocols below the floor, found early by TVL.

## Referral

Referral code: nw0cdpft

---

<sub>Entered on [make.fun](https://make.fun/?ref=nw0cdpft&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
