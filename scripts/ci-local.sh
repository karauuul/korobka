#!/bin/sh
# Перевірка на VPS замість GitHub Actions (хвилини Actions приватного репо скінчились 07.12, docs/decisions-log.md):
# npm run check і npm run e2e на коміті в окремому клоні, під тим самим локом e2e, що й агенти; результат іде статусом
# local/test на коміт, і autodeploy.sh вважає його зеленим CI так само, як джоб test з ci.yml.
#   sh scripts/ci-local.sh <sha|гілка|pr/N>
# Мердж-коміт, чиє дерево збігається з уже зеленою другою батьківською, отримує статус без прогону (як same у ci.yml).
set -e
REPO=${REPO:-karauuul/korobka}
CI=${CI_DIR:-/root/korobka-ci}
LOGS=${CI_LOGS:-/root/korobka-notes/ci-local}
LOCK=${E2E_LOCK:-/root/korobka-notes/agents/e2e.lock}
REF=${1:?потрібен коміт: sha, гілка або pr/N}

[ -d "$CI/.git" ] || git clone -q "https://github.com/$REPO.git" "$CI"
cd "$CI"
git fetch -q origin '+refs/heads/*:refs/remotes/origin/*' '+refs/pull/*/head:refs/remotes/origin/pr/*'
SHA=$(git rev-parse --verify -q "origin/$REF^{commit}" || git rev-parse --verify "$REF^{commit}")
SHORT=$(git rev-parse --short "$SHA")

status() { gh api -X POST "repos/$REPO/statuses/$SHA" -f state="$1" -f context=local/test -f description="$2" >/dev/null; }
green() { # статус local/test success або джоб test з ci.yml success
  [ "$(gh api "repos/$REPO/commits/$1/status" --jq '[.statuses[] | select(.context == "local/test" and .state == "success")] | length')" -gt 0 ] ||
    [ "$(gh api "repos/$REPO/commits/$1/check-runs" --jq '[.check_runs[] | select(.name == "test" and .conclusion == "success")] | length')" -gt 0 ]
}

P2=$(git rev-parse -q --verify "$SHA^2" || true)
if [ -n "$P2" ] && [ "$(git rev-parse "$SHA^{tree}")" = "$(git rev-parse "$P2^{tree}")" ] && green "$P2"; then
  status success "дерево $(git rev-parse --short "$P2") уже зелене"
  echo "$SHORT: дерево $P2 уже зелене"
  exit 0
fi

mkdir -p "$LOGS"
LOG="$LOGS/$SHORT.log"
status pending 'чекає локу e2e'
exec 9>"$LOCK"
flock 9
status pending 'check і e2e'
git checkout -q --detach "$SHA"
git clean -qfdx
START=$(date +%s)
if { npm ci --no-audit --no-fund && npm run check && E2E_PORT=${E2E_PORT:-3198} npm run e2e; } >"$LOG" 2>&1; then
  M=$(( ($(date +%s) - START) / 60 ))
  status success "check і e2e зелені за $M хв"
  echo "$SHORT: зелено за $M хв"
else
  status failure "впало, лог $LOG"
  tail -40 "$LOG"
  echo "$SHORT: впало, лог $LOG"
  exit 1
fi
