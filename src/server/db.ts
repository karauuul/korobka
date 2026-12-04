// SQLite (spec v2 4.4, v1 3.9): схема, міграції через user_version, весь SQL тут. Бекап; кімнати на один вечір (decisions-log 2026-12-03).
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Profile, UserId } from '../shared/protocol.ts';

const EVENING = 6 * 3600_000;   // новий вечір (В18), як у rooms.ts

/** Міграція: SQL або функція для того, що SQL не скаже просто. Експорт для тесту міграцій. */
export const MIGRATIONS: (string | ((db: DatabaseSync) => void))[] = [`
CREATE TABLE users(
  id TEXT PRIMARY KEY, discord_id TEXT UNIQUE, name TEXT NOT NULL,
  avatar TEXT NOT NULL,
  created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL);
CREATE TABLE rooms(
  code TEXT PRIMARY KEY, owner TEXT, pick TEXT NOT NULL,
  session TEXT,
  memory TEXT NOT NULL,
  rev INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE members(
  room TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  user TEXT NOT NULL, joined_at INTEGER NOT NULL,
  PRIMARY KEY(room, user));
CREATE INDEX members_user ON members(user);
CREATE TABLE matches(
  id INTEGER PRIMARY KEY,
  room TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
  game TEXT NOT NULL,
  players TEXT NOT NULL,
  result TEXT NOT NULL,
  started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL);
CREATE INDEX matches_room ON matches(room);
`,
// хто керував у останньому знімку: після рестарту корона лишається в нього, доки не мине запас (rooms.ts hostOf)
`ALTER TABLE rooms ADD COLUMN host TEXT`,
// хто був онлайн у мить зупинки, JSON {at, ids}: після рестарту вони лишаються онлайн, доки перепідключаються (rooms.ts load)
`ALTER TABLE rooms ADD COLUMN online TEXT`,
// початок поточного вечора (В18): історія вечора в RoomView. Наявним кімнатам ланцюжком назад від останньої активності
// (і початку відкритої сесії): партія входить у вечір, поки від її кінця до наступного відомого початку менше 6 год
(db) => {
  db.exec('ALTER TABLE rooms ADD COLUMN evening_at INTEGER NOT NULL DEFAULT 0');
  const rooms = db.prepare('SELECT code, session, updated_at FROM rooms').all() as { code: string; session: string | null; updated_at: number }[];
  const played = db.prepare('SELECT started_at, finished_at FROM matches WHERE room = ? ORDER BY finished_at DESC, id DESC');
  const set = db.prepare('UPDATE rooms SET evening_at = ? WHERE code = ?');
  for (const r of rooms) {
    const opened = r.session ? (JSON.parse(r.session) as { startedAt?: number }).startedAt : undefined;
    let start = Math.min(r.updated_at, opened ?? Infinity);
    for (const m of played.all(r.code) as { started_at: number; finished_at: number }[]) {
      if (start - m.finished_at >= EVENING) break;
      start = Math.min(start, m.started_at);
    }
    set.run(start, r.code);
  }
},
// кімнати на один вечір (product-v3, decisions-log 2026-12-03): старі постійні кімнати геть, а результати партій лишаються для
// рейтингу. matches.room стає NULL при видаленні кімнати, тож кімната з тим самим кодом не бачить чужих партій. Спершу
// перебудова matches (каскад старої схеми стер би партії), потім видалення кімнат; members ідуть каскадом
`
CREATE TABLE matches_new(
  id INTEGER PRIMARY KEY,
  room TEXT REFERENCES rooms(code) ON DELETE SET NULL,
  game TEXT NOT NULL,
  players TEXT NOT NULL,
  result TEXT NOT NULL,
  started_at INTEGER NOT NULL, finished_at INTEGER NOT NULL);
INSERT INTO matches_new(id, room, game, players, result, started_at, finished_at)
  SELECT id, NULL, game, players, result, started_at, finished_at FROM matches;
DROP TABLE matches;
ALTER TABLE matches_new RENAME TO matches;
CREATE INDEX matches_room ON matches(room);
DELETE FROM rooms;
`,
// Google (home-final PR 2, product-v3 розділ 2): акаунт це рядок users з sub Google, той самий userId, що й у гостя. Друзі
// парою a < b, ok після прийняття; asker надіслав запит. pending: гість, чиє злиття з акаунтом чекає кінця партії
`
ALTER TABLE users ADD COLUMN google TEXT;
CREATE UNIQUE INDEX users_google ON users(google) WHERE google IS NOT NULL;
CREATE TABLE friends(
  a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  asker TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL,
  PRIMARY KEY(a, b), CHECK(a < b));
CREATE INDEX friends_b ON friends(b);
CREATE TABLE pending(
  guest TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  account TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL);
`];

