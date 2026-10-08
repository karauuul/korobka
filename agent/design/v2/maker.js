/* живий конструктор (01 вхід, 04 профіль): кожен вибір одразу міняє всі «мої» аватари; data-me-c бере лише колір */
const pick = b => {
  const row = b.closest('.mk-row');
  row.querySelectorAll('[data-k]').forEach(x => { x.classList.toggle('is-on', x === b); x.setAttribute('aria-pressed', x === b); });
  const em = row.querySelector('em'); if (em) em.textContent = b.getAttribute('aria-label').toLowerCase();
  const { k, v } = b.dataset;
  document.querySelectorAll('[data-me]').forEach(a => v ? a.dataset[k] = v : delete a.dataset[k]);
  if (k === 'c') document.querySelectorAll('[data-me-c]').forEach(a => a.dataset.c = v);
};
document.addEventListener('click', e => {
  const b = e.target.closest('.mk [data-k]');
  if (b) return pick(b);
  if (e.target.closest('[data-dice]')) document.querySelectorAll('.mk .mk-row').forEach(r => {
    const o = r.querySelectorAll('[data-k]');
    if (o.length) pick(o[Math.floor(Math.random() * o.length)]);
  });
});
document.querySelectorAll('.mk-nick, [data-nick]').forEach(f => f.addEventListener('input', e => {
  document.querySelectorAll('[data-me-name]').forEach(n => n.textContent = e.target.value.trim() || '?');
}));
