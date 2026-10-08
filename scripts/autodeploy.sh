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
[ "$LIVE" = "$SHORT" ] && exit 0
# CI цього коміту: джоб test з ci.yml мусить бути серед check runs і зелений, решта завершені й не впали;
# поки щось біжить або test ще не з’явився, чекаємо наступного тіку
CHECKS=$(gh api "repos/$REPO/commits/$SHA/check-runs" --jq '.check_runs')
[ "$(echo "$CHECKS" | jq -r '[.[] | select(.name == "test" and .conclusion == "success")] | length')" -gt 0 ] || exit 0
RUNS=$(echo "$CHECKS" | jq -r '[.[] | .status + ":" + (.conclusion // "")] | join(" ")')
for r in $RUNS; do
  case "$r" in completed:success|completed:skipped|completed:neutral) ;; completed:*) echo "CI $SHORT: $r, не деплоїмо"; exit 0 ;; *) exit 0 ;; esac
done
git checkout -q --detach "$SHA"
echo "деплой $SHORT (було $LIVE)"
sh deploy.sh
