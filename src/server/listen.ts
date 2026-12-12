import { randomInt } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:net';

// На Windows діапазон динамічних портів іноді починається з 1024. ОС може вибрати
// заборонений для fetch і браузера порт. Лише для port=0 обираємо вільний високий.
export async function listen(server: Server, port: number, host?: string) {
  const auto = port === 0 && process.platform === 'win32';
  for (let n = 0; ; n++) {
    server.listen(auto ? randomInt(49152, 65536) : port, host);
    try { await once(server, 'listening'); return; }
    catch (e) {
      if (!auto || n >= 15 || !['EADDRINUSE', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
    }
  }
}
