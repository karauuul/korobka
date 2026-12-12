// Пікселі макетів та тієї самої фікстури перед змінами. Запис лише поза деревом макетів.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const out = resolve(process.env.PERF_SHOTS || 'test-results/perf');
const ref = process.env.PERF_REF;
assert(!out.startsWith(resolve('agent')));
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await chromium.launch();
try {
  const compare = await browser.newPage();
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const m = width < 768 ? '-m' : '';
    for (const [fixture, v6, v2] of [['lobby-host', 'room', '05-launch'], ['guess', 'guesser', '06-codenames'], ['clue-captain', 'captain', '06-codenames']]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce', isMobile: !!m, hasTouch: !!m });
      await page.goto(server.resolvedUrls!.local[0] + 'src/games/codenames/fixture.html?f=' + fixture);
      await page.waitForSelector(fixture.startsWith('lobby') ? 'main.launch' : '.cn-board .tile');
      await page.evaluate(() => document.fonts.ready);
      const file = fixture + m + '.png';
      const png = await page.screenshot({ path: join(out, file), animations: 'disabled' });
      const diff: Record<string, number> = {};
      for (const [name, path] of [['v2', 'agent/design/v2/' + v2 + m + '.png'], ['v6', 'agent/design/v6/' + v6 + m + '.png'], ['before', ref && join(ref, file)]]) {
        if (!path || !existsSync(path)) continue;
        diff[name!] = await compare.evaluate(async (images) => {
          const canvas = document.createElement('canvas'), context = canvas.getContext('2d')!;
          const [a, b] = await Promise.all(images.map(async raw => {
            const im = new Image();
            im.src = 'data:image/png;base64,' + raw;
            await im.decode();
            return im;
          }));
          canvas.width = a.width; canvas.height = a.height;
          const pixels = (img: HTMLImageElement) => {
            context.drawImage(img, 0, 0, a.width, a.height);
            return context.getImageData(0, 0, a.width, a.height).data;
          };
          const x = pixels(a), y = pixels(b);
          let n = 0;
          for (let i = 0; i < x.length; i += 4) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 12) n++;
          return Math.round(n * 10000 / a.width / a.height) / 100;
        }, [png.toString('base64'), readFileSync(path).toString('base64')]);
      }
      console.log(JSON.stringify({ file, changedPercent: diff }));
      if (ref) assert(diff.before <= 0.1, file);
      await page.close();
    }
  }
} finally { await browser.close(); await server.close(); }
