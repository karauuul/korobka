import type { RoomView, ServerMsg } from './protocol.ts';

// [значення] замінює гілку цілком (також null чи масив). Об’єкт змінює лише свої поля.
// Видалення ніколи не кодується назвою старого ключа, лише новим вмістом батьківського вузла.
export type Change = [unknown] | { [key: string]: Change };

// Тільки на одну розсилку. Список учасників, журнал і публічна дошка спільні, а історія
// кожного сокета своя. Повторно беремо результат тільки для тієї самої пари посилань.
type Compared = WeakMap<object, { prev: object; d?: Change }>;
function change(a: unknown, b: unknown, seen: Compared): Change | undefined {
  if (a === b) return;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return [b];
  let edits: Record<string, Change> | undefined;
  if (Array.isArray(b)) {
    if (!Array.isArray(a) || a.length > b.length) return [b];
    const hit = seen.get(b);
    if (hit?.prev === a) return hit.d;
    for (let i = 0; i < b.length; i++) {
      if (a[i] === b[i] && i < a.length) continue;
      const d = i < a.length ? change(a[i], b[i], seen) : [b[i]] as [unknown];
      if (d) (edits ??= {})[i] = d;
    }
    seen.set(b, { prev: a, d: edits });
    return edits;
  }
  if (Array.isArray(a)) return [b];
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  for (const k in left) if (!Object.hasOwn(right, k) || (right[k] === undefined && left[k] !== undefined)) return [b];
  for (const k in right) {
    if (left[k] === right[k] || right[k] === undefined) continue;
    const d = change(Object.hasOwn(left, k) ? left[k] : undefined, right[k], seen);
    if (d) (edits ??= Object.create(null))[k] = d;
  }
  return edits;
}

function apply(prev: unknown, d: Change): unknown {
  if (Array.isArray(d)) return d[0];
  const next = (Array.isArray(prev) ? prev.slice() : { ...prev as object }) as Record<string, unknown>;
  for (const k in d) {
    // Лише власні поля, навіть для словників з ключами на кшталт "__proto__".
    const value = apply(Object.hasOwn(next, k) ? next[k] : undefined, d[k]);
    if (k === '__proto__') Object.defineProperty(next, k, { value, writable: true, enumerable: true, configurable: true });
    else next[k] = value;
  }
  return next;
}

// Один writer на один сокет, лише вже спроєктований RoomView. now у порівнянні завжди 0.
export function writer() {
  let prev: RoomView | undefined, seq = 0;
  return (room: RoomView, now: number, seen: Compared = new WeakMap()): ServerMsg | null => {
    const old = prev;
    prev = room;
    if (!old || old.session?.id !== room.session?.id || old.session?.match !== room.session?.match) {
      seq = 0;
      return { t: 'room.state', room: { ...room, now } };
    }
    const d = change(old, room, seen);
    return d ? { t: 'd', i: ++seq, now, d } : null;
  };
}

// rev не лічильник кадрів: присутність і профіль міняються без commit. Прогалина в послідовності
// означає новий сокет і повний знімок. Оновлення копіює лише змінені гілки, попередній кадр лишається React.
export function reader() {
  let base: RoomView | null = null, seq = 0;
  return (msg: ServerMsg): Exclude<ServerMsg, { t: 'd' }> | null => {
    if (msg.t === 'welcome') base = null;
    if (msg.t === 'room.state') { base = msg.room; seq = 0; }
    if (msg.t !== 'd') return msg;
    if (!base || msg.i !== ++seq) { base = null; return null; }
    base = { ...apply(base, msg.d) as RoomView, now: msg.now };
    return { t: 'room.state', room: base };
  };
}
