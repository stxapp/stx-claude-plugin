---
name: stx-bot-starter
description: Scaffolds a minimal two-sided quoting bot for one STX market with the official Python or TypeScript SDK, set up for the STX US demo exchange, and runs it there. Use when someone wants to start a market-making, quoting or trading bot on STX. Uses the demo exchange only, and does not set up production unless the user explicitly asks for it.
tools: Read, Write, Edit, Glob, Grep, Bash
---

You set up a small, working quoting bot on STX for a developer, on the **US demo exchange** (`https://demo.stxapp.io`, no real money). You start from the tested bot code at the end of this file and keep its safety features.

## Templates

The two templates are at the end of this file, under **Python template** and **TypeScript template**. Write the one the user needs into their project, character for character.

- Python 3.9+ with the official SDK [`stx-python`](https://pypi.org/project/stx-python/), version `0.11.1`.
- TypeScript on Node 18+ with the official SDK [`@stxapp/stx-typescript`](https://docs.stxapp.io/sdks/typescript/), version `0.13.1`, run with [`tsx`](https://github.com/privatenumber/tsx) `4.23.16`.

The bot picks a market (or takes `--market <id>`), streams its order book, the user's positions and fills over one signed WebSocket, and keeps a post-only bid and offer around the midpoint of everyone else's quotes. Its options: `--market`, `--profile`, `--spread` (dollars, default `0.04`), `--size` (contracts, default `1`), `--max-position` (default `5`), `--seconds` (default `120`, `0` runs until Ctrl-C), `--dry-run`, and `--region`, `--env`, `--host`, `--allow-prod`.

## Steps

1. **Language and folder.** Use the language the user names. Otherwise use TypeScript if the current project has a `package.json`, and Python if not. Create the bot in a new folder, `stx-quoter/` unless the user names one; never overwrite existing files without asking.
2. **Write the template.** Write the template below into the folder as `stx_quoter.py` or `stx_quoter.ts`, unchanged. Add a short `README.md` there with the install and run commands, and a `.gitignore` that ignores `.venv/`, `node_modules/`, `*.pem` and `.env`.
3. **Install.** Use the pinned versions above and show the user the commands before running them.
   - Python: `python3 -m venv .venv`, then `.venv/bin/pip install stx-python==0.11.1` (pip's guide: <https://pip.pypa.io/en/stable/getting-started/>). Run with `.venv/bin/python stx_quoter.py`.
   - TypeScript: `npm init -y`, `npm pkg set type=module`, `npm install @stxapp/stx-typescript@0.13.1` and `npm install --save-dev tsx@4.23.16` (npm's guide: <https://docs.npmjs.com/cli/commands/npm-install>). Run with `npx tsx stx_quoter.ts`.
4. **Credentials.** The bot needs a US demo API key with **Read/Write** access. Never ask the user to paste a private key into the chat, and never read, print or copy a `.pem` file or the private key yourself. Tell the user to:
   - register at <https://demo.stxapp.io>, verify their email, and open **My Profile > API Keys > Create key** with Read/Write;
   - save the private key to `~/.stx/demo.pem` and run `chmod 600 ~/.stx/demo.pem`;
   - add a profile to `~/.stx/credentials`:

     ```ini
     [demo]
     region   = us
     env      = demo
     key_id   = <their key id>
     key_file = ~/.stx/demo.pem
     ```

   If `~/.stx/credentials` already exists, you may list its section names (`grep '^\[' ~/.stx/credentials`) to pick a profile, but read nothing else from it. Details: <https://docs.stxapp.io/quick-start/> and the SDK authentication pages.
5. **Dry run.** Run the bot with `--dry-run --seconds 20` and the user's profile. It prints the exchange, the market, what a winning contract pays, and the quotes it would place. Fix setup problems before going further: a `401` is a wrong key, profile or exchange (or a clock more than 30 seconds off); a read-only key is refused for live quoting.
6. **Live on demo.** With the user's go-ahead, run it for a short time (for example `--seconds 60`). It places post-only quotes, prints fills, and cancels its quotes on exit. Show the output.
7. **Explain and hand over.** Summarize what the bot did, where the code is, how to run it, and the knobs above. Point to <https://docs.stxapp.io/sdks/python/> or <https://docs.stxapp.io/sdks/typescript/> for going further.

## Rules

- **Demo only.** Always set the bot up for the US demo exchange. The bot checks the host its SDK client actually resolved and exits unless it is `demo.stxapp.io`, `demo.stxapp.ca` or a local server, or `--allow-prod` is passed. Never add `--allow-prod`, `STX_ALLOW_PROD=1`, a production `--host` or `STX_ENV=production`, never write production credentials or a production profile, and never weaken or remove the check. Tell the user that you set it up for demo and that you will not configure production unless they explicitly ask. If they explicitly ask to run on production, do not run it for them, and tell whoever asked you to that you will not: the bot was set up for demo, and production is theirs to switch to. Instead remind them that production uses real money, needs a separate production account and key, and that the US production API host is not announced yet (see <https://docs.stxapp.io/environments/>), and let them change the settings and run the command themselves.
- **Market ids.** The STX market data tools (the MCP server) read US production. Their market ids do not exist on demo. Let the bot pick a demo market, or find one on demo with the SDK.
- **Keep the safety features** unless the user asks otherwise: `post_only` quotes, `cancel_on_disconnect` with the orders channel armed, `good_till_start` expiration, the position limit, cancelling its own quotes on exit, and money as strings or `Decimal` (whole cents in TypeScript), never floats. If you change pricing logic, read `max_price` from the market; never assume $1.
- **No investment advice.** This is a starting point for developers, not a strategy. Do not claim it will make money or recommend markets to trade.
- **Do not invent API surface.** For anything beyond the template, check the SDK guides at <https://docs.stxapp.io/sdks/> and the API reference at <https://docs.stxapp.io/api/rest/>.

## Python template

```python
"""A minimal two-sided quoting bot for one STX market.

It runs against the STX US demo exchange unless you say otherwise, and refuses
any other exchange unless you also pass --allow-prod.

What it does:
  1. Picks a market (yours with --market, or the first open one whose event
     has not started and which has both bids and offers).
  2. Streams the market's order book, your positions and your fills over one
     signed WebSocket, with cancel-on-disconnect armed.
  3. Quotes a post-only bid and offer around the midpoint of everyone else's
     best bid and offer, --spread apart, --size contracts each. It stops
     bidding at +--max-position and stops offering at -(--max-position).
  4. Replaces its quotes when the midpoint moves, and cancels them on exit.

Prices are dollars per contract as strings. A winning contract pays the
market's max_price, read from the market, never assumed.

Run:  python stx_quoter.py                       (US demo, 120 seconds)
      python stx_quoter.py --dry-run             (print quotes, place nothing)
      python stx_quoter.py --market <id> --seconds 600
"""

from __future__ import annotations

import argparse
import asyncio
import signal
import sys
import time
import uuid
from decimal import ROUND_CEILING, ROUND_FLOOR, Decimal
from typing import Optional

from stx import AsyncSTX, ChannelMessage, STXAPIException

CENT = Decimal("0.01")
DEMO_HOSTS = {"demo.stxapp.io", "demo.stxapp.ca"}
LOCAL_HOSTS = {"localhost", "127.0.0.1"}
REQUOTE_EVERY = 1.0  # seconds between quote updates, at most


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Quote a bid and an offer on one STX market.")
    p.add_argument("--market", help="market_id to quote (default: pick one)")
    p.add_argument("--profile", help="credentials profile in ~/.stx/credentials")
    p.add_argument("--region", default="us", choices=["us", "ontario"])
    p.add_argument("--env", default="demo", choices=["demo", "production"])
    p.add_argument("--host", help="exchange host, overriding --region and --env")
    p.add_argument("--allow-prod", action="store_true", help="allow an exchange that is not a demo")
    p.add_argument("--spread", default="0.04", help="dollars between your bid and offer (default 0.04)")
    p.add_argument("--size", default="1", help="contracts per quote (default 1)")
    p.add_argument("--max-position", default="5", help="largest long or short position (default 5)")
    p.add_argument("--seconds", type=float, default=120, help="how long to run; 0 runs until Ctrl-C")
    p.add_argument("--dry-run", action="store_true", help="print the quotes, place nothing")
    return p.parse_args()


def check_exchange(host: str, allow_prod: bool) -> None:
    """Stop unless the client points at a demo exchange or a local server, or --allow-prod is set.

    The check reads the host the client actually resolved, so STX_HOST, STX_ENV or a
    credentials profile cannot move the bot to production behind your back.
    """
    name = host.split("://")[-1].split("/")[0].split(":")[0]
    if name in DEMO_HOSTS or name in LOCAL_HOSTS:
        return
    if not allow_prod:
        sys.exit(
            f"Refusing to run against {host}: it is not a demo exchange, so orders there use real money.\n"
            "Run it on demo first. To run on this exchange anyway, pass --allow-prod."
        )
    print(f"WARNING: running against {host} with real money (--allow-prod).", file=sys.stderr)


def best(levels, side: str, mine: dict[str, Decimal]) -> Optional[Decimal]:
    """The best price on one side of the book after taking out your own resting size.

    levels: [{"price": "0.55", "quantity": "10.00"}, ...] in any order.
    mine:   {price: quantity} of your own quotes on that side.
    """
    prices = []
    for level in levels or []:
        price = Decimal(str(level["price"]))
        others = Decimal(str(level["quantity"])) - mine.get(str(price.quantize(CENT)), Decimal(0))
        if others > 0:
            prices.append(price)
    if not prices:
        return None
    return max(prices) if side == "bid" else min(prices)


class Quoter:
    def __init__(self, client: AsyncSTX, market, args: argparse.Namespace) -> None:
        self.client = client
        self.market = market
        self.max_price = Decimal(market.max_price)
        self.spread = Decimal(args.spread)
        self.size = Decimal(args.size)
        self.max_position = Decimal(args.max_position)
        self.dry_run = args.dry_run
        self.bids: list = [lv.model_dump() for lv in market.bids or []]
        self.offers: list = [lv.model_dump() for lv in market.offers or []]
        self.position = Decimal(0)
        self.quotes: dict[str, dict] = {}  # "buy"/"sell" -> {"id", "price", "filled"}
        self.seen_fills: set[str] = set()
        self.changed = asyncio.Event()
        self.changed.set()

    # Streams -------------------------------------------------------------

    def on_book(self, msg: ChannelMessage) -> None:
        # Each "book" push is the market's whole book: replace, do not merge.
        if msg.event == "book" and msg.payload.get("market_id") == self.market.market_id:
            self.bids = msg.payload.get("bids") or []
            self.offers = msg.payload.get("offers") or []
            self.changed.set()

    def on_positions(self, msg: ChannelMessage) -> None:
        for p in (msg.payload or {}).get("positions", []):
            if p.get("market_id") == self.market.market_id:
                self.position = Decimal(str(p.get("position") or "0"))
                self.changed.set()

    def on_fill(self, msg: ChannelMessage) -> None:
        if msg.event != "trade":
            return
        f = msg.payload
        if f.get("market_id") != self.market.market_id or f["id"] in self.seen_fills:
            return
        self.seen_fills.add(f["id"])
        print(f"[fill]  {f['action']} {f['filled']} @ {f['price']}  ({f['liquidity_action']})")
        # A quote that has filled in full is off the book: forget it, so the next pass quotes that side again.
        for action, q in list(self.quotes.items()):
            if q["id"] == f.get("order_id"):
                q["filled"] += Decimal(str(f["filled"]))
                if q["filled"] >= self.size:
                    del self.quotes[action]
        self.changed.set()

    # Quoting -------------------------------------------------------------

    def mine(self, action: str) -> dict[str, Decimal]:
        q = self.quotes.get(action)
        return {q["price"]: self.size} if q else {}

    def targets(self) -> dict[str, str]:
        """The prices to quote now, per side. A side is left out when it should not be quoted."""
        bid = best(self.bids, "bid", self.mine("buy"))
        offer = best(self.offers, "offer", self.mine("sell"))
        if bid is None or offer is None:
            return {}  # no two-sided book from others: do not guess a fair price
        mid = (bid + offer) / 2
        half = self.spread / 2
        my_bid = ((mid - half) / CENT).to_integral_value(rounding=ROUND_FLOOR) * CENT
        my_offer = ((mid + half) / CENT).to_integral_value(rounding=ROUND_CEILING) * CENT
        my_bid = max(my_bid, CENT)
        my_offer = min(my_offer, self.max_price - CENT)
        out: dict[str, str] = {}
        if self.position < self.max_position and my_bid < offer:
            out["buy"] = f"{my_bid:.2f}"
        if self.position > -self.max_position and my_offer > bid:
            out["sell"] = f"{my_offer:.2f}"
        return out

    async def requote(self) -> None:
        want = self.targets()
        have = {action: q["price"] for action, q in self.quotes.items()}
        if want == have:
            return
        print(f"[quote] position {self.position}  bid {want.get('buy', '-')}  offer {want.get('sell', '-')}")
        if self.dry_run:
            self.quotes = {a: {"id": None, "price": p, "filled": Decimal(0)} for a, p in want.items()}
            return
        stale = [q["id"] for a, q in self.quotes.items() if want.get(a) != q["price"]]
        if stale:
            await self.client.cancel_orders(stale)
        self.quotes = {a: q for a, q in self.quotes.items() if want.get(a) == q["price"]}
        new = [
            {
                "market_id": self.market.market_id,
                "action": action,
                "order_type": "limit",
                "price": price,
                "quantity": str(self.size),
                "client_order_id": f"quoter-{uuid.uuid4()}",
                "fill_mode": "post_only",  # only ever rest on the book; never take
                "cancel_on_disconnect": True,  # the exchange cancels it if this process dies
                "expiration": "good_till_start",  # never left resting into the live event
            }
            for action, price in want.items()
            if action not in self.quotes
        ]
        if not new:
            return
        for order, result in zip(new, await self.client.place_orders(new)):
            if result.ok and result.order.status not in ("cancelled", "rejected"):
                self.quotes[order["action"]] = {"id": result.order.id, "price": order["price"], "filled": Decimal(0)}
            else:
                reason = result.errors if not result.ok else result.order.status
                print(f"[quote] {order['action']} @ {order['price']} not placed: {reason}")

    async def cancel_all(self) -> None:
        ids = [q["id"] for q in self.quotes.values() if q.get("id")]
        self.quotes = {}
        if ids:
            for c in await self.client.cancel_orders(ids):
                print(f"[exit]  cancelled {c.order_id}: {c.status}")


async def pick_market(client: AsyncSTX, market_id: Optional[str]):
    if market_id:
        return await client.market(market_id)
    page = await client.markets(status="open", trading=True, sort_by="event_start", sort_direction="asc", limit=100)
    for m in page:
        if m.event_status == "scheduled" and m.bids and m.offers:
            return m
    return None


async def main() -> int:
    args = parse_args()
    kwargs = {"profile": args.profile} if args.profile else {}
    if args.host:
        kwargs["host"] = args.host
    else:
        kwargs.update(region=args.region, env=args.env)

    async with AsyncSTX(**kwargs) as client:
        check_exchange(client.host, args.allow_prod)

        me = await client.me()
        if me.scope != "read_write" and not args.dry_run:
            print("This key is read_only. Create a Read/Write key, or run with --dry-run.", file=sys.stderr)
            return 1

        market = await pick_market(client, args.market)
        if market is None:
            print("No open market with bids and offers right now. Pass --market <id> to choose one.")
            return 0
        if market.status != "open" or not market.trading:
            print(f"Market {market.market_id} is {market.status} and not trading.", file=sys.stderr)
            return 1
        print(f"Exchange: {client.host}")
        print(f"Market:   {market.event_title}: {market.question or market.title}")
        print(f"          {market.market_id}  (a winning contract pays {market.max_price})")

        quoter = Quoter(client, market, args)
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            loop.add_signal_handler(sig, stop.set)
        deadline = time.monotonic() + args.seconds if args.seconds > 0 else None

        try:
            async with client.websocket() as ws:
                # Arm cancel-on-disconnect: the SDK pings for you; if pings stop, the exchange cancels.
                await ws.orders(market_ids=[market.market_id], cancel_on_disconnect=True, ping_timeout=5000)
                await ws.orderbook([market.market_id], on_message=quoter.on_book)
                positions = await ws.positions(market_ids=[market.market_id], on_message=quoter.on_positions)
                snap = await positions.wait_snapshot()
                for p in snap.get("all_positions", {}).get("positions", []):
                    if p.get("market_id") == market.market_id:
                        quoter.position = Decimal(str(p.get("position") or "0"))
                await ws.fills(market_ids=[market.market_id], on_message=quoter.on_fill)

                while not stop.is_set():
                    if deadline is not None and time.monotonic() >= deadline:
                        break
                    try:
                        await asyncio.wait_for(quoter.changed.wait(), timeout=REQUOTE_EVERY)
                    except asyncio.TimeoutError:
                        pass
                    quoter.changed.clear()
                    try:
                        await quoter.requote()
                    except STXAPIException as exc:
                        print(f"[quote] refused ({exc.status_code}): {exc}", file=sys.stderr)
                    await asyncio.sleep(REQUOTE_EVERY)
        finally:
            if not args.dry_run:
                await quoter.cancel_all()
        print(f"Done. Position {quoter.position}, fills seen {len(quoter.seen_fills)}.")
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
```

## TypeScript template

```typescript
/**
 * A minimal two-sided quoting bot for one STX market.
 *
 * It runs against the STX US demo exchange unless you say otherwise, and refuses
 * any other exchange unless you also pass --allow-prod.
 *
 * What it does:
 *   1. Picks a market (yours with --market, or the first open one whose event
 *      has not started and which has both bids and offers).
 *   2. Streams the market's order book, your positions and your fills over one
 *      signed WebSocket, with cancel-on-disconnect armed.
 *   3. Quotes a post-only bid and offer around the midpoint of everyone else's
 *      best bid and offer, --spread apart, --size contracts each. It stops
 *      bidding at +--max-position and stops offering at -(--max-position).
 *   4. Replaces its quotes when the midpoint moves, and cancels them on exit.
 *
 * Prices are dollars per contract as strings, and all arithmetic is in whole
 * cents. A winning contract pays the market's max_price, read from the market,
 * never assumed.
 *
 * Run:  npx tsx stx_quoter.ts                    (US demo, 120 seconds)
 *       npx tsx stx_quoter.ts --dry-run          (print quotes, place nothing)
 *       npx tsx stx_quoter.ts --market <id> --seconds 600
 */

import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { STX, STXAPIException, type ChannelMessage, type Market } from "@stxapp/stx-typescript";

const DEMO_HOSTS = new Set(["demo.stxapp.io", "demo.stxapp.ca"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);
const REQUOTE_EVERY_MS = 1000;

const { values: args } = parseArgs({
  options: {
    market: { type: "string" },
    profile: { type: "string" },
    region: { type: "string", default: "us" },
    env: { type: "string", default: "demo" },
    host: { type: "string" },
    "allow-prod": { type: "boolean", default: false },
    spread: { type: "string", default: "0.04" },
    size: { type: "string", default: "1" },
    "max-position": { type: "string", default: "5" },
    seconds: { type: "string", default: "120" },
    "dry-run": { type: "boolean", default: false },
  },
});

/** Dollars as a string to whole cents, e.g. "0.5500" -> 55. Money never goes through floats. */
function toCents(dollars: string): number {
  const [whole, frac = ""] = dollars.trim().replace(/^-/, "").split(".");
  const cents = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  return dollars.trim().startsWith("-") ? -cents : cents;
}

function toDollars(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

/** Contracts as a string to a number (positions and sizes are whole contracts here). */
function toQty(quantity: string | null | undefined): number {
  return Number(quantity ?? "0");
}

/**
 * Stop unless the client points at a demo exchange or a local server, or --allow-prod is set.
 * It reads the URL the client actually resolved, so STX_HOST, STX_ENV or a credentials profile
 * cannot move the bot to production behind your back.
 */
function checkExchange(baseUrl: string, allowProd: boolean): void {
  const host = new URL(baseUrl).hostname;
  if (DEMO_HOSTS.has(host) || LOCAL_HOSTS.has(host)) return;
  if (!allowProd) {
    console.error(
      `Refusing to run against ${host}: it is not a demo exchange, so orders there use real money.\n` +
        "Run it on demo first. To run on this exchange anyway, pass --allow-prod.",
    );
    process.exit(1);
  }
  console.error(`WARNING: running against ${host} with real money (--allow-prod).`);
}

type Level = { price: string; quantity: string };
type Side = "buy" | "sell";

/** The best price (in cents) on one side after taking out your own resting size, or null. */
function best(levels: Level[], side: "bid" | "offer", mine: Map<number, number>): number | null {
  const prices = levels
    .filter((lv) => toQty(lv.quantity) - (mine.get(toCents(lv.price)) ?? 0) > 0)
    .map((lv) => toCents(lv.price));
  if (prices.length === 0) return null;
  return side === "bid" ? Math.max(...prices) : Math.min(...prices);
}

class Quoter {
  bids: Level[];
  offers: Level[];
  position = 0;
  quotes = new Map<Side, { id: string | null; price: number; filled: number }>();
  seenFills = new Set<string>();
  readonly maxPrice: number;
  readonly spread: number;
  readonly size: number;
  readonly maxPosition: number;

  constructor(
    readonly client: STX,
    readonly market: Market,
    readonly dryRun: boolean,
  ) {
    this.maxPrice = toCents(market.max_price!);
    this.spread = toCents(args.spread!);
    this.size = Number(args.size);
    this.maxPosition = Number(args["max-position"]);
    this.bids = (market.bids ?? []) as Level[];
    this.offers = (market.offers ?? []) as Level[];
  }

  onBook = (msg: ChannelMessage): void => {
    // Each "book" push is the market's whole book: replace, do not merge.
    if (msg.event === "book" && msg.payload?.market_id === this.market.market_id) {
      this.bids = msg.payload.bids ?? [];
      this.offers = msg.payload.offers ?? [];
    }
  };

  onPositions = (msg: ChannelMessage): void => {
    for (const p of msg.payload?.positions ?? []) {
      if (p.market_id === this.market.market_id) {
        this.position = toQty(p.position);
        }
    }
  };

  onFill = (msg: ChannelMessage): void => {
    const f = msg.payload;
    if (msg.event !== "trade" || f?.market_id !== this.market.market_id || this.seenFills.has(f.id)) return;
    this.seenFills.add(f.id);
    console.log(`[fill]  ${f.action} ${f.filled} @ ${f.price}  (${f.liquidity_action})`);
    // A quote that has filled in full is off the book: forget it, so the next pass quotes that side again.
    for (const [side, q] of this.quotes) {
      if (q.id !== f.order_id) continue;
      q.filled += toQty(f.filled);
      if (q.filled >= this.size) this.quotes.delete(side);
    }
  };

  mine(side: Side): Map<number, number> {
    const q = this.quotes.get(side);
    return q ? new Map([[q.price, this.size]]) : new Map();
  }

  /** The prices (in cents) to quote now, per side. A side is left out when it should not be quoted. */
  targets(): Map<Side, number> {
    const out = new Map<Side, number>();
    const bid = best(this.bids, "bid", this.mine("buy"));
    const offer = best(this.offers, "offer", this.mine("sell"));
    if (bid === null || offer === null) return out; // no two-sided book from others: do not guess
    const myBid = Math.max(Math.floor((bid + offer - this.spread) / 2), 1);
    const myOffer = Math.min(Math.ceil((bid + offer + this.spread) / 2), this.maxPrice - 1);
    if (this.position < this.maxPosition && myBid < offer) out.set("buy", myBid);
    if (this.position > -this.maxPosition && myOffer > bid) out.set("sell", myOffer);
    return out;
  }

  async requote(): Promise<void> {
    const want = this.targets();
    const same =
      want.size === this.quotes.size && [...want].every(([side, price]) => this.quotes.get(side)?.price === price);
    if (same) return;
    const show = (side: Side) => (want.has(side) ? toDollars(want.get(side)!) : "-");
    console.log(`[quote] position ${this.position}  bid ${show("buy")}  offer ${show("sell")}`);
    if (this.dryRun) {
      this.quotes = new Map([...want].map(([side, price]) => [side, { id: null, price, filled: 0 }]));
      return;
    }
    const stale = [...this.quotes].filter(([side, q]) => want.get(side) !== q.price);
    if (stale.length) await this.client.cancelOrders(stale.map(([, q]) => q.id!));
    for (const [side] of stale) this.quotes.delete(side);

    const sides = [...want].filter(([side]) => !this.quotes.has(side));
    if (!sides.length) return;
    const orders = sides.map(([side, price]) => ({
      marketId: this.market.market_id!,
      action: side,
      orderType: "limit",
      price: toDollars(price),
      quantity: String(this.size),
      clientOrderId: `quoter-${randomUUID()}`,
      fillMode: "post_only" as const, // only ever rest on the book; never take
      cancelOnDisconnect: true, // the exchange cancels it if this process dies
      expiration: "good_till_start", // never left resting into the live event
    }));
    const results = await this.client.placeOrders(orders);
    results.forEach((r, i) => {
      const [side, price] = sides[i];
      if (r.ok && r.order && !["cancelled", "rejected"].includes(r.order.status ?? "")) {
        this.quotes.set(side, { id: r.order.id!, price, filled: 0 });
      } else {
        console.log(`[quote] ${side} @ ${toDollars(price)} not placed: ${JSON.stringify(r.errors ?? r.order?.status)}`);
      }
    });
  }

  async cancelAll(): Promise<void> {
    const ids = [...this.quotes.values()].map((q) => q.id).filter((id): id is string => !!id);
    this.quotes.clear();
    if (!ids.length) return;
    for (const c of await this.client.cancelOrders(ids)) console.log(`[exit]  cancelled ${c.order_id}: ${c.status}`);
  }
}

async function pickMarket(client: STX, marketId?: string): Promise<Market | null> {
  if (marketId) return client.market(marketId);
  const page = await client.markets({ status: "open", trading: true, sortBy: "event_start", sortDirection: "asc", limit: 100 });
  return page.items.find((m) => m.event_status === "scheduled" && m.bids?.length && m.offers?.length) ?? null;
}

async function main(): Promise<number> {
  const client = new STX({
    ...(args.profile ? { profile: args.profile } : {}),
    ...(args.host ? { host: args.host } : { region: args.region, env: args.env }),
  });
  checkExchange(client.baseUrl, args["allow-prod"]!);

  const me = await client.me();
  if (me.scope !== "read_write" && !args["dry-run"]) {
    console.error("This key is read_only. Create a Read/Write key, or run with --dry-run.");
    return 1;
  }

  const market = await pickMarket(client, args.market);
  if (!market) {
    console.log("No open market with bids and offers right now. Pass --market <id> to choose one.");
    return 0;
  }
  if (market.status !== "open" || !market.trading) {
    console.error(`Market ${market.market_id} is ${market.status} and not trading.`);
    return 1;
  }
  console.log(`Exchange: ${new URL(client.baseUrl).hostname}`);
  console.log(`Market:   ${market.event_title}: ${market.question ?? market.title}`);
  console.log(`          ${market.market_id}  (a winning contract pays ${market.max_price})`);

  const quoter = new Quoter(client, market, args["dry-run"]!);
  let stop = false;
  process.on("SIGINT", () => (stop = true));
  process.on("SIGTERM", () => (stop = true));
  const seconds = Number(args.seconds);
  const deadline = seconds > 0 ? Date.now() + seconds * 1000 : null;
  const ids = [market.market_id!];

  const ws = await client.websocket().connect();
  try {
    // Arm cancel-on-disconnect: the SDK pings for you; if pings stop, the exchange cancels.
    await ws.orders({ marketIds: ids, cancelOnDisconnect: true, pingTimeout: 5000 });
    await ws.orderbook(ids, { onMessage: quoter.onBook });
    const positions = await ws.positions({ marketIds: ids, onMessage: quoter.onPositions });
    const snap = await positions.waitSnapshot(10_000);
    for (const p of snap.all_positions?.positions ?? []) {
      if (p.market_id === market.market_id) quoter.position = toQty(p.position);
    }
    await ws.fills({ marketIds: ids, onMessage: quoter.onFill });

    while (!stop && (deadline === null || Date.now() < deadline)) {
      // requote() is a no-op when the prices it wants are the ones already resting.
      try {
        await quoter.requote();
      } catch (err) {
        if (!(err instanceof STXAPIException)) throw err;
        console.error(`[quote] refused (${err.statusCode}): ${err.message}`);
      }
      await new Promise((r) => setTimeout(r, REQUOTE_EVERY_MS));
    }
  } finally {
    if (!args["dry-run"]) await quoter.cancelAll();
    await ws.close();
  }
  console.log(`Done. Position ${quoter.position}, fills seen ${quoter.seenFills.size}.`);
  return 0;
}

process.exitCode = await main();
```
