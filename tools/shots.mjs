// Real Chromium screenshots of the static game at 1280x720.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright-core';

const root = new URL('..', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') { res.writeHead(302, { location: '/game/index.html' + new URL(req.url, 'http://x').search }); res.end(); return; }
  const file = normalize(join(root, p));
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('nope');
  }
});
await new Promise((r) => server.listen(8123, r));

const shots = [
  ['1-cover.jpg', 'cover'],
  ['2-title.jpg', 'title'],
  ['3-drought.jpg', 'drought'],
  ['4-win.jpg', 'win'],
];
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error') console.log('PAGE ERROR:', m.text()); });
page.on('pageerror', (e) => console.log('PAGE EXCEPTION:', e.message));

for (const [name, shot] of shots) {
  await page.goto(`http://127.0.0.1:8123/?shot=${shot}&seed=7`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__sproutReady === true, { timeout: 20000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(root, 'screenshots', name), type: 'jpeg', quality: 88 });
  console.log('shot', name);
}
await browser.close();
server.close();
