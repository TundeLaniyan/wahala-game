#!/usr/bin/env bash
# Run on YOUR computer (not the server): copies the server's database backups (and, with --state, the secrets folder) to a local folder.
# A backup that lives only on the machine it protects is not a backup. Needs ssh access and rsync.
#   ops/hosted/pull-backups.sh you@beta.yourdomain.com [--dest ~/wahala-backups] [--remote-dir wahala-game/ops/hosted/state] [--state]
set -euo pipefail
HOST="${1:-}"; [ -n "$HOST" ] && [ "${HOST#-}" = "$HOST" ] || { sed -n 2,5p "$0"; exit 2; }; shift
DEST="$HOME/wahala-backups"; RDIR="wahala-game/ops/hosted/state"; WITH_STATE=0
while [ $# -gt 0 ]; do case "$1" in --dest) DEST="$2"; shift 2;; --remote-dir) RDIR="$2"; shift 2;; --state) WITH_STATE=1; shift;; *) echo "unknown option $1" >&2; exit 2;; esac; done
umask 077; mkdir -p "$DEST/backups"
rsync -a --chmod=D700,F600 "$HOST:$RDIR/backups/" "$DEST/backups/"
echo "database backups: $(ls "$DEST/backups" | wc -l) file(s) in $DEST/backups (newest: $(ls -t "$DEST/backups" | head -n 1))"
if [ $WITH_STATE -eq 1 ]; then
  mkdir -p "$DEST/secrets"; rsync -a --chmod=D700,F600 "$HOST:$RDIR/secrets/" "$DEST/secrets/"
  echo "secrets copied to $DEST/secrets: keep that folder private (disk-encrypted, never in a repository or a chat)"
fi
