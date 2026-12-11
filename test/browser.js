'use strict';
const http = require('node:http'), os = require('node:os'), path = require('node:path'), fs = require('node:fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cherry-b-'));
Object.assign(process.env, { PORT: '4601', BASE_URL: 'http://localhost:4601', DB_FILE: path.join(tmp, 't.db'), ADMIN_EMAIL: 'dono@teste.com', ADMIN_PASSWORD: 'senha-forte-do-dono-123', MP_ACCESS_TOKEN: 'TEST-token', MP_API_BASE: 'http://localhost:4602' });
const pays = {}; let nid = 500;
http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { let j = {}; try { j = JSON.parse(b); } catch {} const send = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (req.method === 'POST' && req.url === '/v1/payments') { const id = ++nid; pays[id] = { id, status: 'pending', transaction_amount: j.transaction_amount, external_reference: j.external_reference, currency_id: 'BRL', fee_details: [] };
    const png = fs.readFileSync(path.join(__dirname, 'qr.png')).toString('base64'); return send({ id, status: 'pending', point_of_interaction: { transaction_data: { qr_code: '00020126PIXFALSO' + id, qr_code_base64: png } } }); }
  if (/^\/v1\/payments\/\d+$/.test(req.url)) return send(pays[req.url.split('/').pop()]); send({}); }); }).listen(4602);
