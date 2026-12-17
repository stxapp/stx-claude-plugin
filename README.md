# STX Prediction Platform plugin for Claude

[![Live](https://github.com/stxapp/stx-claude-plugin/actions/workflows/live.yml/badge.svg)](https://github.com/stxapp/stx-claude-plugin/actions/workflows/live.yml) [![CI](https://github.com/stxapp/stx-claude-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/stxapp/stx-claude-plugin/actions/workflows/ci.yml)

Bring the [STX Prediction Platform](https://stxapp.io), operated by XV Exchange, LLC, into Claude. Ask about live markets, order books and how a market settles, get prices explained as implied chances, and build on the STX API with the official SDKs, starting from a working quoting bot on the STX demo exchange.

Market data is read-only and needs no STX account or sign-in. Nothing in this plugin can see an STX account, place an order or move money on your behalf; the bot starter only trades on the demo exchange with test funds, using an API key you create.

## What's inside

| Component | Name | What it does |
| --- | --- | --- |
| MCP server | `stx_us` | Connects Claude to the STX market data server at `https://mcp.stxapp.io/?src=claude-plugin` (US markets, read-only, no sign-in): `search_events`, `list_markets`, `get_market`, `get_orderbook`. The same server as the STX connector in Claude's directory. |
| Skill | `analyze-stx-market` | Reads a market with those tools and explains it: price as an implied chance using the market's `max_price`, spread, depth, recent trades and settlement terms. Never gives investment advice. |
| Skill | `build-on-stx-api` | Helps you write correct code against the STX API: official SDKs, API keys and request signing, environments, the order lifecycle, WebSocket fills and order books, rate limits, and prices in dollars per contract. Links to [docs.stxapp.io](https://docs.stxapp.io) for everything else. |
| Command | `/stx:stx-markets <sport, league or team>` | Lists open markets with best bid, best offer and implied chance. |
| Command | `/stx:stx-book <market>` | Shows one market's order book ladder, spread, recent trades and how it settles. |
| Agent | `stx-bot-starter` | Scaffolds a minimal two-sided quoting bot with the Python or TypeScript SDK, set up for the US demo exchange, and runs it there. |
| Hook | `PreToolUse` on Bash | Blocks a shell command that points an STX SDK or the bot at a production exchange unless the command carries `--allow-prod`. |

Commands carry the plugin's `stx:` prefix. In Claude chat they load as skills that Claude applies when a request fits. Skills and the market data tools work in Claude chat, Cowork and Claude Code. The agent and the hook run in Claude Code and Cowork.

## Install

**Claude (chat and Cowork):** once it is listed, add the STX plugin from the plugin directory under **Customize > Plugins**, then connect its `stx_us` connector on the plugin's page. No sign-in is needed.

**Claude Code:**

```text
/plugin marketplace add stxapp/stx-claude-plugin
/plugin install stx@stxapp
```

Or try it from a clone without installing: `claude --plugin-dir ./stx-claude-plugin`.

Run `/mcp` to check that `plugin:stx:stx_us` is connected. If you have already added the STX connector to Claude, both point at the same server.

## Try it

- "What NBA markets are open on STX tonight?"
- `/stx:stx-markets NHL`
- `/stx:stx-book Will the Indiana Pacers defeat the Portland Trail Blazers?`
- "What does a price of 0.44 mean on that market, and what would 100 contracts cost at the offer?"
- "How do I sign requests to the STX API in Go?"
- "Set up a quoting bot on STX demo in Python" (uses the `stx-bot-starter` agent)

## The quoting bot

The `stx-bot-starter` agent copies a small, tested bot from [`templates/`](templates/) into a new folder, installs the official SDK at a pinned version ([`stx-python`](https://pypi.org/project/stx-python/) or [`@stxapp/stx-typescript`](https://www.npmjs.com/package/@stxapp/stx-typescript)), and helps you add a US demo API key. Create the key yourself at [demo.stxapp.io](https://demo.stxapp.io) under **My Profile > API Keys**; the agent never asks for or reads your private key.

The bot quotes a post-only bid and offer around the midpoint of the rest of the book on one market, with a position limit, cancel-on-disconnect and good-till-start orders, and cancels its quotes when it stops. It is a starting point for developers, not a trading strategy.

It runs on the demo exchange by default. It checks the host its SDK client actually resolved (so `STX_HOST`, `STX_ENV` or a credentials profile cannot move it), and refuses any exchange that is not a demo unless you pass `--allow-prod`. The plugin's hook adds a second check in Claude Code: a Bash command that sets `STX_ENV` to production, sets `STX_HOST` to a non-demo host, or runs the bot with `--env production` or a non-demo `--host` is blocked unless it carries `--allow-prod` or `STX_ALLOW_PROD=1`. Other commands pass untouched.

## Data and network use

- **Market data:** the `stx_us` MCP server sends the tool calls Claude makes (for example a team name or a market id) to `https://mcp.stxapp.io`, which returns public STX market data. No account, key or personal data is sent. The server address carries `?src=claude-plugin` so STX can count how many sessions and tool calls come through this plugin, in aggregate; it identifies no one.
- **Bot starter:** when you ask it to, the agent installs packages from PyPI or npm and runs the bot, which connects to `https://demo.stxapp.io` with the API key you set up in `~/.stx/credentials`.
- **Hook:** runs locally in your shell, reads only the command Claude is about to run, and sends nothing anywhere.
- The plugin collects no analytics and stores nothing outside the bot folder you create.

## Privacy policy

STX's privacy policy covers data handled by STX services, including the market data server: [stxapp.io/legal/privacy-policy](https://stxapp.io/legal/privacy-policy).

## Links

- [stxapp.io](https://stxapp.io)
- [STX API docs](https://docs.stxapp.io) and [quick start](https://docs.stxapp.io/quick-start/)
- [Using STX with AI assistants](https://docs.stxapp.io/mcp/)
- [SDKs](https://docs.stxapp.io/sdks/)
- [Help Center](https://help.stxapp.io/) and [contact](https://help.stxapp.io/contact/)
- [Terms of use](https://stxapp.io/legal/terms-of-use) and [privacy policy](https://stxapp.io/legal/privacy-policy)

## Development

[CI](.github/workflows/ci.yml) validates the plugin, lints the Markdown, checks every link, tests the production guard ([`tests/guard-prod.test.sh`](tests/guard-prod.test.sh)) and compiles both bot templates. [Live](.github/workflows/live.yml) runs daily against `https://mcp.stxapp.io` and checks that the four tools the skills and commands use are still there, read-only and titled, and that `.mcp.json` carries `?src=claude-plugin`. It connects with `?src=internal-test`, so its own calls are not counted as plugin use. Run either locally with `sh tests/guard-prod.test.sh` and `node .github/scripts/live-check.mjs`.

## Regulatory notice

STX is operated by [XV Exchange, LLC](https://xvexchange.com/), a Designated Contract Market regulated by the U.S. Commodity Futures Trading Commission (CFTC). Contracts traded on STX are cleared by [XV Clearing, LLC](https://xvclearing.com/), a CFTC-registered Derivatives Clearing Organization. Trading involves substantial risk of loss and may not be appropriate for everyone. Members risk losing the cost to enter any transaction, including fees. Consider whether trading is appropriate for you in light of your experience and financial resources. Nothing in this plugin is investment advice or a recommendation to trade. Past performance is not indicative of future results.

## License

MIT license. Use of the STX API and exchange is subject to the STX terms of use and privacy policy: United States ([terms of use](https://stxapp.io/legal/terms-of-use.pdf), [privacy policy](https://stxapp.io/legal/privacy-policy.pdf)), Ontario ([terms of use](https://stxapp.ca/legal/terms-of-use.pdf), [privacy policy](https://stxapp.ca/legal/privacy-policy.pdf)).
