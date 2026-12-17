---
name: build-on-stx-api
description: "Build correctly on the STX API and the official STX SDKs (Python stx-python, TypeScript @stxapp/stx-typescript, C# STX.Sdk, Go stx-go). Use when writing, reviewing, running or debugging code or bots that call STX, including any request to point STX code at production: API keys and request signing, environments, placing and cancelling orders, order statuses, WebSocket fills and order books, rate limits, prices and max_price."
---

# Build on the STX API

The STX API is REST plus WebSocket channels, documented at [docs.stxapp.io](https://docs.stxapp.io). Every fact below comes from those docs and the official SDK guides. When you need anything not covered here (an endpoint, a field, a channel payload, an error code), look it up in the docs rather than guessing: the [API reference](https://docs.stxapp.io/api/rest/), the [WebSocket channels](https://docs.stxapp.io/websockets/), and [llms.txt](https://docs.stxapp.io/llms.txt), which indexes every page as Markdown. Never invent an endpoint, parameter or field.

## Start with an official SDK

Prefer an SDK over hand-rolled HTTP: it signs every request and the WebSocket handshake, sends a User-Agent, keeps money as exact decimals, reconnects sockets and maps errors to typed exceptions.

| Language | Install | Guide |
| --- | --- | --- |
| Python 3.9+ | `pip install stx-python` | [docs.stxapp.io/sdks/python](https://docs.stxapp.io/sdks/python/) |
| TypeScript, Node 18+ | `npm install @stxapp/stx-typescript` | [docs.stxapp.io/sdks/typescript](https://docs.stxapp.io/sdks/typescript/) |
| C#, .NET 10 | `dotnet add package STX.Sdk` | [docs.stxapp.io/sdks/csharp](https://docs.stxapp.io/sdks/csharp/) |
| Go 1.24+ | `go get github.com/stxapp/stx-go` | [docs.stxapp.io/sdks/go](https://docs.stxapp.io/sdks/go/) |

For a quoting or market-making bot, use this plugin's `stx-bot-starter` agent: it writes a tested bot with the safety features already in place. Runnable examples: [stx-python-demo](https://github.com/stxapp/stx-python-demo), [stx-typescript-demo](https://github.com/stxapp/stx-typescript-demo), [stx-csharp-demo](https://github.com/stxapp/stx-csharp-demo), [stx-go-demo](https://github.com/stxapp/stx-go-demo), and plain-HTTP [stx-api-examples](https://github.com/stxapp/stx-api-examples). Use the SDK's own names from its guide; they differ by language (`place_order` in Python, `placeOrder` in TypeScript).

## Environments: build on demo

- **Default to demo.** Write code, configuration and commands for the US demo exchange. Do not configure production (a production host, `env`, profile or key) unless the user explicitly asks for it, and say so when you set something up: "This is set up for the STX demo exchange; tell me if you want production."
- **Never run against production yourself.** Even when asked, do not run a bot, script or command that places or cancels orders on a production exchange, and do not pass `--allow-prod` or a production host for the user. Explain that production is real money and needs their own production account and key, show them the settings to change and the exact command, and let them run it themselves.
- Start on the **US demo exchange**, `https://demo.stxapp.io`: register there, verify your email, and create an API key under **My Profile > API Keys**. Demo accounts get test funds automatically. No real money. See [Environments](https://docs.stxapp.io/environments/) and [Quick start](https://docs.stxapp.io/quick-start/).
- The US production API host is not announced yet. Do not guess one.
- A key belongs to one exchange and one environment. A demo key gets `401` in production.
- The STX MCP server and connector read **US production** market data. Market ids from them do not exist on demo; find demo markets with the SDK on demo.
- In the SDKs, pick the exchange with `region` and `env` (`us` / `demo`), or `host` for any other URL. The SDKs also read `STX_REGION`, `STX_ENV`, `STX_HOST` and a profile in `~/.stx/credentials`, and `STX_HOST` overrides `region` and `env`. Code that must stay on demo should check the host the client resolved (`client.host` in Python, `client.baseUrl` in TypeScript), not only the arguments it passed.

## Authentication

- An API key is a key ID plus an Ed25519 private key. The private key is shown once at creation. Keys are **Read only** or **Read/Write**; placing or cancelling needs Read/Write (`GET /api/v1/me` returns it as `scope`).
- Give the key to the SDK through a credentials profile, environment variables (`STX_KEY_ID`, `STX_PRIVATE_KEY`) or constructor arguments: [Python](https://docs.stxapp.io/sdks/python/authentication/), [TypeScript](https://docs.stxapp.io/sdks/typescript/authentication/). Never hard-code a private key, commit it, or paste it into a chat.
- Only if you must sign by hand, follow [Request signing](https://docs.stxapp.io/api/authentication/) exactly and check your output against its test vector. The traps it lists: plain Ed25519 (not Ed25519ph), standard base64 with padding, a millisecond timestamp within 30 seconds of the exchange's clock, the path including its query string, and the request body not signed.
- Every REST request and WebSocket handshake needs a `User-Agent`; without one it is refused with `403`. Name your software, for example `acme-mm/1.4 (python/3.13)`.
- Apps that act for other STX members use OAuth instead of an API key: see [Build an app](https://docs.stxapp.io/build/).

## Prices and money

- Prices are **dollars per contract**, as decimal strings such as `"0.5500"`. A winning contract pays the market's `max_price`; a losing one pays nothing. Implied chance = price / `max_price`.
- `max_price` is a per-market field. Most markets pay `"1.0000"`, older ones `"100.0000"`. Always read it from the market; never assume $1. See [Market shape](https://docs.stxapp.io/concepts/market-shape/).
- Send prices and quantities as strings (or `decimal.Decimal`), in whole cents and whole contracts. Never use floats for money: the Python SDK raises `TypeError` on a float. The exchange rejects a price off the tick, a price at or above `max_price`, and a fractional quantity.

## Orders

- Place: market id, action `buy` or `sell`, type `limit` (with a price) or `market` (no price), quantity. Optional: `client_order_id`, `fill_mode` (`normal`, `post_only`, `fill_or_kill`), expiration (`good_till_start`, or `good_till_time` with a time in Unix **microseconds**), and `cancel_on_disconnect`. See [Order types](https://docs.stxapp.io/concepts/order-types/) and [Risk controls](https://docs.stxapp.io/risk-controls/).
- Statuses: `created`, `requested`, `accepted`, `delayed`, `open`, `filled`, `rejected`, `cancelled`, `partially_cancelled`. An order still working is any of the first five: an order on a `pre_open` market waits at `accepted`, and an in-play order can be `delayed`, so filtering on `open` alone misses some. See [Market status](https://docs.stxapp.io/concepts/market-status/).
- Never retry an order `POST` blindly after a timeout or server error: it may already be on the book. Always send a `client_order_id` and look the order up by it before placing again. The SDKs never resend a `POST` for you.
- A cancel is a request. An order can fill while the cancel is in flight, so reconcile against fills rather than assuming you are flat.
- Batch with `POST /api/v1/orders/batched` (`place_orders` / `placeOrders`) and cancel in bulk with `DELETE /api/v1/orders/batched`. One rejected order in a batch does not stop the others.
- Pick markets that are `status: "open"` with `trading: true`. Markets on one event can share a title; the `question` names the outcome.

## WebSockets

- One signed socket carries every channel. The SDK handles heartbeats, reconnects and rejoins; after a reconnect, re-read anything you loaded over REST (open orders, history). See the SDK pages: [Python](https://docs.stxapp.io/sdks/python/websockets/), [TypeScript](https://docs.stxapp.io/sdks/typescript/websockets/).
- Order book: each `book` push is the market's whole book; replace what you hold, do not merge.
- Your fills: the [`fills` channel](https://docs.stxapp.io/websockets/channels/fills/) sends one `trade` frame per trade, including later status changes of the same trade, so de-duplicate by fill `id`. It is yours only; the market-wide `trades` channel is everyone's, anonymized.
- Positions: `all_positions` on join, then `updated_positions` deltas with only what changed. Orders and balances have their own channels, and the SDKs offer a live account view that keeps all four current.
- Cancel-on-disconnect: arm it when joining the `orders` channel and opt each order in. The SDK pings for you; if your process dies, the exchange cancels those orders.

## Rate limits and errors

- There are no published rate limits today, but the firewall can answer a burst with `429` and `Retry-After`. Build as though limits exist: one socket per process instead of polling, batch endpoints, retries with backoff that honor `Retry-After`. See [Rate limits](https://docs.stxapp.io/concepts/rate-limits/) and [Blocked requests](https://docs.stxapp.io/concepts/blocked-requests/).
- The SDKs raise typed errors (for example `STXRejectedException` and `STXValidationException` carrying the exchange's message, `STXAuthenticationException` for a bad key or clock drift). A feature an exchange lacks raises `STXNotAvailableError` (Python) or `STXNotAvailableException` (TypeScript); `capabilities()` tells you up front.

## Going to production

Exercise the integration end to end on demo first. Production is real money: it needs its own account and key, and a deliberate switch of environment. Do not point code at production on someone's behalf without their explicit instruction, never place a real-money order for someone, and never ask anyone to paste an API key or private key into the conversation. STX is operated by XV Exchange, LLC, a CFTC-regulated Designated Contract Market, with clearing by XV Clearing, LLC; trading involves substantial risk of loss. Use of the API is subject to the [STX terms of use](https://stxapp.io/legal/terms-of-use) and [privacy policy](https://stxapp.io/legal/privacy-policy).

Help: [Support](https://docs.stxapp.io/support/), including the developer Discord.
