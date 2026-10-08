/* слово на плитці завжди влазить: кегль зменшується до межі 11 px; довше за це переноситься за м’яким дефісом (&shy; у словнику) */
const FLOOR = 11;
const fit = () => document.querySelectorAll('.tile__w').forEach(w => {
  const t = w.parentNode;
  w.style.fontSize = ''; t.classList.remove('is-2l');
  const cs = getComputedStyle(t);
  const room = t.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (w.offsetWidth <= room) return;
  const size = parseFloat(getComputedStyle(w).fontSize) * room / w.offsetWidth;
  if (size >= FLOOR) w.style.fontSize = Math.floor(size * 10) / 10 + 'px';
  else { w.style.fontSize = FLOOR + 'px'; t.classList.add('is-2l'); }
});
fit();
document.fonts.ready.then(fit);
addEventListener('resize', fit);
