// Зсув годинника клієнта від серверного (хвилини партії в пігулці живої гри). Кожен знімок і heartbeat несе now сервера в мить
// відправлення, тож Date.now() - now = зсув + затримка доставки, а затримка лише додатна: найменший зразок найближчий до правди
// (як у NTP), і запізнілий чи буферизований знімок його не псує. Мінімум за останні WINDOW мс (heartbeat кожні 25 с, тож у вікні
// завжди кілька зразків): годинник сервера, що виправили назад, через вікно береться, а не відкидається до перепідключення.
// Новий сокет починає з нуля: годинник телефона міг перескочити, поки зв’язку не було. Без React і стору, тож перевіряється node --test.

export const WINDOW = 120_000;

/** see: новий зсув, коли мінімум вікна змінився, інакше null. local: годинник клієнта в мить прийому. */
export function skewClock() {
  let seen: { at: number; s: number }[] = [];
  let best: number | null = null;
  return {
    reset() { seen = []; best = null; },
    see(serverNow: number, local = Date.now()): number | null {
      seen = seen.filter((x) => x.at > local - WINDOW && x.at <= local);
      seen.push({ at: local, s: local - serverNow });
      const min = Math.min(...seen.map((x) => x.s));
      if (min === best) return null;
      best = min;
      return min;
    },
  };
}
