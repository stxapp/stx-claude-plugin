// Writes the bot templates embedded in the stx-bot-starter agent (its "Python template" and
// "TypeScript template" code blocks) into a folder, as the agent writes them into a user's project,
// so CI can install and compile them. Run: node .github/scripts/extract-templates.mjs <folder>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
if (!out) {
  console.error("usage: node .github/scripts/extract-templates.mjs <folder>");
  process.exit(2);
}
const agent = readFileSync("plugin/agents/stx-bot-starter.md", "utf8");
const block = (heading, lang) => {
  const re = new RegExp(`## ${heading}\\n\\n\`\`\`${lang}\\n([\\s\\S]*?)\\n\`\`\`\\n`);
  const m = agent.match(re);
  if (!m) throw new Error(`no ${lang} block under "## ${heading}"`);
  return m[1] + "\n";
};
mkdirSync(join(out, "python"), { recursive: true });
mkdirSync(join(out, "typescript"), { recursive: true });
writeFileSync(join(out, "python", "stx_quoter.py"), block("Python template", "python"));
writeFileSync(join(out, "typescript", "stx_quoter.ts"), block("TypeScript template", "typescript"));
console.log(`wrote ${out}/python/stx_quoter.py and ${out}/typescript/stx_quoter.ts`);
