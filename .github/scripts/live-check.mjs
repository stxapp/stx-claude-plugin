// Calls the STX market data server the plugin points at and checks that it still offers what the
// plugin's skills and commands use: the four read-only tools, each with a title and readOnlyHint,
// and a list_markets call that answers. It connects with ?src=internal-test so its calls are not counted
// as plugin use. Run: node .github/scripts/live-check.mjs
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const TOOLS = ["search_events", "list_markets", "get_market", "get_orderbook"];
const servers = JSON.parse(readFileSync("plugin/.mcp.json", "utf8")).mcpServers;
const configured = new URL(servers.stx_us.url);
// The check's own calls are tagged as a test, not as the plugin.
const target = new URL(process.env.MCP_URL ?? configured);
target.searchParams.set("src", "internal-test");
const url = target.toString();
const headers = {
  "Content-Type": "application/json",
  Accept: "application/json, text/event-stream",
  "User-Agent": "stx-claude-plugin-live-check/1.0",
};
let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
};

async function rpc(method, params, session) {
  const res = await fetch(url, {
    method: "POST",
    headers: session ? { ...headers, "mcp-session-id": session } : headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`${method}: HTTP ${res.status}`);
  const text = await res.text();
  const data = text.trim().startsWith("{") ? text : text.split("\n").find((l) => l.startsWith("data: "))?.slice(6);
  return { body: JSON.parse(data), session: res.headers.get("mcp-session-id") ?? session };
}

check(configured.searchParams.get("src") === "claude-plugin", `plugin/.mcp.json URL ${configured} carries ?src=claude-plugin`);

const init = await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "stx-claude-plugin-live-check", version: "1.0" },
});
check(!!init.body.result?.serverInfo, `initialize ${url}: ${JSON.stringify(init.body.result?.serverInfo)}`);
const session = init.session;
await fetch(url, {
  method: "POST",
  headers: session ? { ...headers, "mcp-session-id": session } : headers,
  body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
});

const tools = (await rpc("tools/list", {}, session)).body.result?.tools ?? [];
for (const name of TOOLS) {
  const t = tools.find((x) => x.name === name);
  check(!!t, `tool ${name} exists`);
  if (!t) continue;
  check(!!(t.title || t.annotations?.title), `tool ${name} has a title`);
  check(t.annotations?.readOnlyHint === true, `tool ${name} is readOnlyHint`);
}
const extra = tools.map((t) => t.name).filter((n) => !TOOLS.includes(n));
check(extra.length === 0, `no other tools (found: ${extra.join(", ") || "none"})`);

// Every tool name the skills and commands mention must exist on the server.
const docs = [
  ...readdirSync("plugin/skills").map((d) => join("plugin/skills", d, "SKILL.md")),
  ...readdirSync("plugin/commands").map((f) => join("plugin/commands", f)),
];
for (const file of docs) {
  const named = new Set([...readFileSync(file, "utf8").matchAll(/`((?:list|get|search)_[a-z_]+)`/g)].map((m) => m[1]));
  for (const name of named) check(tools.some((t) => t.name === name), `${file} names ${name}`);
}

const call = (await rpc("tools/call", { name: "list_markets", arguments: { status: ["open"], limit: 5 } }, session)).body.result;
const payload = call && !call.isError ? JSON.parse(call.content?.[0]?.text ?? "{}") : null;
check(Array.isArray(payload?.markets), `list_markets answers (${payload?.markets?.length ?? "error"} open markets on this page)`);
for (const m of payload?.markets ?? []) check(/^\d+\.\d{4}$/.test(m.max_price ?? ""), `market ${m.market_id} has max_price ${m.max_price}`);

if (failures) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}
console.log("all checks passed");
