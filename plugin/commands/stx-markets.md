---
description: List open STX markets for a sport, league or team, with best bid, best offer and implied chance.
argument-hint: <sport|league|team>
---

List the markets open for trading on STX right now for: $ARGUMENTS

Use the STX market data tools (`search_events`, `list_markets`) and follow the analyze-stx-market skill for reading prices.

1. If the argument is empty, ask which sport, league or team to look up, and stop.
2. If it names a league (NFL, NBA, NHL, MLB, NCAAF, NCAAB and so on), call `list_markets` with `competitions: ["<league>"]`, `status: ["open"]` and `trading: true`. If it names a sport (Football, Basketball, Hockey, Baseball, Soccer and so on), use `sports` instead. Competition and sport names are exact matches, so if nothing comes back, try the other filter or a different spelling once.
3. Otherwise treat it as a team or event: call `search_events` with `title` set to a full-name substring (for "KC" search "kansas city", for "Lakers" search "lakers") and `status: "scheduled"`, then `list_markets` with those `event_ids`, `status: ["open"]` and `trading: true`.
4. Show at most 20 markets, earliest event first, in one table: event, start time (UTC, plus the user's local time if known), the market's `question`, best bid, best offer, implied chance (price / `max_price`, as a percentage range from bid to offer), and `market_id`. Write "-" for an empty side. If there are more, say how many and offer the next page.
5. If nothing is open, say so plainly and suggest a broader search.

Keep it factual: no recommendations on what to trade. Mention that `/stx:stx-book <market>` shows the full order book for one of them.
