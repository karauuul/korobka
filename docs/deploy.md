# Деплой на VPS

Живе на `https://korobka.katr.net` з 08.10.2026. VPS: Hetzner ARM64, публічна адреса `46.225.58.162`, Tailscale `100.80.115.57`. Замінює розділ 3.11 spec v1 там, де вони розходяться.

## Як влаштовано

- **Контейнер** `korobka` (образ `korobka-app`) збирається на VPS з `Dockerfile` (multi-stage, `node:24-alpine`). `restart: unless-stopped`, healthcheck `/healthz`, користувач `node`, rootfs лише для читання. Порт `127.0.0.1:3002`: лише loopback, назовні його не видно.
- **Тека** `/root/korobka`: розпакований `git archive HEAD` без `agent/`, плюс `.env` (600, root) і `data/` (власник uid 1000, у контейнері `/data`). Git-клону на VPS немає.
- **Проксі.** 80 і 443 тримає nginx хоста (NPM на VPS не запущений). Vhost `/etc/nginx/sites-available/korobka` з симлінком у `sites-enabled`, текст нижче. HSTS ставить nginx, решту заголовків (CSP, nosniff, Referrer-Policy) і gzip робить застосунок.
- **Сертифікат**: certbot `dns-cloudflare` з `/root/.secrets/cloudflare-katr.ini`, ecdsa, той самий ACME-акаунт, що й у school. Поновлює `certbot.timer`, nginx перезавантажує `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh`.
- **DNS**: A `korobka.katr.net` → `46.225.58.162`, DNS only (сіра хмарка). Створено через API Cloudflare тим самим токеном.
- **Мережа VPS.** Перша порція відповіді 30 пакетів замість 10 (`InitialCongestionWindow=30`, лише IPv4): `/etc/systemd/network/10-netplan-eth0.network.d/initcwnd.conf`, діє на всі сайти VPS. На живій головній усі файли доїжджають за 110–126 мс після HTML замість 178, перший кадр за 151–154 замість 209 (медіани 12–15 холодних відкриттів, 2026-12-23). Перевірити: `ip route show default`. Прибрати: видалити файл і `networkctl reload`.
- **IP клієнта.** nginx шле `X-Real-IP`, а застосунок вірить йому лише з loopback чи 172.16.0.0/12. Через docker-proxy запит приходить з gateway мережі `korobka_default` (172.19.0.1), тож ліміти рахуються на справжній IP.

## Деплой

З ПК у Git Bash, з кореня репозиторію, на закоміченому стані:

```sh
sh deploy.sh
VPS=root@46.225.58.162 sh deploy.sh   # якщо Tailscale лежить
```

З VPS (клон `/root/projects/korobka`, наприклад сесія T3) та сама команда `sh deploy.sh`: скрипт бачить `/root/korobka` і виконує все локально, без ssh і без 1Password.

З ПК це один ssh-виклик, тобто одне підтвердження в 1Password. Що відбувається:

1. Архів HEAD іде tar-ом у `/root/korobka`. Перед розпакуванням там видаляється все, крім `data` і `.env`, тож файли, яких більше немає в git, не лишаються.
2. `docker compose up -d --build` збирає образ на VPS (близько 40 с) і замінює контейнер.
3. `docker image prune -f` і `docker builder prune -f --filter until=72h`.
4. Скрипт до 30 с чекає, доки `https://korobka.katr.net/healthz` покаже `build`, рівний короткому хешу HEAD, і пише `live: <хеш>`. Інакше код виходу 1.

Незакомічені зміни на сервер не їдуть. Якщо збірка впала, працює старий контейнер.

## Автодеплой

На VPS systemd-таймер `korobka-autodeploy.timer` кожні 2 хв запускає `scripts/autodeploy.sh` з окремого клону `/root/korobka-src` (сервіс сам клонує його, якщо клону немає, і бере скрипт з `origin/main` у `/run`, тож новий VPS запускається без ручних кроків, а `git checkout` не міняє файл під час виконання). Якщо `origin/main` новіший за `build` у `/healthz` коміт зелений (статус `local/test` від `scripts/ci-local.sh` на ньому чи на другій батьківській мерджа з тим самим деревом, або джоб `test` з `ci.yml`, коли решта check runs завершились без падіння), клон переходить на коміт і запускає `deploy.sh`. Поки CI біжить, таймер чекає; червоний CI не деплоїться. Робоча копія T3 у `/root/projects/korobka` не чіпається, `gh` бере токен з `/root/.config/gh`.

```sh
systemctl list-timers korobka-autodeploy.timer
journalctl -u korobka-autodeploy -n 50      # що й коли деплоїлось
systemctl disable --now korobka-autodeploy.timer   # вимкнути, ручний deploy.sh працює як і раніше
```

Юніти лежать у `/etc/systemd/system/korobka-autodeploy.{service,timer}`, тексти:

