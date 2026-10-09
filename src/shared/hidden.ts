// Тло (.ambient, door.css і room.css) стоїть у прихованій вкладці. Окремо від attention.ts: вхід без React теж це кличе.
type Doc = { hidden: boolean; documentElement: { classList: { toggle(c: string, on: boolean): unknown } }; addEventListener(t: 'visibilitychange', f: () => void): void };

/** html.is-hidden, поки вкладка схована. Ставиться одразу й на кожен visibilitychange. */
export function watchHidden(d: Doc = document) {
  const set = () => void d.documentElement.classList.toggle('is-hidden', d.hidden);
  set();
  d.addEventListener('visibilitychange', set);
}
