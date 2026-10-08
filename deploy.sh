#!/bin/sh
# Деплой (docs/deploy.md): HEAD без agent/ іде tar-ом у /root/korobka, образ збирається там.
# З ПК це один ssh-виклик на VPS; на самому VPS (клон у T3) те саме виконується локально, без ssh.
set -e
cd "$(dirname "$0")"
VPS=${VPS:-root@100.80.115.57}
BUILD_ID=$(git rev-parse --short HEAD)
REMOTE="set -e
cd /root/korobka
find . -mindepth 1 -maxdepth 1 ! -name data ! -name .env -exec rm -rf {} +
tar xf -
BUILD_ID=$BUILD_ID docker compose up -d --build
docker image prune -f
docker builder prune -f --filter until=72h"
if [ -d /root/korobka ] && [ "$(id -u)" = 0 ] && [ "$(pwd)" != /root/korobka ]; then
  git archive HEAD -- . ':(exclude)agent' | sh -c "$REMOTE"
else
  git archive HEAD -- . ':(exclude)agent' | ssh -F none -o BatchMode=yes "$VPS" "$REMOTE"
fi
for i in $(seq 1 30); do
  curl -fsS https://korobka.katr.net/healthz | grep -q "\"build\":\"$BUILD_ID\"" && echo "live: $BUILD_ID" && exit 0
  sleep 1
done
echo "healthz: build $BUILD_ID не live" >&2; exit 1
