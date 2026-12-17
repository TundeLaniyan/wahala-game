#!/bin/bash
# Double-click on a Mac: the same private multiplayer test as "Start WAHALA Test.command", with Career XP and public quick play
# switched ON for this one supervised run. Normal starts never enable it. Procedure: docs/CAREER_STAGE_B.md section 8.
cd "$(dirname "$0")" || exit 1
for dir in /opt/homebrew/bin /usr/local/bin /Applications/Docker.app/Contents/Resources/bin; do
  [ -d "$dir" ] && case ":$PATH:" in *":$dir:"*) ;; *) PATH="$dir:$PATH" ;; esac
done
export PATH
if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js (npm) is not installed. Install it from https://nodejs.org, then double-click this file again."
  read -r -p "Press Return to close. " _
  exit 1
fi
npm run beta:tunnel -- --hide-credentials --career-xp-test
status=$?
echo
read -r -p "The test has stopped. Press Return to close this window. " _
exit $status
