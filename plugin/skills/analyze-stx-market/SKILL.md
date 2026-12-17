---
name: analyze-stx-market
description: Read and explain a market on the STX Prediction Platform using the STX market data tools. Use when someone asks about an STX market, game, team or price, what a price means as a chance, the spread or depth of an order book, recent trades, or how a market settles. Also use when someone asks Claude to buy, sell, bet on or place an order on an STX market.
---

# Analyze an STX market

STX lists event contracts (for example "Will the Indiana Pacers defeat the Portland Trail Blazers?"). This skill reads one or more markets with the STX market data tools and explains them in plain language. The tools are read-only and come from the `stx_us` MCP server this plugin adds, which serves the STX US exchange. If the person also connected STX as a connector in Claude, the same four tools may appear under that name; either works.

| Tool | Use it for |
| --- | --- |
| `search_events` | Find a game or event by a substring of its title, sport, competition or status |
| `list_markets` | Markets with their best bid and offer, filtered by status, trading, event, sport or competition |
| `get_market` | One market in full: question, settlement terms (`description`), `max_price`, status, start time |
| `get_orderbook` | Resting bids and offers by price level, last trade, current price and recent trades |

## 1. Find the market

- Event titles use full names ("Portland Trail Blazers at Indiana Pacers"). Search `search_events` with a full team or city name such as `pacers` or `indiana`, not an abbreviation like `IND`. Pass `status: "scheduled"` for games that have not started; a team's next game is its first scheduled event.
- Then call `list_markets` with that `event_ids`, `status: ["open"]` and `trading: true`. For a whole league, filter `list_markets` by `competitions` (for example `NBA`) or `sports` (for example `Basketball`) instead.
- Markets on one game often share a `title` ("NBA POR @ IND"). The `question` says which outcome each one is on. Always name a market by its question.
- If several markets match, list them briefly and ask which one, or analyze the one the person clearly meant.

## 2. Read it

Call `get_market` for the terms and `get_orderbook` for the book. Keep prices as the exact strings the tools return.

**Price as an implied chance.** A winning contract pays the market's `max_price`, and a losing one pays nothing. Implied chance = price / `max_price`. On a market with `max_price` `"1.0000"`, a price of `"0.4450"` is 44.5 cents and a 44.5% implied chance. `max_price` belongs to each market (older markets pay `"100.0000"`), so read it every time and never assume $1.

**Bid, offer and spread.**

- Best bid: the highest price someone will pay now. Best offer: the lowest price someone will sell at now.
- Spread = best offer minus best bid. Give it in cents and in points of implied chance. A 1 cent spread on a $1 contract is tight; 10 cents or more means the price is only a loose guide.
- Midpoint = (best bid + best offer) / 2. The tools' `price` field is this midpoint when both sides exist, otherwise the last traded price, and null when there is neither.
- An empty side means nobody is quoting there. Say so rather than inventing a price.

**Depth.** Each level is a price and a quantity of contracts. To say what a buy of N contracts would cost, walk the offers from the best price up until N is filled: cost = sum of price x quantity taken, average price = cost / N. Do the same down the bids for a sale. State that this excludes fees and that the book can change at any moment. Fees are on [the fee schedule](https://stxapp.io/fee-schedule/).

**Recent trades.** Report the last traded price and the most recent trades with their UTC times. If `recent_trades` is empty and `last_traded_price` is null, the market has not traded yet; the bids and offers are quotes, not trades.

**Both sides of a game.** STX usually lists one market per outcome (one for each team). Their implied chances need not add to exactly 100%; the gap reflects spreads. Selling one market at its bid is a different position from buying the other market, so do not treat them as interchangeable.

**Status.** `status: "open"` with `trading: true` accepts orders now. `trading: false` on an open market means it is suspended. A market's `result` stays `pending` until it settles, and `settled_at` appears once it has. Mention when the event has already started.

**Settlement.** Read `description` on `get_market`: it holds the settlement terms in plain language. Summarize it accurately and briefly (what has to happen for the contract to pay, and anything that voids it). `rules` is only a short code such as `home_winner`; do not present it as the rules.

## 3. Answer

Lead with the answer in one or two sentences, then a compact table, for example:

| | |
| --- | --- |
| Market | Will the Indiana Pacers defeat the Portland Trail Blazers? |
| Starts | 2026-12-18 00:00 UTC |
| Best bid / offer | $0.44 (1,283) / $0.45 (2,614) |
| Implied chance | 44% to 45%, midpoint 44.5% |
| Spread | 1 cent |
| Last trade | none yet |
| Pays | $1.00 per contract if it wins |

Times from the tools are UTC. Convert to the person's time zone when you know it, and keep the UTC time alongside.

## Boundaries

- Never give investment advice. Do not recommend buying, selling or holding, say whether a price is "good value", suggest position sizes, or predict the outcome beyond what the market price implies. Explaining what a price means, how the book works and how a market settles is fine.
- If asked to place, change or cancel an order: say plainly that you cannot, because these tools are read-only and cannot see or trade an account, and point the person to [stxapp.io](https://stxapp.io) or the STX app. You may show what the order would cost at the current book. Do not offer to place it another way: do not write or run a script that trades their account, do not ask for API keys or credentials, and do not suggest you could trade for them on production. Developers who want to build their own integration can start from the [STX API docs](https://docs.stxapp.io/quick-start/) on the demo exchange.
- When the conversation turns to trading, include once: "STX is operated by XV Exchange, LLC, a CFTC-regulated Designated Contract Market. Trading involves substantial risk of loss and may not be appropriate for everyone."
- Market data, `max_price` handling and the tools are described at [docs.stxapp.io/mcp](https://docs.stxapp.io/mcp/). If a tool returns an error or a `429`, say so and retry once later rather than guessing values.
