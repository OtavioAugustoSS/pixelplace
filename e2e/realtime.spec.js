// E2E do PixelPlace: sobe servidor isolado + 3 browsers e verifica
// pintura, cooldown, sync em tempo real, persistência pós-restart e timelapse.
// Uso: npm run e2e
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConnection } from 'node:net';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = 3210;
const URL = `http://localhost:${PORT}`;
const COOLDOWN_MS = 500;

let passed = 0;
let failed = 0;

function check(name, cond, extra = '') {
  if (cond) {
    passed++;
    console.log(`  ok - ${name}`);
  } else {
    failed++;
    console.log(`  FAIL - ${name} ${extra}`);
  }
}

function startServer(dataDir) {
  const proc = spawn(process.execPath, [join(__dirname, '..', 'server', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), COOLDOWN_MS: String(COOLDOWN_MS), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => {
      if (d.toString().includes('ouvindo')) resolve(proc);
    });
    proc.on('exit', (code) => reject(new Error(`servidor saiu cedo (code ${code})`)));
    setTimeout(() => reject(new Error('timeout subindo servidor')), 8000);
  });
}

// Faz o handshake WebSocket por um socket TCP cru e envia um frame com o bit RSV1
// setado (inválido sem extensão negociada) — o ws emite 'error'; sem handler, mataria o processo.
function sendRawMalformedFrame() {
  return new Promise((resolve) => {
    const sock = createConnection(PORT, 'localhost', () => {
      const key = createHash('sha1').update('e2e').digest('base64');
      sock.write(
        `GET / HTTP/1.1\r\nHost: localhost:${PORT}\r\nUpgrade: websocket\r\n` +
        `Connection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    let handshaken = false;
    sock.on('data', () => {
      if (handshaken) return;
      handshaken = true;
      // FIN(1) RSV1(1) opcode text(0x1) = 0xC1; MASK(1)+len 1; máscara 4B; 1B payload
      sock.write(Buffer.from([0xc1, 0x81, 0x00, 0x00, 0x00, 0x00, 0x41]));
      setTimeout(() => { sock.destroy(); resolve(); }, 200);
    });
    sock.on('error', () => resolve());
    setTimeout(() => { sock.destroy(); resolve(); }, 2000);
  });
}

async function newClient(browser, nick) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(URL);
  await page.waitForFunction(() => window.__pixelplace?.ready, null, { timeout: 8000 });
  await page.fill('#nick', nick);
  await page.locator('#nick').blur();
  return page;
}

// clica numa célula garantindo cor selecionada e coordenadas estáveis
async function paint(page, x, y, color) {
  await page.locator(`.swatch[data-color="${color}"]`).click();
  await page.waitForFunction(
    (c) => document.querySelector('.swatch.selected')?.dataset.color === String(c),
    color,
  );
  for (let attempt = 0; attempt < 5; attempt++) {
    const pos = await page.evaluate(([cx, cy]) => window.__pixelplace.cellToScreen(cx, cy), [x, y]);
    const pos2 = await page.evaluate(([cx, cy]) => window.__pixelplace.cellToScreen(cx, cy), [x, y]);
    if (pos.x !== pos2.x || pos.y !== pos2.y) continue; // view instável, mede de novo
    await page.mouse.click(pos.x, pos.y);
    try {
      await page.waitForFunction(
        ([cx, cy, c]) => window.__pixelplace.getCell(cx, cy) === c,
        [x, y, color],
        { timeout: 800 },
      );
      return true;
    } catch {
      await page.waitForTimeout(COOLDOWN_MS + 150); // cooldown — espera e tenta de novo
    }
  }
  return false;
}

const dataDir = mkdtempSync(join(tmpdir(), 'pixelplace-e2e-'));
let server = await startServer(dataDir);
const browser = await chromium.launch();

try {
  console.log('# carga e estado inicial');
  const alice = await newClient(browser, 'Alice');
  const config = await alice.evaluate(() => window.__pixelplace.config);
  check('app fica pronto e recebe config', config.width === 256 && config.palette.length === 16);
  check('canvas inicial em branco', await alice.evaluate(() => window.__pixelplace.getCell(40, 40)) === 0);

  console.log('# pintura e cooldown');
  check('pintar (40,40) vermelho', await paint(alice, 40, 40, 5));
  const posBloq = await alice.evaluate(() => window.__pixelplace.cellToScreen(41, 40));
  await alice.mouse.click(posBloq.x, posBloq.y); // dentro do cooldown
  await alice.waitForTimeout(250);
  check('clique no cooldown não pinta', await alice.evaluate(() => window.__pixelplace.getCell(41, 40)) === 0);
  check('barra de cooldown visível', await alice.evaluate(() => !document.getElementById('cooldown').hidden));
  await alice.waitForTimeout(COOLDOWN_MS + 100);
  check('após cooldown pinta de novo', await paint(alice, 41, 40, 10));

  console.log('# tempo real com 3 usuários (contexts isolados)');
  const bob = await newClient(browser, 'Bob');
  const carol = await newClient(browser, 'Carol');
  await alice.waitForFunction(() => document.getElementById('online-count').textContent === '3', null, { timeout: 5000 });
  check('contador online = 3 em todas', true);
  await paint(bob, 60, 60, 13);
  await alice.waitForFunction(() => window.__pixelplace.getCell(60, 60) === 13, null, { timeout: 3000 });
  await carol.waitForFunction(() => window.__pixelplace.getCell(60, 60) === 13, null, { timeout: 3000 });
  check('pixel do Bob aparece em Alice e Carol em tempo real', true);
  await paint(carol, 62, 60, 15);
  await alice.waitForFunction(() => window.__pixelplace.getCell(62, 60) === 15, null, { timeout: 3000 });
  check('pixel da Carol propaga', true);
  check('cooldowns independentes: Bob pinta logo após Carol', await paint(bob, 64, 60, 8));

  console.log('# tooltip de autoria');
  const hp = await alice.evaluate(() => window.__pixelplace.cellToScreen(60, 60));
  await alice.mouse.move(hp.x, hp.y);
  await alice.waitForFunction(() => !document.getElementById('tooltip').hidden, null, { timeout: 3000 });
  const tip = await alice.evaluate(() => document.getElementById('tooltip').textContent);
  check('tooltip mostra autor (Bob)', tip.includes('Bob'), `→ "${tip}"`);

  console.log('# persistência e reconexão pós-restart');
  server.kill('SIGTERM');
  await alice.waitForFunction(() => !document.getElementById('conn-overlay').hidden, null, { timeout: 8000 });
  check('queda detectada (overlay de reconexão)', true);
  server = await startServer(dataDir);
  await alice.waitForFunction(() => window.__pixelplace?.ready, null, { timeout: 10000 });
  await bob.waitForFunction(() => window.__pixelplace?.ready, null, { timeout: 10000 });
  check('reconecta sozinho', true);
  check('estado sobrevive ao restart', await alice.evaluate(() =>
    window.__pixelplace.getCell(40, 40) === 5 &&
    window.__pixelplace.getCell(60, 60) === 13 &&
    window.__pixelplace.getCell(62, 60) === 15,
  ));

  console.log('# timelapse');
  const hist = await (await fetch(`${URL}/api/history`)).json();
  check('histórico tem todos os eventos', hist.length >= 5, `→ ${hist.length}`);
  await alice.click('#btn-timelapse');
  await alice.waitForFunction(() => /\d+ \/ \d+/.test(document.getElementById('tl-counter').textContent), null, { timeout: 5000 });
  await alice.evaluate(() => {
    const s = document.getElementById('tl-slider');
    s.value = 0;
    s.dispatchEvent(new Event('input'));
  });
  const t0 = await alice.evaluate(() => {
    const d = document.getElementById('tl-canvas').getContext('2d').getImageData(40, 40, 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  check('timelapse em t=0 é branco', t0.join() === '255,255,255', `→ rgb(${t0})`);
  await alice.evaluate(() => {
    const s = document.getElementById('tl-slider');
    s.value = s.max;
    s.dispatchEvent(new Event('input'));
  });
  const tN = await alice.evaluate(() => {
    const d = document.getElementById('tl-canvas').getContext('2d').getImageData(40, 40, 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  check('timelapse no fim mostra (40,40) vermelho #e50000', tN.join() === '229,0,0', `→ rgb(${tN})`);

  console.log('# validação do servidor (entrada hostil)');
  const hostil = await alice.evaluate(async () => {
    const ws = new WebSocket(`ws://${location.host}`);
    await new Promise((r) => { ws.onopen = r; });
    ws.send(JSON.stringify({ type: 'paint', x: -5, y: 99999, color: 42 }));
    ws.send('lixo que não é json');
    ws.send(JSON.stringify({ type: 'paint', x: 70, y: 70, color: 99 }));
    await new Promise((r) => setTimeout(r, 400));
    ws.close();
    return window.__pixelplace.getCell(70, 70);
  });
  check('servidor rejeita coordenadas/cores inválidas e json lixo', hostil === 0);

  // regressão do achado CRÍTICO da revisão: frame WS malformado (RSV1 setado)
  // não pode derrubar o processo. Envia bytes crus por um socket TCP cru.
  console.log('# resiliência a frame WebSocket malformado (regressão)');
  await sendRawMalformedFrame();
  await alice.waitForTimeout(400);
  const aindaVivo = await fetch(`${URL}/api/config`).then((r) => r.ok).catch(() => false);
  check('servidor sobrevive a frame malformado (não cai)', aindaVivo);
  check('clientes continuam conectados após o frame malformado',
    await alice.evaluate(() => window.__pixelplace.ready));
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 500));
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} passaram, ${failed} falharam`);
process.exit(failed > 0 ? 1 : 0);
