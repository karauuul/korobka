// Дія з повторним тапом («Вийти з кімнати», «Прибрати», «Завершити партію»): перший тап озброює на 4 с, другий підтверджує.
// Другий тап раніше за 400 мс не рахується: подвійний тап чи подвійний клік інакше проскакували підтвердження одним жестом.
import { useEffect, useState } from 'react';

const ARM = 4000, SETTLE = 400;

/** scope: поки той самий, озброєння живе; змінився (нова сесія, хід, партія): скидається, а кнопка лишається тим самим вузлом (фокус на ній). */
export function useSure(scope?: unknown): [armed: boolean, tap: (confirm: () => void) => void] {
  const [at, setAt] = useState(0), [was, setWas] = useState(scope);
  if (!Object.is(was, scope)) {
    setWas(scope);
    if (at) setAt(0);
  }
  useEffect(() => {
    if (!at) return;
    const t = setTimeout(() => setAt(0), ARM);
    return () => clearTimeout(t);
  }, [at]);
  const tap = (confirm: () => void) => {
    if (!at) return setAt(Date.now());
    if (Date.now() - at < SETTLE) return;
    setAt(0);   // підтвердили: наступна партія (Play лишається змонтованим через «Ще раз») починає без озброєної кнопки
    confirm();
  };
  return [at > 0, tap];
}
