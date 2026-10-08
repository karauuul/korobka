#!/bin/sh
set -e
cd /root/korobka
git pull --ff-only
BUILD_ID=$(git rev-parse --short HEAD) docker compose up -d --build
docker image prune -f
docker builder prune -f --filter until=72h
for i in $(seq 1 30); do curl -fsS https://korobka.katr.net/healthz && exit 0; sleep 1; done; exit 1