/** Заміна userId у JSON: id випадкові base64url, тож у лапках вони трапляються лише як значення чи ключі цієї людини. */
export const swapId = (json: string, from: string, to: string) => json.split(JSON.stringify(from)).join(JSON.stringify(to));
/** Те саме для стану гри й пам’яті кімнати, але структурно: якщо в об’єкті є обидва ключі, лишається значення акаунта (його місце,
 *  його таємниця), а масив, де були обоє, не отримує акаунт двічі. Так стан після злиття не має двох однакових ключів чи місць. */
export function swapDeep(v: unknown, from: string, to: string): unknown {
  if (v === from) return to;
  if (Array.isArray(v)) {
    const both = v.includes(from) && v.includes(to);
    const out = v.map((x) => swapDeep(x, from, to));
    return both ? out.filter((x, i) => x !== to || out.indexOf(to) === i) : out;
  }
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>, out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) {
      if (k === from && Object.hasOwn(o, to)) continue;
      out[k === from ? to : k] = swapDeep(x, from, to);
    }
    return out;
  }
  return v;
}
const swapJson = (json: string, from: string, to: string) => JSON.stringify(swapDeep(JSON.parse(json), from, to));
/** Підсумок партії після злиття: одна людина двічі за столом (гість і акаунт) рахується один раз. */
export function dedupeOutcome<T extends { players: string[]; winners: string[] }>(o: T): T {
  return { ...o, players: [...new Set(o.players)], winners: [...new Set(o.winners)] };
}

export type RoomRow = { code: string; owner: string | null; host: string | null; pick: string; session: string | null; memory: string; rev: number; updated_at: number; evening_at: number };
export type Db = ReturnType<typeof openDb>;

