#!/bin/sh
# Деплой з ПК (docs/deploy.md): HEAD без agent/ іде tar-ом на VPS, образ збирається там. Один ssh-виклик.
set -e
cd "$(dirname "$0")"
VPS=${VPS:-root@100.80.115.57}
BUILD_ID=$(git rev-parse --short HEAD)
git archive HEAD -- . ':(exclude)agent' | ssh -F none -o BatchMode=yes "$VPS" "set -e
cd /root/korobka
find . -mindepth 1 -maxdepth 1 ! -name data ! -name .env -exec rm -rf {} +
tar xf -
BUILD_ID=$BUILD_ID docker compose up -d --build
docker image prune -f
docker builder prune -f --filter until=72h"
for i in $(seq 1 30); do
  curl -fsS https://korobka.katr.net/healthz | grep -q "\"build\":\"$BUILD_ID\"" && echo "live: $BUILD_ID" && exit 0
  sleep 1
done
echo "healthz: build $BUILD_ID не live" >&2; exit 1
