import { randomInt } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:net';

// На Windows діапазон динамічних портів іноді починається з 1024. ОС може вибрати
// заборонений для fetch і браузера порт. Лише для port=0 обираємо вільний високий.
export async function listen(server: Server, port: number, host?: string) {
  const auto = port === 0 && process.platform === 'win32';
  for (let n = 0; ; n++) {
    const chosen = auto ? randomInt(49152, 65536) : port;
    try {
      if (auto) {
        // Windows дозволяє :: і навіть 127.0.0.1 поверх чужого 0.0.0.0. Перевіряємо обидва
        // прив’язування до запуску тестового HTTP, інакше Chromium може піти до іншого процесу.
        const check = createServer(s => s.destroy()).listen(chosen, '0.0.0.0');
        await once(check, 'listening');
        await new Promise<void>(done => check.close(() => done()));
      }
      server.listen(chosen, auto ? host ?? '127.0.0.1' : host);
      await once(server, 'listening');
      return;
    }
    catch (e) {
      if (!auto || n >= 15 || !['EADDRINUSE', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e;
    }
  }
}