require('../server.js');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
(async () => {
  await new Promise((r) => setTimeout(r, 500));
  const br = await chromium.launch(); const errs = []; const out = '/home/claude/shots'; fs.mkdirSync(out, { recursive: true });
  const mk = async (w = 1280, h = 900) => { const ctx = await br.newContext({ viewport: { width: w, height: h } }); const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); }); return p; };
  const U = 'http://localhost:4601/';
  let p = await mk(); await p.goto(U); await p.waitForTimeout(800);
  console.log('stats:', await p.textContent('#stAn'), await p.textContent('#stVend'), await p.textContent('#stNota'));
  console.log('home vazia ok:', (await p.textContent('#featuredGrid')).includes('Seja o primeiro'));
  await p.screenshot({ path: out + '/01-home-vazia.png' });
  await p.click('.nav-btns .btn-solid'); await p.waitForSelector('#authOverlay.open');
  console.log('botão discord removido:', (await p.locator('text=Discord').count()) === 0, '| google link:', await p.getAttribute('#googleBtn', 'href'));
  await p.screenshot({ path: out + '/02-modal.png' });
  // cadastro vendedor pela UI
  await p.click('#tabCad'); await p.fill('#authName', 'Loja Cereja'); await p.fill('#authEmail', 'loja@teste.com'); await p.fill('#authPass', 'senha12345'); await p.click('#authBtn');
  await p.waitForSelector('#p-comprador.on'); console.log('após cadastro foi para painel comprador, botão nav:', await p.textContent('.nav-btns .btn-solid'));
  await p.goto(U + '#/painelv'); await p.waitForTimeout(500); await p.click('#p-painelv .side a[data-t="anuncios"]'); await p.waitForSelector('#adTitle');
  await p.fill('#adTitle', 'Conta Valorant Imortal + skins <b>raras</b>'); await p.fill('#adGame', 'Valorant'); await p.fill('#adPrice', '150'); await p.fill('#adDesc', 'Conta completa, e-mail original incluso, rank Imortal 2.'); await p.fill('#adGar', '7 dias');
  await p.setInputFiles('#adPhoto', path.join(__dirname, 'foto.jpg')); await p.waitForTimeout(400);
  await p.screenshot({ path: out + '/03-painel-anuncios.png', fullPage: false });
  await p.click('text=Publicar anúncio'); await p.waitForTimeout(700);
  console.log('anúncio listado no painel:', (await p.textContent('#vBody')).includes('Valorant Imortal'));
  await p.click('#p-painelv .side a[data-t="inicio"]'); await p.waitForTimeout(500); await p.screenshot({ path: out + '/04-painel-inicio.png' });
  await p.goto(U + '#/home'); await p.waitForTimeout(800);
  console.log('stats depois:', await p.textContent('#stAn'), '| card com imagem:', await p.locator('.card-img[style*="uploads"]').count(), '| html injetado escapado:', (await p.locator('.card h3').first().innerHTML()).includes('&lt;b&gt;'));
  await p.screenshot({ path: out + '/05-home-com-anuncio.png', fullPage: true });
  await p.evaluate(() => logout()); await p.waitForTimeout(600);
  // comprador
  await p.click('.nav-btns .btn-solid'); await p.click('#tabCad'); await p.fill('#authName', 'Maria Compradora'); await p.fill('#authEmail', 'maria@teste.com'); await p.fill('#authPass', 'senha12345'); await p.click('#authBtn'); await p.waitForSelector('#p-comprador.on');
  await p.goto(U + '#/catalogo'); await p.waitForTimeout(600); await p.click('#catalogGrid .card'); await p.waitForSelector('.buy-box'); await p.screenshot({ path: out + '/06-item.png' });
  await p.click('text=Comprar com proteção'); await p.waitForSelector('#p-checkout.on');
  console.log('aviso "demonstração" oculto:', await p.isHidden('#demoNote'), '| nome pré-preenchido:', await p.inputValue('#ckName'));
  await p.click('text=Continuar para pagamento'); await p.waitForTimeout(300); console.log('validação barra campos vazios:', await p.isVisible('#errCpf'));
  await p.fill('#ckName', 'Maria Compradora Silva'); await p.fill('#ckPhone', '11988887777'); await p.fill('#ckCpf', '529.982.247-25'); await p.check('#ckTerms'); await p.click('text=Continuar para pagamento'); await p.waitForSelector('#pane2.on');
  await p.screenshot({ path: out + '/07-checkout-pag.png' });
  await p.click('text=Revisar pedido'); await p.waitForSelector('#pane3.on'); await p.click('#finishBtn'); await p.waitForSelector('#donePix img', { timeout: 6000 });
  console.log('QR do Pix exibido:', await p.isVisible('#donePix img'), '| código:', (await p.inputValue('#pixCode')).slice(0, 18));
  await p.screenshot({ path: out + '/08-pix.png' });
  const id = Object.keys(pays)[0]; pays[id].status = 'approved'; await p.waitForFunction(() => document.getElementById('doneTitle').textContent.includes('confirmado'), null, { timeout: 12000 });
  console.log('tela mudou sozinha para "pagamento confirmado":', await p.textContent('#doneTitle'));
  await p.click('text=Ver no painel do comprador'); await p.waitForTimeout(700); await p.screenshot({ path: out + '/09-pedidos.png' });
  // mobile
  const m = await mk(390, 800); await m.goto(U); await m.waitForTimeout(700); await m.click('.menu-toggle'); await m.screenshot({ path: out + '/10-mobile.png' });
  // admin
  const a = await mk(); await a.goto(U); await a.click('.nav-btns .btn-solid'); await a.fill('#authEmail', 'dono@teste.com'); await a.fill('#authPass', 'senha-forte-do-dono-123'); await a.click('#authBtn'); await a.waitForSelector('#p-comprador.on');
  await a.goto(U + '#/admin'); await a.waitForSelector('#p-admin.on'); await a.waitForTimeout(600); await a.screenshot({ path: out + '/11-admin.png' });
  console.log('admin link visível pro dono:', await a.locator('#p-comprador .admin-only').first().isVisible().catch(() => 'n/a'));
  const sx = await mk(); await sx.goto(U + '#/admin'); await sx.waitForTimeout(500); console.log('visitante em #/admin vai pra:', await sx.evaluate(() => location.hash), '| modal login aberto:', await sx.isVisible('#authOverlay.open'));
  console.log('\nERROS DE CONSOLE/JS:', errs.length ? errs : 'nenhum'); await br.close(); process.exit(0);
})().catch((e) => { console.error('FALHA', e); process.exit(1); });
