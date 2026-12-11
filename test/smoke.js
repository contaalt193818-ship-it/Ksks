'use strict';
/* Teste de fumaça de ponta a ponta. Usa um Mercado Pago e um Google FALSOS só para o teste. */
const http = require('node:http'), os = require('node:os'), path = require('node:path'), fs = require('node:fs'), crypto = require('node:crypto');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cherry-'));
Object.assign(process.env, { PORT: '4555', BASE_URL: 'http://localhost:4555', DB_FILE: path.join(tmp, 't.db'), ADMIN_EMAIL: 'dono@teste.com', ADMIN_PASSWORD: 'senha-forte-do-dono-123',
  MP_ACCESS_TOKEN: 'TEST-token', MP_API_BASE: 'http://localhost:4556', MP_WEBHOOK_SECRET: 'segredo', GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csec', GOOGLE_TOKEN_URL: 'http://localhost:4556/google/token', RELEASE_HOURS: '72' });

/* ---- MP falso ---- */
const pays = {}; let nextId = 1000; const refunds = [];
const mock = http.createServer((req, res) => {
  let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => {
    let j = {}; try { j = b ? JSON.parse(b) : {}; } catch {} const send = (o, st = 200) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Bearer TEST-token' && !req.url.startsWith('/google')) return send({ message: 'unauthorized' }, 401);
    if (req.method === 'POST' && req.url === '/v1/payments') { const id = ++nextId; pays[id] = { id, status: 'pending', transaction_amount: j.transaction_amount, external_reference: j.external_reference, currency_id: 'BRL', fee_details: [] }; return send({ id, status: 'pending', point_of_interaction: { transaction_data: { qr_code: '00020126PIXFALSO' + id, qr_code_base64: 'iVBORw0KGgo=', ticket_url: 'http://x' } } }, 201); }
    if (req.method === 'GET' && /^\/v1\/payments\/\d+$/.test(req.url)) return pays[req.url.split('/').pop()] ? send(pays[req.url.split('/').pop()]) : send({ message: 'nf' }, 404);
    if (req.method === 'POST' && req.url === '/checkout/preferences') return send({ id: 'pref1', init_point: 'http://mp.fake/checkout?pref=' + j.external_reference, _echo: j }, 201);
    if (req.method === 'POST' && /\/refunds$/.test(req.url)) { refunds.push({ url: req.url, j }); return send({ id: 1 }, 201); }
    if (req.method === 'POST' && req.url === '/google/token') { const claims = JSON.parse(process.env.__G || '{}'); return send({ id_token: 'x.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.y' }); }
    send({ message: 'nf' }, 404);
  });
}); mock.listen(4556);

require('../server.js');
const BASE = 'http://localhost:4555'; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('  ✗ FALHOU:', m)); if (c) console.log('  ✓', m); };
class Client { constructor() { this.jar = {}; }
  async req(method, url, body, extra = {}) {
    const r = await fetch(BASE + url, { method, redirect: 'manual', headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(extra.noCsrf ? {} : { 'X-Requested-With': 'cherry' }), Cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(extra.headers || {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
    for (const sc of r.headers.getSetCookie()) { const [kv] = sc.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0/.test(sc)) delete this.jar[k]; else this.jar[k] = v; }
    let j = {}; try { j = await r.json(); } catch {} return { s: r.status, j, loc: r.headers.get('location') }; }
  get(u) { return this.req('GET', u); } post(u, b = {}, e) { return this.req('POST', u, b, e); } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CPF = '52998224725';

(async () => {
  await sleep(600);
  const adm = new Client(), sel = new Client(), buy = new Client(), anon = new Client();
  console.log('\n— Básico e segurança');
  ok((await anon.get('/')).s === 200, 'página inicial serve');
  ok((await anon.get('/../server.js')).s === 404, 'não deixa ler arquivos fora de /public');
  ok((await anon.post('/api/auth/login', { email: 'a@b.com', password: 'x' }, { noCsrf: true })).s === 403, 'POST sem cabeçalho anti-CSRF é bloqueado');
  ok((await anon.get('/api/my/orders')).s === 401, 'área privada exige login');
  ok((await anon.get('/api/admin/overview')).s === 401, 'admin exige login');
  ok((await anon.post('/api/auth/register', { name: 'Hacker', email: 'dono@teste.com', password: '12345678' })).s === 400, 'ninguém registra o e-mail do admin');
  ok((await anon.post('/api/auth/register', { name: 'X', email: 'x@x.com', password: '123' })).s === 400, 'senha fraca recusada');

  console.log('\n— Contas');
  ok((await adm.post('/api/auth/login', { email: 'dono@teste.com', password: 'senha-forte-do-dono-123' })).j.user?.isAdmin, 'admin do .env entra e é admin');
  const rs = await sel.post('/api/auth/register', { name: 'Vendedor Teste', email: 'v@teste.com', password: 'senha1234', plan: 'ouro' });
  ok(rs.j.user?.plan === 'ouro', 'cadastro de vendedor com plano ouro');
  ok((await buy.post('/api/auth/register', { name: 'Comprador Teste', email: 'c@teste.com', password: 'senha1234' })).s === 200, 'cadastro de comprador');
  ok((await anon.post('/api/auth/login', { email: 'v@teste.com', password: 'errada!!' })).s === 401, 'senha errada recusada');
  ok((await sel.get('/api/admin/overview')).s === 403, 'usuário comum não acessa admin');

  console.log('\n— Anúncios');
  ok((await sel.post('/api/items', { title: 'Conta <script>alert(1)</script> LoL', cat: 'Contas de jogos', game: 'LoL', price: 100, stock: 2, cond: 'Imediata', desc: 'Conta completa com skins raras', garantia: '7 dias' })).s === 200, 'vendedor cria anúncio');
  ok((await sel.post('/api/items', { title: 'x', cat: 'Contas de jogos', game: 'LoL', price: 100, stock: 1, cond: 'Imediata', desc: 'abc' })).s === 400, 'validação de anúncio');
  ok((await sel.post('/api/items', { title: 'Imagem falsa', cat: 'Gift cards', game: 'Steam', price: 50, stock: 1, cond: 'Imediata', desc: 'Teste de imagem inválida', image: 'data:image/png;base64,' + Buffer.from('not a png').toString('base64') })).s === 400, 'imagem falsa recusada (checa bytes)');
  const list = await anon.get('/api/items'); ok(list.j.items.length === 1 && list.j.items[0].vendedor === 'Vendedor Teste', 'catálogo mostra só dados reais');
  const itemId = list.j.items[0].id;
  ok((await anon.get('/api/items?q=skins')).j.items.length === 1 && (await anon.get('/api/items?q=nada')).j.items.length === 0, 'busca por texto');

  console.log('\n— Compra com Pix + escrow');
  ok((await sel.post('/api/checkout', { items: [itemId], method: 'pix', buyer: { name: 'Comprador Teste', email: 'c@teste.com', phone: '11999999999', cpf: CPF } })).j.error?.includes('próprio'), 'não deixa comprar o próprio anúncio');
  ok((await buy.post('/api/checkout', { items: [itemId], method: 'pix', buyer: { name: 'Comprador Teste', email: 'c@teste.com', phone: '11999999999', cpf: '11111111111' } })).s === 400, 'CPF inválido recusado');
  const ck = await buy.post('/api/checkout', { items: [itemId], method: 'pix', buyer: { name: 'Comprador Teste', email: 'c@teste.com', phone: '11999999999', cpf: CPF } });
  ok(ck.s === 200 && ck.j.pix?.qr.startsWith('00020126PIX'), 'checkout Pix devolve QR do Mercado Pago');
  ok((await anon.get('/api/items/' + itemId)).j.item.stock === 1, 'estoque é reservado na hora');
  ok((await sel.get('/api/my/sales')).j.orders.length === 0, 'vendedor NÃO vê venda antes do pagamento');
  ok((await buy.get('/api/checkout/' + ck.j.code)).j.status === 'pending', 'segue pendente enquanto não paga');
  const pid = Object.keys(pays)[0]; pays[pid].status = 'approved'; pays[pid].fee_details = [{ type: 'mercadopago_fee', fee_payer: 'collector', amount: 0.99 }];
  ok((await buy.get('/api/checkout/' + ck.j.code)).j.status === 'paid', 'pagamento aprovado é confirmado (consultando o MP)');
  let sales = await sel.get('/api/my/sales'); const o = sales.j.orders[0];
  ok(o.status === 'paid' && o.fee === 11.99 && o.mp_fee === 0.99 && o.net === 87.02, `taxa ouro 11,99% + taxa MP descontadas (recebe ${o.net})`);
  ok(sales.j.balance.available === 0 && sales.j.balance.held === 87.02, 'dinheiro fica RETIDO, não disponível');
  ok((await buy.post(`/api/orders/${o.id}/deliver`, { proof: 'tentando entregar' })).s === 404, 'comprador não consegue marcar entrega');
  ok((await buy.post(`/api/orders/${o.id}/confirm`, {})).s === 400, 'não dá para confirmar antes da entrega');
  ok((await sel.post(`/api/orders/${o.id}/deliver`, { proof: 'Enviei login e senha pelo chat às 14h' })).s === 200, 'vendedor marca entrega');
  ok((await sel.get('/api/my/sales')).j.balance.available === 0, 'continua retido até o comprador confirmar');
  ok((await buy.post(`/api/orders/${o.id}/confirm`, {})).s === 200, 'comprador confirma');
  ok((await sel.get('/api/my/sales')).j.balance.available === 87.02, 'saldo liberado ao vendedor');
  ok((await buy.post(`/api/orders/${o.id}/confirm`, {})).s === 400, 'não libera duas vezes');
  ok((await buy.post(`/api/orders/${o.id}/review`, { stars: 5, text: 'top' })).s === 200 && (await anon.get('/api/sellers/' + rs.j.user.id)).j.seller.nota === 5, 'avaliação real aparece no perfil');

  console.log('\n— Saque');
  ok((await sel.post('/api/withdrawals', { type: 'normal', amount: 50, pix_key: 'v@teste.com' })).s === 403, 'saque bloqueado até o vendedor ser verificado');
  const users = (await adm.get('/api/admin/users')).j.users; const sid = users.find((u) => u.email === 'v@teste.com').id;
  ok((await adm.post(`/api/admin/users/${sid}/flag`, { flag: 'verified', value: 1 })).s === 200, 'admin verifica vendedor');
  ok((await sel.post('/api/withdrawals', { type: 'normal', amount: 500, pix_key: 'v@teste.com' })).s === 400, 'não saca mais que o saldo');
  ok((await sel.post('/api/withdrawals', { type: 'turbo', amount: 40, pix_key: 'v@teste.com' })).s === 200, 'saque turbo solicitado');
  ok((await sel.get('/api/my/sales')).j.balance.available === 47.02, 'saldo debitado na hora do pedido de saque');
  const wd = (await adm.get('/api/admin/withdrawals')).j.list[0]; ok(wd.pay === 37 && wd.status === 'pending', 'admin vê quanto pagar (valor − taxa turbo)');
  ok((await adm.post(`/api/admin/withdrawals/${wd.id}/decide`, { decision: 'reject' })).s === 200 && (await sel.get('/api/my/sales')).j.balance.available === 87.02, 'saque recusado devolve o saldo');

  console.log('\n— Disputa + reembolso');
  const ck2 = await buy.post('/api/checkout', { items: [itemId], method: 'pix', buyer: { name: 'Comprador Teste', email: 'c@teste.com', phone: '11999999999', cpf: CPF } });
  const pid2 = Object.keys(pays)[1]; pays[pid2].status = 'approved';
  // webhook assinado
  const ts = '123', reqId = 'r1'; const sig = crypto.createHmac('sha256', 'segredo').update(`id:${pid2};request-id:${reqId};ts:${ts};`).digest('hex');
  ok((await anon.post('/api/webhook/mercadopago?type=payment&data.id=' + pid2, {}, { noCsrf: true, headers: { 'x-signature': `ts=${ts},v1=deadbeef`, 'x-request-id': reqId } })).s === 401, 'webhook com assinatura falsa é recusado');
  ok((await anon.post('/api/webhook/mercadopago?type=payment&data.id=' + pid2, {}, { noCsrf: true, headers: { 'x-signature': `ts=${ts},v1=${sig}`, 'x-request-id': reqId } })).s === 200, 'webhook assinado é aceito');
  const o2 = (await sel.get('/api/my/sales')).j.orders.find((x) => x.code && x.status === 'paid'); ok(!!o2, 'webhook marcou pedido como pago');
  ok((await buy.post(`/api/orders/${o2.id}/dispute`, { reason: 'Conta veio com senha errada' })).s === 200, 'comprador abre disputa');
  ok((await sel.post(`/api/orders/${o2.id}/deliver`, { proof: 'tentando entregar depois' })).s === 400, 'vendedor não entrega pedido em disputa');
  const dsp = (await adm.get('/api/admin/disputes')).j.disputes[0];
  ok((await adm.post(`/api/admin/disputes/${dsp.id}/decide`, { decision: 'refund', note: 'ok' })).s === 200 && refunds.length === 1 && refunds[0].j.amount === 100, 'admin reembolsa: chama o estorno no MP com o valor certo');
  ok((await sel.get('/api/my/sales')).j.balance.available === 87.02, 'vendedor não recebe pedido reembolsado');
  ok((await buy.get('/api/my/orders')).j.orders.some((x) => x.status === 'refunded'), 'comprador vê pedido reembolsado');

  console.log('\n— Cartão (redirect), expiração e liberação automática');
  const { db, runJobs } = require('../server.js');
  await sel.post('/api/items', { title: 'Gift card Steam R$100', cat: 'Gift cards', game: 'Steam', price: 90, stock: 1, cond: 'Imediata', desc: 'Código enviado no chat', garantia: 'Código válido' });
  const item2 = (await anon.get('/api/items?q=Steam')).j.items[0].id;
  const ck3 = await buy.post('/api/checkout', { items: [item2], method: 'card', buyer: { name: 'Comprador Teste', email: 'c@teste.com', phone: '11999999999', cpf: CPF } });
  ok(ck3.j.redirect?.startsWith('http://mp.fake/checkout'), 'cartão redireciona para o Mercado Pago');
  ok((await anon.get('/api/items/' + item2)).j.item.stock === 0 && (await anon.get('/api/items?q=Steam')).j.items.length === 0, 'item reservado some do catálogo');
  db.exec("UPDATE checkouts SET expires_at=1 WHERE status='pending'"); runJobs();
  ok((await anon.get('/api/items/' + item2)).j.item.stock === 1 && (await buy.get('/api/checkout/' + ck3.j.code)).j.status === 'cancelled', 'checkout expirado cancela e devolve o estoque');
  // pagamento que chega depois de expirar -> estorno automático
  const before = refunds.length; const pidLate = ++nextId; pays[pidLate] = { id: pidLate, status: 'approved', transaction_amount: 90, external_reference: ck3.j.code, currency_id: 'BRL', fee_details: [] };
  const sig2 = crypto.createHmac('sha256', 'segredo').update(`id:${pidLate};request-id:r2;ts:1;`).digest('hex');
  await anon.post('/api/webhook/mercadopago?type=payment&data.id=' + pidLate, {}, { noCsrf: true, headers: { 'x-signature': `ts=1,v1=${sig2}`, 'x-request-id': 'r2' } });
  ok(refunds.length === before + 1, 'pagamento tardio (checkout já expirado) é estornado automaticamente');
  // valor adulterado
  const ck4 = await buy.post('/api/checkout', { items: [item2], method: 'pix', buyer: { name: 'Comprador Teste', email: 'c@teste.com', phone: '11999999999', cpf: CPF } });
  const pidBad = Object.keys(pays).map(Number).filter((id) => pays[id].external_reference === ck4.j.code)[0]; pays[pidBad].status = 'approved'; pays[pidBad].transaction_amount = 1;
  ok((await buy.get('/api/checkout/' + ck4.j.code)).j.status === 'pending', 'pagamento com valor diferente do pedido NÃO libera nada');
  pays[pidBad].transaction_amount = 90; ok((await buy.get('/api/checkout/' + ck4.j.code)).j.status === 'paid', 'valor correto confirma');
  const o4 = (await sel.get('/api/my/sales')).j.orders.find((x) => x.status === 'paid'); await sel.post(`/api/orders/${o4.id}/deliver`, { proof: 'Código enviado no chat' });
  db.exec(`UPDATE orders SET release_at=1 WHERE id=${o4.id}`); runJobs();
  ok((await sel.get('/api/my/sales')).j.orders.find((x) => x.id === o4.id).status === 'completed', 'sem confirmação nem disputa, o prazo de segurança libera sozinho');

  console.log('\n— Chat');
  ok((await buy.post(`/api/threads/${itemId}/${(await buy.get('/api/me')).j.user.id}`, { body: 'Oi, ainda tem?' })).s === 200, 'comprador manda mensagem');
  const bid = (await buy.get('/api/me')).j.user.id; ok((await sel.get(`/api/threads/${itemId}/${bid}`)).j.messages.length === 1, 'vendedor lê a mensagem');
  const out = new Client(); await out.post('/api/auth/register', { name: 'Intruso Teste', email: 'i@teste.com', password: 'senha1234' });
  ok((await out.get(`/api/threads/${itemId}/${bid}`)).s === 403, 'terceiros não leem a conversa');

  console.log('\n— Google');
  const g1 = await anon.get('/auth/google?next=painelv'); ok(g1.s === 302 && g1.loc.includes('client_id=cid') && g1.loc.includes('state='), 'redireciona ao Google com state');
  const st = new URL(g1.loc).searchParams.get('state');
  process.env.__G = JSON.stringify({ iss: 'https://accounts.google.com', aud: 'cid', exp: Math.floor(Date.now() / 1000) + 600, email: 'novo@gmail.com', email_verified: true, sub: 'g123', name: 'Pessoa Google' });
  const bad = await anon.get('/auth/google/callback?code=abc&state=errado'); ok(bad.loc?.includes('erro=google'), 'state errado é recusado');
  const gok = new Client(); await gok.get('/auth/google?next=comprador'); const st2 = new URL((await gok.get('/auth/google?next=comprador')).loc).searchParams.get('state');
  const cb = await gok.get('/auth/google/callback?code=abc&state=' + st2); ok(cb.s === 302 && cb.loc === '/#/comprador' && (await gok.get('/api/me')).j.user?.email === 'novo@gmail.com', 'login Google cria conta e entra');
  // pré-sequestro: alguém registra o e-mail da vítima por senha; vítima entra pelo Google -> senha antiga morre
  const atk = new Client(); await atk.post('/api/auth/register', { name: 'Atacante', email: 'vitima@gmail.com', password: 'senha-do-atacante' });
  process.env.__G = JSON.stringify({ iss: 'https://accounts.google.com', aud: 'cid', exp: Math.floor(Date.now() / 1000) + 600, email: 'vitima@gmail.com', email_verified: true, sub: 'g999', name: 'Vítima' });
  const vic = new Client(); const s3 = new URL((await vic.get('/auth/google')).loc).searchParams.get('state'); await vic.get('/auth/google/callback?code=a&state=' + s3);
  ok((await anon.post('/api/auth/login', { email: 'vitima@gmail.com', password: 'senha-do-atacante' })).s === 401, 'senha plantada por atacante é invalidada quando o dono real entra pelo Google');
  process.env.__G = JSON.stringify({ iss: 'https://evil.com', aud: 'cid', exp: Math.floor(Date.now() / 1000) + 600, email: 'z@z.com', email_verified: true, sub: 'z' });
  const ev = new Client(); const s4 = new URL((await ev.get('/auth/google')).loc).searchParams.get('state'); ok((await ev.get('/auth/google/callback?code=a&state=' + s4)).loc.includes('erro=google'), 'token com emissor falso é recusado');

  console.log('\n— Admin');
  const ov = (await adm.get('/api/admin/overview')).j; ok(ov.fees > 11.99 && ov.users >= 5, `resumo do admin: taxas ${ov.fees}`);

  console.log(`\n${pass} ok, ${fail} falhas`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
