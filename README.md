# STX Prediction Platform plugin for Claude: repository

[![Live](https://github.com/stxapp/stx-claude-plugin/actions/workflows/live.yml/badge.svg)](https://github.com/stxapp/stx-claude-plugin/actions/workflows/live.yml) [![CI](https://github.com/stxapp/stx-claude-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/stxapp/stx-claude-plugin/actions/workflows/ci.yml)

The plugin itself is in [`plugin/`](plugin/): read [plugin/README.md](plugin/README.md) for what it does, how to install it and what data it uses. It brings the [STX Prediction Platform](https://stxapp.io) into Claude: read-only market data, prices explained as implied chances, help building on the STX API with the official SDKs, and a quoting bot starter for the STX demo exchange. Published by SportsX LLC.

Install in Claude Code:

```text
/plugin marketplace add stxapp/stx-claude-plugin
/plugin install stx@stxapp
```

## Layout

| Path | What |
| --- | --- |
| `plugin/` | The plugin: manifest and icon, the `stx_us` MCP server (`.mcp.json`), skills, commands and the bot starter agent. Nothing else goes in it. |
| `.claude-plugin/marketplace.json` | The `stxapp` marketplace, listing the plugin at `./plugin`. |
| `.github/` | CI and the daily Live check, and their scripts. |

## Development

- [CI](.github/workflows/ci.yml): `claude plugin validate plugin --profile directory --strict`, Markdown lint, link check, and the bot templates: [`.github/scripts/extract-templates.mjs`](.github/scripts/extract-templates.mjs) writes the Python and TypeScript code blocks from the agent into a temporary folder, installs the pinned SDKs there and compiles them.
- [Live](.github/workflows/live.yml), daily: [`.github/scripts/live-check.mjs`](.github/scripts/live-check.mjs) checks that the server in `plugin/.mcp.json` still offers the four read-only, titled tools the skills and commands use, and that the URL carries `?src=claude-plugin`. Its own calls use `?src=internal-test`, so they are not counted as plugin use.

Run locally from the repository root: `node .github/scripts/live-check.mjs` and `node .github/scripts/extract-templates.mjs /tmp/stx-templates`.

## License

MIT. See [LICENSE](LICENSE).
