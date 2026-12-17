#!/bin/sh
# Checks scripts/guard-prod.sh: which shell commands it blocks (exit 2) and which it lets through (exit 0).
# Run: sh tests/guard-prod.test.sh
cd "$(dirname "$0")/.." || exit 1
failed=0
case_() {
  expected=$1; command=$2
  printf '{"tool_name":"Bash","tool_input":{"command":"%s"}}' "$command" | sh scripts/guard-prod.sh >/dev/null 2>&1
  actual=$?
  if [ "$actual" = "$expected" ]; then echo "ok   $expected  $command"; else echo "FAIL $actual (want $expected)  $command"; failed=1; fi
}
case_ 0 'python stx_quoter.py --profile demo'
case_ 0 'npx tsx stx_quoter.ts --dry-run'
case_ 2 'python stx_quoter.py --env production'
case_ 2 'python stx_quoter.py --env=prod'
case_ 0 'python stx_quoter.py --env production --allow-prod'
case_ 2 'npx tsx stx_quoter.ts --host https://api.example.com'
case_ 0 'npx tsx stx_quoter.ts --host=http://localhost:4000'
case_ 0 'npx tsx stx_quoter.ts --host https://demo.stxapp.ca'
case_ 2 'STX_ENV=production python app.py'
case_ 2 'STX_ENV=live node app.js'
case_ 2 'export STX_ENV=prod'
case_ 0 'STX_ENV=demo python app.py'
case_ 0 'STX_ALLOW_PROD=1 STX_ENV=production python app.py'
case_ 2 'STX_HOST=https://api.on.stxapp.ca python app.py'
case_ 2 'STX_BASE_URL=https://api.example.com python app.py'
case_ 0 'STX_HOST=https://demo.stxapp.io python app.py'
case_ 0 'npm run deploy -- --env production'
case_ 0 'ls -la'
exit $failed
