#!/bin/bash
# Double-click on a Mac: starts the private multiplayer test and opens the Control Centre. Keep this window open while you test.
# Setup, the first-run steps and how to stop: docs/ops/MAC_FIRST_TEST.md (Docker Desktop, Node 22, cloudflared, `npm ci`; free tools only).
cd "$(dirname "$0")" || exit 1
# A window opened by double-click can start with a short PATH (no Homebrew, no Docker Desktop tools): add the usual places.
for dir in /opt/homebrew/bin /usr/local/bin /Applications/Docker.app/Contents/Resources/bin; do
  [ -d "$dir" ] && case ":$PATH:" in *":$dir:"*) ;; *) PATH="$dir:$PATH" ;; esac
done
export PATH
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js (npm) is not installed. Install it from https://nodejs.org, then double-click this file again."
  read -r -p "Press Return to close. " _
  exit 1
fi
# --hide-credentials: this window shows no private links, invite codes or Control Centre key (the Control Centre has "Copy invitation").
npm run beta:tunnel -- --hide-credentials
status=$?
echo
read -r -p "The test has stopped. Press Return to close this window. " _
exit $status
