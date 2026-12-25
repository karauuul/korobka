// Дія з повторним тапом («Вийти з кімнати», «Прибрати», «Завершити партію»): перший тап озброює на 4 с, другий підтверджує.
// Другий тап раніше за 400 мс не рахується: подвійний тап чи подвійний клік інакше проскакували підтвердження одним жестом.
// Вихід із кімнати без цієї паузи (settle 0): повернутися можна за кодом, а загублений другий клік виглядав як зламана кнопка.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

const ARM = 4000, SETTLE = 400;

/** scope: поки той самий, озброєння живе; змінився (нова сесія, хід, партія): скидається, а кнопка лишається тим самим вузлом (фокус на ній). */
export function useSure(scope?: unknown, settle = SETTLE): [armed: boolean, tap: (confirm: () => void) => void] {
  const [key, tap] = useSureKey(scope, settle);
  return [key !== null, (confirm) => tap('', confirm)];
}

/** Кілька дій з повторним тапом поруч (меню корони: пропустити, анулювати, завершити): озброєна лише та, яку тапнули першою.
 *  Тап по іншій озброює вже її, а не підтверджує (раніше одне озброєння на меню: «Завершити», потім «Точно пропустити?» пропускало хід). */
export function useSureKey(scope?: unknown, settle = SETTLE): [armed: string | null, tap: (key: string, confirm: () => void) => void] {
  const [st, setSt] = useState<{ key: string; at: number } | null>(null), [was, setWas] = useState(scope);
  if (!Object.is(was, scope)) {
    setWas(scope);
    if (st) setSt(null);
  }
  useEffect(() => {
    if (!st) return;
    const t = setTimeout(() => setSt(null), ARM);
    return () => clearTimeout(t);
  }, [st]);
  const tap = (key: string, confirm: () => void) => {
    if (!st || st.key !== key) return setSt({ key, at: Date.now() });
    if (Date.now() - st.at < settle) return;
    setSt(null);   // підтвердили: наступна партія (Play лишається змонтованим через «Ще раз») починає без озброєної кнопки
    confirm();
  };
  return [st?.key ?? null, tap];
}

/** «Далі» під тим самим пальцем: пів секунди після зміни scope тап не рахується. Другий тап (чи тап другої людини) влучав би вже в
 *  наступний крок, якого ніхто ще не бачив. */
export function useFresh(scope: unknown): () => boolean {
  const at = useRef(0);
  useLayoutEffect(() => { at.current = Date.now(); }, [scope]);
  return () => Date.now() - at.current < 500;
}
