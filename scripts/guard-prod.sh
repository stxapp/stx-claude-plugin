#!/bin/sh
# PreToolUse guard for the Bash tool.
#
# Blocks a shell command that points an STX SDK or the STX quoting bot at an exchange
# that is not a demo, unless the command itself carries --allow-prod or STX_ALLOW_PROD=1.
# It looks for:
#   STX_ENV=prod / production / live
#   STX_HOST=... or STX_BASE_URL=... naming a host other than demo.stxapp.io, demo.stxapp.ca or localhost
#   stx_quoter run with --env production or a --host other than those
# Anything else passes untouched. Reads the hook input (JSON) on stdin and sends nothing anywhere.
# Exit 0 lets the command run; exit 2 blocks it, and the message on stderr goes back to Claude.
exec awk '
{ text = text $0 " " }
END {
  if (text ~ /--allow-prod/ || text ~ /STX_ALLOW_PROD=1/) exit 0
  reason = ""
  if (text ~ /STX_ENV=[^a-zA-Z ]*(prod|live)/) reason = "STX_ENV selects a production exchange"
  rest = text
  while (match(rest, /STX_(HOST|BASE_URL)=[^ ;&|]+/)) {
    value = substr(rest, RSTART, RLENGTH)
    if (value !~ /demo\.stxapp\.(io|ca)|localhost|127\.0\.0\.1/) reason = "STX_HOST names an exchange that is not a demo"
    rest = substr(rest, RSTART + RLENGTH)
  }
  if (text ~ /stx_quoter/) {
    if (text ~ /--env[= ]+[^a-zA-Z ]*(prod|live)/) reason = "the bot is asked to run on production"
    rest = text
    while (match(rest, /--host[= ]+[^ ;&|]+/)) {
      value = substr(rest, RSTART, RLENGTH)
      if (value !~ /demo\.stxapp\.(io|ca)|localhost|127\.0\.0\.1/) reason = "the bot is pointed at a host that is not a demo"
      rest = substr(rest, RSTART + RLENGTH)
    }
  }
  if (reason == "") exit 0
  print "Blocked by the STX plugin: " reason ", where orders use real money." > "/dev/stderr"
  print "Run it on the demo exchange (demo.stxapp.io) instead. Do not add --allow-prod on your own: the user has to ask for production and that flag explicitly." > "/dev/stderr"
  exit 2
}'