export function openDb(dir: string) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'app.db'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;');
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  for (let v = version; v < MIGRATIONS.length; v++) tx(() => {
    const m = MIGRATIONS[v];
    if (typeof m === 'string') db.exec(m);
    else m(db);
    db.exec(`PRAGMA user_version = ${v + 1}`);
  });

  function tx(fn: () => void) {
    db.exec('BEGIN');
    try { fn(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  const one = <T>(sql: string) => { const st = db.prepare(sql); return (...p: SQLInputValue[]) => st.get(...p) as T | undefined; };
  const all = <T>(sql: string) => { const st = db.prepare(sql); return (...p: SQLInputValue[]) => st.all(...p) as T[]; };
  const run = (sql: string) => { const st = db.prepare(sql); return (...p: SQLInputValue[]) => st.run(...p).changes; };

  const user = one<{ id: string; name: string; avatar: string }>('SELECT id, name, avatar FROM users WHERE id = ?');
  const putUser = run(`INSERT INTO users(id, name, avatar, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, last_seen_at = excluded.last_seen_at`);
  const backupInto = db.prepare('VACUUM INTO ?');
  const pair = (x: UserId, y: UserId) => (x < y ? [x, y] : [y, x]) as [UserId, UserId];
  const friendRow = one<{ asker: string; ok: number }>('SELECT asker, ok FROM friends WHERE a = ? AND b = ?');

  return {
    tx,
    getUser(id: UserId): Profile | null {
      const u = user(id);
      // акаунт, створений входом Google без гостьового профілю, має порожній нік: профілю ще немає, його дасть POST /api/profile
      return u && u.name ? { id: u.id, name: u.name, avatar: JSON.parse(u.avatar) } : null;
    },
    putUser: (p: Profile, now: number) => putUser(p.id, p.name, JSON.stringify(p.avatar), now, now),
    seen: run('UPDATE users SET last_seen_at = ? WHERE id = ?'),
    /** INSERT OR IGNORE: 1, якщо код вільний і кімнату створено. */
    createRoom: run(`INSERT OR IGNORE INTO rooms(code, owner, pick, session, memory, rev, created_at, updated_at, evening_at)
      VALUES (?1, ?2, ?3, NULL, '{"usedWords":[],"seenCards":[],"captained":[]}', 0, ?4, ?5, ?4)`),
    room: one<RoomRow>('SELECT code, owner, host, pick, session, memory, rev, updated_at, evening_at FROM rooms WHERE code = ?'),
    saveRoom: run('UPDATE rooms SET owner = ?, pick = ?, session = ?, memory = ?, rev = ?, updated_at = ? WHERE code = ?'),
    touchRoom: run('UPDATE rooms SET updated_at = ? WHERE code = ?'),
    setHost: run('UPDATE rooms SET host = ? WHERE code = ?'),
    setOnline: run('UPDATE rooms SET online = ? WHERE code = ?'),
    /** Списки присутності, які записав stop() попереднього процесу; читаються й стираються разом, тож другий бут їх не побачить. */
    takeOnline() {
      let rows: { code: string; online: string }[] = [];
      tx(() => {
        rows = db.prepare('SELECT code, online FROM rooms WHERE online IS NOT NULL').all() as typeof rows;
        db.exec('UPDATE rooms SET online = NULL WHERE online IS NOT NULL');
      });
      return rows;
    },
    setEvening: run('UPDATE rooms SET evening_at = ? WHERE code = ?'),
    members: all<{ user: string; joined_at: number }>('SELECT user, joined_at FROM members WHERE room = ? ORDER BY joined_at, rowid'),
    addMember: run('INSERT OR IGNORE INTO members(room, user, joined_at) VALUES (?, ?, ?)'),
    removeMember: run('DELETE FROM members WHERE room = ? AND user = ?'),
    userRooms: all<{ code: string }>('SELECT r.code FROM members m JOIN rooms r ON r.code = m.room WHERE m.user = ? ORDER BY r.updated_at DESC'),
    addMatch: run('INSERT INTO matches(room, game, players, result, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?)'),
    /** Партії вечора: завершені від since, від найдавнішої. */
    played: all<{ game: string; result: string; started_at: number; finished_at: number }>(
      'SELECT game, result, started_at, finished_at FROM matches WHERE room = ? AND finished_at >= ? ORDER BY finished_at, id'),
    /** Перемоги кімнати одним запитом (v2 В7). */
    stats: all<{ user: string; wins: number; plays: number }>(`SELECT p.value->>'id' AS user, SUM(p.value->>'won') AS wins, COUNT(*) AS plays
      FROM matches, json_each(matches.players) p WHERE matches.room = ? GROUP BY 1`),

    /** Щоденне завдання: VACUUM INTO backup/app-YYYY-MM-DD.db, 7 файлів. */
    daily(now: number) {
      const backups = join(dir, 'backup'), file = join(backups, `app-${new Date(now).toISOString().slice(0, 10)}.db`);
      mkdirSync(backups, { recursive: true });
      if (!existsSync(file)) backupInto.run(file);
      for (const old of readdirSync(backups).filter((n) => /^app-[\d-]+\.db$/.test(n)).sort().slice(0, -7)) rmSync(join(backups, old));
    },
    /** Кімнати без руху з before і не з keep (живі з людьми): геть разом з members, партії лишаються з room = NULL. Повертає коди. */
    expire: (before: number, keep: string[]) => (db.prepare(`DELETE FROM rooms WHERE updated_at <= ? AND code NOT IN (SELECT value FROM json_each(?)) RETURNING code`)
      .all(before, JSON.stringify(keep)) as { code: string }[]).map((r) => r.code),

    // ---------- Google, злиття, друзі, рейтинг (home-final PR 2) ----------
    byGoogle: (sub: string) => one<{ id: string }>('SELECT id FROM users WHERE google = ?')(sub)?.id ?? null,
    setGoogle: run('UPDATE users SET google = ? WHERE id = ?'),
    isAccount: (id: UserId) => !!one<{ g: string }>('SELECT google AS g FROM users WHERE id = ? AND google IS NOT NULL')(id),
    pendingOf: (guest: UserId) => one<{ account: string }>('SELECT account FROM pending WHERE guest = ?')(guest)?.account ?? null,
    dropPending: run('DELETE FROM pending WHERE guest = ?'),
    setPending: run('INSERT INTO pending(guest, account, at) VALUES (?, ?, ?) ON CONFLICT(guest) DO UPDATE SET account = excluded.account, at = excluded.at'),
    /** Гість from стає акаунтом to (поточна sid і успішний вхід Google доводять, що це та сама людина). Партії: участь і перемога
     *  один раз на партію; кімнати, членство, корона й стан сесій у БД (живі кімнати переписує hub). Рядок гостя геть. */
    mergeUser(from: UserId, to: UserId) {
      tx(() => {
        const hit = db.prepare('SELECT id, players, result FROM matches WHERE instr(players, ?) > 0').all(JSON.stringify(from)) as { id: number; players: string; result: string }[];
        const put = db.prepare('UPDATE matches SET players = ?, result = ? WHERE id = ?');
        for (const m of hit) {
          const seen = new Map<string, number>();
          for (const p of JSON.parse(swapId(m.players, from, to)) as { id: string; won: number }[]) seen.set(p.id, Math.max(seen.get(p.id) ?? 0, p.won));
          const result = dedupeOutcome(JSON.parse(swapId(m.result, from, to)) as { players: string[]; winners: string[] });
          put.run(JSON.stringify([...seen].map(([id, won]) => ({ id, won }))), JSON.stringify(result), m.id);
        }
        db.prepare('UPDATE OR IGNORE members SET user = ? WHERE user = ?').run(to, from);
        db.prepare('DELETE FROM members WHERE user = ?').run(from);
        db.prepare('UPDATE rooms SET owner = ? WHERE owner = ?').run(to, from);
        db.prepare('UPDATE rooms SET host = ? WHERE host = ?').run(to, from);
        const q = JSON.stringify(from);
        for (const r of db.prepare('SELECT code, session, memory, online FROM rooms WHERE instr(session, ?) > 0 OR instr(memory, ?) > 0 OR instr(online, ?) > 0').all(q, q, q) as { code: string; session: string | null; memory: string; online: string | null }[]) {
          db.prepare('UPDATE rooms SET session = ?, memory = ?, online = ? WHERE code = ?')
            .run(r.session && swapJson(r.session, from, to), swapJson(r.memory, from, to), r.online && swapJson(r.online, from, to), r.code);
        }
        db.prepare('DELETE FROM friends WHERE a = ?1 OR b = ?1').run(from);   // гість друзів не має; на всяк випадок без сиріт
        db.prepare('DELETE FROM pending WHERE guest = ?').run(from);
        // акаунт без ніка (вхід без профілю) бере нік і знак гостя: інакше людина в кімнаті лишилась би без профілю
        db.prepare(`UPDATE users SET name = f.name, avatar = f.avatar FROM (SELECT name, avatar FROM users WHERE id = ?1) f
          WHERE users.id = ?2 AND users.name = ''`).run(from, to);
        db.prepare('DELETE FROM users WHERE id = ?').run(from);
      });
    },
    /** Партії, де обоє були за столом і партія завершилась: лише вони дають право на запит дружби. */
    sharedMatch: (x: UserId, y: UserId) => !!one<{ n: number }>(`SELECT 1 AS n FROM matches WHERE instr(players, ?) > 0 AND instr(players, ?) > 0 LIMIT 1`)(JSON.stringify(x), JSON.stringify(y)),
    /** Акаунти, з якими я грав у завершених партіях (кандидати в друзі), від останньої спільної партії. */
    coPlayers: (me: UserId) => db.prepare(`SELECT p.value->>'id' AS id, MAX(m.finished_at) AS at FROM matches m, json_each(m.players) p
      WHERE instr(m.players, ?) > 0 AND p.value->>'id' <> ? GROUP BY 1 ORDER BY at DESC LIMIT 50`).all(JSON.stringify(me), me) as { id: string; at: number }[],
    friend: (x: UserId, y: UserId) => friendRow(...pair(x, y)) ?? null,
    askFriend: (by: UserId, to: UserId, now: number) => { const [a, b] = pair(by, to); return db.prepare('INSERT OR IGNORE INTO friends(a, b, asker, ok, at) VALUES (?, ?, ?, 0, ?)').run(a, b, by, now).changes; },
    acceptFriend: (by: UserId, from: UserId, now: number) => { const [a, b] = pair(by, from); return db.prepare('UPDATE friends SET ok = 1, at = ? WHERE a = ? AND b = ? AND asker = ? AND ok = 0').run(now, a, b, from).changes; },
    dropFriend: (x: UserId, y: UserId) => db.prepare('DELETE FROM friends WHERE a = ? AND b = ?').run(...pair(x, y)).changes,
    friendsOf: (me: UserId) => db.prepare(`SELECT CASE WHEN a = ?1 THEN b ELSE a END AS id, asker, ok FROM friends WHERE a = ?1 OR b = ?1 ORDER BY at DESC`).all(me) as { id: string; asker: string; ok: number }[],
    /** Перемоги й партії кожної людини з ids за грою, з усіх завершених партій (між вечорами). */
    rating: (ids: UserId[]) => db.prepare(`SELECT m.game AS game, p.value->>'id' AS id, SUM(p.value->>'won') AS wins, COUNT(*) AS plays
      FROM matches m, json_each(m.players) p WHERE p.value->>'id' IN (SELECT value FROM json_each(?)) GROUP BY 1, 2`).all(JSON.stringify(ids)) as { game: string; id: string; wins: number; plays: number }[],
    close: () => db.close(),
  };
}
