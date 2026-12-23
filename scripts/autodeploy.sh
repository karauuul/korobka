#!/bin/sh
# Автодеплой (docs/deploy.md): systemd-таймер на VPS раз на 2 хв. Новий коміт у origin/main із зеленим CI їде на прод
# тим самим deploy.sh з окремого клону, тож робоча копія T3 у /root/projects/korobka не чіпається.
set -e
SRC=${SRC:-/root/korobka-src}
REPO=${REPO:-karauuul/korobka}
exec 9>/run/korobka-autodeploy.lock
flock -n 9 || exit 0
[ -d "$SRC/.git" ] || git clone -q "https://github.com/$REPO.git" "$SRC"
cd "$SRC"
git fetch -q origin main
SHA=$(git rev-parse origin/main)
SHORT=$(git rev-parse --short origin/main)
LIVE=$(curl -fsS https://korobka.katr.net/healthz | sed -n 's/.*"build":"\([^"]*\)".*/\1/p')
DONE=.git/deployed
[ "$LIVE" = "$SHORT" ] && { echo "$SHA" > "$DONE"; exit 0; }
# Цей коміт уже був на проді, а живе інше: відкотили чи зупинили руками. Чекаємо нового коміту в main
[ "$(cat "$DONE" 2>/dev/null)" = "$SHA" ] && exit 0
# Зелений CI цього коміту, одне з двох.
# 1. Статус local/test від scripts/ci-local.sh (перевірка на VPS, Actions без хвилин з 07.12): на самому коміті або на
#    другій батьківській мерджа з тим самим деревом.
# 2. Джоб test з ci.yml серед check runs зелений, решта завершені й не впали.
# Поки нічого з цього немає або щось біжить, чекаємо наступного тіку
local_ok() { [ "$(gh api "repos/$REPO/commits/$1/status" --jq '[.statuses[] | select(.context == "local/test" and .state == "success")] | length')" -gt 0 ]; }
P2=$(git rev-parse -q --verify "$SHA^2" || true)
if local_ok "$SHA" || { [ -n "$P2" ] && [ "$(git rev-parse "$SHA^{tree}")" = "$(git rev-parse "$P2^{tree}")" ] && local_ok "$P2"; }; then
  echo "CI $SHORT: local/test зелений"
else
  CHECKS=$(gh api "repos/$REPO/commits/$SHA/check-runs" --jq '.check_runs')
  [ "$(echo "$CHECKS" | jq -r '[.[] | select(.name == "test" and .conclusion == "success")] | length')" -gt 0 ] || exit 0
  RUNS=$(echo "$CHECKS" | jq -r '[.[] | .status + ":" + (.conclusion // "")] | join(" ")')
  for r in $RUNS; do
    case "$r" in completed:success|completed:skipped|completed:neutral) ;; completed:*) echo "CI $SHORT: $r, не деплоїмо"; exit 0 ;; *) exit 0 ;; esac
  done
fi
git checkout -q --detach "$SHA"
echo "деплой $SHORT (було $LIVE)"
sh deploy.sh