```ini
[Service]
Type=oneshot
Environment=HOME=/root
ExecStart=/bin/sh -c 'set -e; [ -d /root/korobka-src/.git ] || git clone -q https://github.com/karauuul/korobka.git /root/korobka-src; git -C /root/korobka-src fetch -q origin main; git -C /root/korobka-src show origin/main:scripts/autodeploy.sh > /run/korobka-autodeploy.sh; exec sh /run/korobka-autodeploy.sh'

[Timer]
OnBootSec=2min
OnUnitActiveSec=2min
```

## Вхід через Google

Без `GOOGLE_CLIENT_ID` і `GOOGLE_CLIENT_SECRET` кнопки «Увійти через Google» немає, маршрути `/auth/google*` віддають 404, гра працює як раніше. Щоб увімкнути:

1. [Google Cloud Console](https://console.cloud.google.com/): створити проєкт (або взяти наявний).
2. **Google Auth Platform → Get started** (`/auth/overview`): назва «коробка», тип *External*, без логотипа. Лишити в *Testing*: сайт просить лише `openid`, тож за довідкою Google список тестових користувачів на нього не діє. *Publish app* сірий, доки на *Branding* немає посилань. Туди: *Application home page* `https://korobka.katr.net`, *Application privacy policy link* `https://korobka.katr.net/privacy` (`src/server/privacy.ts`), *Authorized domains* `katr.net`. Без перевірки бренду Google пише «katr.net» замість назви.
3. **Google Auth Platform → Clients → Create client** (`/auth/clients/create`): тип *Web application*. Секрет видно лише одразу після створення.
   - *Authorized JavaScript origins*: `https://korobka.katr.net`
   - *Authorized redirect URIs*: `https://korobka.katr.net/auth/google/callback` (точно так, з `PUBLIC_URL`; сервер будує адресу лише з нього)
4. Client ID і Client secret дописати в `.env` на VPS (секрет у чат і git не класти):

   ```sh
   printf 'GOOGLE_CLIENT_ID=%s\nGOOGLE_CLIENT_SECRET=%s\n' '<client id>' '<client secret>' \
     | ssh -F none -o BatchMode=yes root@100.80.115.57 'cd /root/korobka && umask 077 && cat >> .env'
   ```

5. Перезапуск, щоб контейнер прочитав `.env`: `ssh ... 'cd /root/korobka && docker compose up -d'` (або наступний деплой).
6. Перевірка: на головній гостя видно «Увійти через Google»; `curl -sI https://korobka.katr.net/auth/google` дає 302 на `accounts.google.com` з `code_challenge_method=S256`. У логах `google_linked` / `google_merged` / `google_failed` (причина без даних людини).

Вимкнути вхід: прибрати обидві змінні з `.env` і перезапустити. Акаунти, друзі й результати лишаються в БД.

## Перевірка

```sh
curl -sI https://korobka.katr.net              # 200, Strict-Transport-Security, CSP
curl -s https://korobka.katr.net/healthz       # {"ok":true,...,"build":"<хеш>"}
ssh -F none -o BatchMode=yes root@100.80.115.57 'docker ps --filter name=korobka; docker logs --tail 50 korobka'
```

Ехо по wss, з кореня репозиторію (`ws` береться з node_modules):

```sh
node --input-type=module -e "import W from 'ws'; const w = new W('wss://korobka.katr.net/ws', { origin: 'https://korobka.katr.net' }); w.on('open', () => w.send('hi')); w.on('message', (d) => { console.log(String(d)); w.close(); })"
```

Без правильного `origin` сервер рве upgrade (`origin_rejected` у логах), і nginx віддає 502.

## Бекап поза сервером і відновлення

Уся пам’ять сайту в одному файлі SQLite `data/app.db` (WAL). Копію знімає сам Node в контейнері (онлайн, без зупинки), потім вона їде на ПК власника:

```sh
ssh -F none -o BatchMode=yes root@100.80.115.57 \
  "docker exec korobka node -e \"require('node:sqlite').backup(new (require('node:sqlite').DatabaseSync)('/data/app.db'), '/data/backup.db').then(() => console.log('ok'))\""
scp -F none root@100.80.115.57:/root/korobka/data/backup.db ./korobka-$(date +%F).db
```

Раз на тиждень достатньо (кімнати живуть вечір, у копії важливі акаунти, друзі й партії). Відновлення:

```sh
scp -F none ./korobka-2026-12-04.db root@100.80.115.57:/root/korobka/data/restore.db
ssh -F none -o BatchMode=yes root@100.80.115.57 'cd /root/korobka && docker compose stop \
  && mv data/restore.db data/app.db && rm -f data/app.db-wal data/app.db-shm && chown 1000:1000 data/app.db && docker compose up -d'
```

Міграції БД ідуть уперед на старті (`user_version`), тож копію зі старшої збірки нова збірка відкриє й доведе до свого рівня; навпаки не працює.

## Змінні середовища

Окрім `PUBLIC_URL`, `SESSION_SECRET` і Google (вище): `SESSION_SECRET_OLD` (ротація, нижче), `TRUST_PROXY` (регулярка адреси проксі, чий `X-Real-IP` беремо; за замовчуванням loopback і docker bridge 172.16/12) і `MAX_ROOMS` (живих кімнат на процес, 300). CSP `connect-src` бере `wss://` з `PUBLIC_URL`.

## Ротація SESSION_SECRET

Секрет підписує cookie `sid` (хто ти: гість чи акаунт). Нова пара без розлогінення всіх:

```sh
ssh -F none -o BatchMode=yes root@100.80.115.57 'cd /root/korobka && old=$(sed -n "s/^SESSION_SECRET=//p" .env) \
  && sed -i "/^SESSION_SECRET_OLD=/d; s/^SESSION_SECRET=.*/SESSION_SECRET=$(openssl rand -hex 32)/" .env \
  && echo "SESSION_SECRET_OLD=$old" >> .env && docker compose up -d'
```

Сервер підписує новим, а старим лише перевіряє: перший HTTP-запит браузера зі старим `sid` (головна, кімната, `/api/boot`) отримує той самий userId з підписом новим. Сокет зі старим `sid` теж пускає. Через кілька тижнів рядок `SESSION_SECRET_OLD` прибрати й `docker compose up -d`: хто за цей час не зайшов, стане новим гостем, акаунт повертається входом Google. Вхід Google, що триває саме в мить перезапуску (cookie потоку 10 хв, підписана поточним секретом), доведеться почати знову. Якщо секрет витік, старий у `SESSION_SECRET_OLD` не кладуть: усі отримують нових гостів, акаунти входять Google знову.

## Зупинка й відкат

- Відкат назавжди: `git revert` у main, таймер викотить його сам. Швидкий: `git checkout <коміт>` і `sh deploy.sh`, бо збирається HEAD; автодеплой не поверне відкочений коміт (пам’ятає його в `.git/deployed` свого клону, якщо той простояв на проді хоч один тік, 2 хв) і чекає нового в main.
- Зупинка: `ssh ... 'cd /root/korobka && docker compose stop'`. `data/` і `.env` лишаються.

## Новий сервер з нуля

На цьому VPS усе вже зроблено, тут лише для повтору. Кожен крок одним скриптом через `ssh ... 'bash -s' < script.sh`, секрети не друкувати.

1. DNS: A `korobka` → IP сервера, `proxied: false` (python `CloudFlare`, токен з `cloudflare-katr.ini`).
2. Сертифікат:
   ```sh
   certbot certonly -n --dns-cloudflare --dns-cloudflare-credentials /root/.secrets/cloudflare-katr.ini \
     --dns-cloudflare-propagation-seconds 30 --key-type ecdsa -d korobka.katr.net
   ```
3. Тека й секрети:
   ```sh
   mkdir -p /root/korobka/data && chown 1000:1000 /root/korobka/data
   (umask 077; printf 'PUBLIC_URL=https://korobka.katr.net\nSESSION_SECRET=%s\n' "$(openssl rand -hex 32)" > /root/korobka/.env)
   ```
   Решта змінних з `.env.example` має дефолти в `Dockerfile` або порожня.
4. Vhost нижче в `/etc/nginx/sites-available/korobka`, `ln -s` у `sites-enabled`, `nginx -t`, `systemctl reload nginx`. Адреси в `listen` такі самі, як у сусідніх vhost: голий `listen 443` тут не спрацює, бо 443 на адресі Tailscale тримає `tailscaled`.
5. `sh deploy.sh` з ПК.

```nginx
server {
    listen 46.225.58.162:443 ssl http2;
    listen [2a01:4f8:1c19:75c::1]:443 ssl http2;
    server_name korobka.katr.net;
    ssl_certificate /etc/letsencrypt/live/korobka.katr.net/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/korobka.katr.net/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
    add_header Strict-Transport-Security "max-age=31536000" always;
    client_max_body_size 64k;
    location / {
        proxy_pass http://127.0.0.1:3002;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
    location = /ws {
        proxy_pass http://127.0.0.1:3002;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 90s;
        proxy_send_timeout 90s;
    }
}
server { listen 80; server_name korobka.katr.net; return 301 https://$host$request_uri; }
```

`proxy_read_timeout 90s`: сервер шле `hb` кожні 25 с (spec 3.4), тож запас утричі.

## Сусіди

На тому ж nginx живуть `katr.net`, `school.katr.net`, `git.katr.net`, `panel.katr.net`, у Docker ще `portfolio-static`. Їх не перезапускати. `docker image prune -f` прибирає лише висячі образи.

## Перевірка на VPS

Запасний шлях, коли GitHub Actions недоступні (07.12 скінчились хвилини приватного репо; того ж дня репо стало публічним і `ci.yml` знову біжить на кожен PR): PR перевіряє `sh scripts/ci-local.sh <гілка|pr/N|sha>` на VPS: окремий клон `/root/korobka-ci`, `npm ci`, `npm run check`, `npm run e2e` (порт 3198) під локом `/root/korobka-notes/agents/e2e.lock`, лог у `/root/korobka-notes/ci-local/<sha>.log`. Результат іде на коміт статусом `local/test` (pending, success або failure), його видно в PR. Мердж PR, що стояв на рівні з `main`, має те саме дерево, тож автодеплой бере зелений статус голови PR без нового прогону.
