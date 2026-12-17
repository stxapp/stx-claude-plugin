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
