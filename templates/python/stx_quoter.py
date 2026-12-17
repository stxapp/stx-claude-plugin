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
