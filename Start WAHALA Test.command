#!/bin/bash
# Double-click on a Mac: starts the private multiplayer test and opens the Control Centre. Keep this window open while you test.
# (Needs Docker Desktop running and cloudflared installed; see docs/ops/CONTROL_CENTRE.md. Free tools only.)
cd "$(dirname "$0")" || exit 1
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js (npm) is not installed. Install it from https://nodejs.org, then double-click this file again."
  read -r -p "Press Return to close. " _
  exit 1
fi
npm run beta:tunnel
status=$?
echo
read -r -p "The test has stopped. Press Return to close this window. " _
exit $status
