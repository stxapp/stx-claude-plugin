---
description: Show the live order book for one STX market, with spread, depth, recent trades and settlement terms.
argument-hint: <market_id or market name>
---

Show the order book for this STX market: $ARGUMENTS

Use the STX market data tools and follow the analyze-stx-market skill for reading prices.

1. If the argument is empty, ask which market, and stop.
2. If it is a market id (a UUID), use it. Otherwise find the market: `search_events` with a full-name substring of the event, then `list_markets` with its `event_ids` and `status: ["open"]`. If more than one market matches, list their questions and ids and ask which one, then stop.
3. Call `get_market` and `get_orderbook` for that `market_id`.
4. Answer with:
   - The market's `question`, event and start time (UTC, plus local if known), status, and whether it is trading.
   - What a winning contract pays (`max_price`).
   - A ladder of up to 5 levels each side: offers above (highest at the top), then bids below (best first), each with price, quantity and implied chance (price / `max_price`).
   - Best bid, best offer, spread in cents and in points of implied chance, and midpoint.
   - Last traded price and up to 5 recent trades with UTC times, or "no trades yet".
   - One or two sentences summarizing how the market settles, from `description`.
5. Keep it factual: do not recommend a trade. The tools are read-only; to trade, point to stxapp.io or the STX app.
