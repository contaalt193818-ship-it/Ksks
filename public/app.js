/* ============================================================
   CHERRY TRADES — front-end (conversa com o server.js)
   ============================================================ */
const state = { user: null, cfg: { cats: [], plans: {} }, fav: new Set(), cart: [], vSection: 'inicio', cSection: 'pedidos', aSection: 'resumo', plan: '', authMode: 'login', afterLogin: null, pay: 'pix', cartItems: [], item: null, pollT: null, threadT: null, filters: { q: '' } };
try { state.cart = JSON.parse(localStorage.getItem('ct_cart') || '[]').filter(Number.isInteger).slice(0, 10); } catch { state.cart = []; }

/* ============ HELPERS ============ */
const $ = (id) => document.getElementById(id);
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dt = (ms) => (ms ? new Date(ms).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 3200); }
async function api(path, body) {
  const opt = { credentials: 'same-origin', headers: { 'X-Requested-With': 'cherry' } };
  if (body !== undefined) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const r = await fetch(path, opt); let j = {};
  try { j = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(j.error || 'Algo deu errado. Tente de novo.'); e.status = r.status; throw e; }
  return j;
}
const safe = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { if (e.status === 401) { openAuth(); toast('Entre na sua conta para continuar 🍒'); } else toast('⚠️ ' + e.message); } };
function go(p) { if (location.hash === '#/' + p) router(); else location.hash = '#/' + p; }
function saveCart() { localStorage.setItem('ct_cart', JSON.stringify(state.cart)); }
function support() {
  const c = state.cfg;
  if (c.supportWhatsapp) window.open('https://wa.me/' + c.supportWhatsapp, '_blank', 'noopener');
  else if (c.supportEmail) location.href = 'mailto:' + c.supportEmail;
  else toast('O contato de suporte ainda não foi configurado pelo site.');
}
function toggleMenu() { const m = $('mobileMenu'); m.style.display = m.style.display === 'flex' ? 'none' : 'flex'; }

/* ============ ROTEADOR ============ */
const PAGES = { home: 'p-home', 'como-funciona': 'p-como-funciona', catalogo: 'p-catalogo', item: 'p-item', 'vendedor-perfil': 'p-vendedor-perfil', checkout: 'p-checkout', vendedor: 'p-vendedor', painelv: 'p-painelv', comprador: 'p-comprador', ajuda: 'p-ajuda', termos: 'p-termos', admin: 'p-admin' };
const PRIVATE = ['painelv', 'comprador', 'checkout', 'admin'];
async function router() {
  clearInterval(state.threadT); 
  const raw = (location.hash || '#/').replace(/^#\/?/, ''); const [p0, arg] = raw.split('/');
  const p = PAGES[p0] ? p0 : 'home';
  if (PRIVATE.includes(p) && !state.user) { state.afterLogin = () => go(p); go('home'); openAuth(); return; }
  if (p === 'admin' && !(state.user && state.user.isAdmin)) { go('home'); return; }
  document.querySelectorAll('.page').forEach((el) => el.classList.remove('on'));
  $(PAGES[p]).classList.add('on'); window.scrollTo({ top: 0 });
  if (p === 'home') loadHome();
  else if (p === 'catalogo') applyFilters();
  else if (p === 'item') loadItem(arg);
  else if (p === 'vendedor-perfil') loadSeller(arg);
  else if (p === 'checkout') startCheckout();
  else if (p === 'painelv') vTab(state.vSection);
  else if (p === 'comprador') cTab(state.cSection);
  else if (p === 'admin') aTab(state.aSection);
}
window.addEventListener('hashchange', router);

/* ============ AUTENTICAÇÃO ============ */
function openAuth(mode) { state.authMode = mode || state.authMode; $('authOverlay').classList.add('open'); authTab(state.authMode); }
function closeAuth() { $('authOverlay').classList.remove('open'); }
function authTab(m) {
  state.authMode = m; $('tabLogin').classList.toggle('on', m === 'login'); $('tabCad').classList.toggle('on', m === 'cad');
  $('cadNameWrap').style.display = m === 'cad' ? 'block' : 'none'; $('authBtn').textContent = m === 'login' ? 'Entrar' : 'Criar minha conta 🍒';
  $('googleBtn').href = '/auth/google?next=' + (state.plan ? 'painelv' : 'comprador') + (state.plan ? '&plan=' + state.plan : '');
}
$('googleBtn').addEventListener('click', (e) => { if (!state.cfg.google) { e.preventDefault(); toast('O login com Google ainda não foi configurado neste site. Use e-mail e senha por enquanto.'); } });
['authEmail', 'authPass', 'authName'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') submitAuth(); }));
const submitAuth = safe(async () => {
  const email = $('authEmail').value.trim(), password = $('authPass').value;
  if (!/.+@.+\..+/.test(email)) return toast('Digite um e-mail válido 📧');
  if (!password) return toast('Digite sua senha 🔒');
  $('authBtn').disabled = true;
  try {
    const r = state.authMode === 'cad' ? await api('/api/auth/register', { name: $('authName').value, email, password, plan: state.plan || undefined }) : await api('/api/auth/login', { email, password });
    state.user = r.user; $('authPass').value = ''; closeAuth(); await afterAuth(state.authMode === 'cad');
  } finally { $('authBtn').disabled = false; }
});
async function afterAuth(isNew) {
  updateNav(); await loadFavs(); toast(`Bem-vindo(a), ${state.user.name.split(' ')[0]}! 🍒`);
  if (state.afterLogin) { const f = state.afterLogin; state.afterLogin = null; f(); } else go(isNew && state.plan ? 'painelv' : 'comprador');
  state.plan = '';
}
const logout = safe(async () => { await api('/api/auth/logout', {}); state.user = null; state.fav = new Set(); updateNav(); toast('Você saiu da conta 👋'); go('home'); });
function updateNav() {
  const b = document.querySelector('.nav-btns .btn-solid');
  if (state.user) { b.textContent = '👤 ' + state.user.name.split(' ')[0]; b.onclick = () => go('comprador'); } else { b.textContent = 'Entrar'; b.onclick = () => openAuth('login'); }
  document.querySelectorAll('.admin-only').forEach((e) => (e.style.display = state.user && state.user.isAdmin ? '' : 'none'));
}
function startPlan(plan) {
  state.plan = plan;
  if (state.user) { api('/api/me/plan', { plan }).then(() => { toast('Plano atualizado 🍒'); go('painelv'); }).catch((e) => toast('⚠️ ' + e.message)); } else openAuth('cad');
}
async function loadFavs() { try { const r = await api('/api/favorites'); state.fav = new Set(r.ids); } catch { state.fav = new Set(); } }

/* ============ CARDS ============ */
const badgeHTML = (b) => (b ? `<span class="badge ${esc(b)}">${b === 'destaque' ? '⭐ Destaque' : b === 'hot' ? '🔥 Popular' : '✨ Novo'}</span>` : '');
const imgStyle = (it) => (it.image ? ` style="background:url('${esc(it.image)}') center/cover no-repeat"` : '');
function cardHTML(it) {
  const s = it.seller || {};
  return `<div class="card" onclick="openItem(${it.id})">${badgeHTML(it.badge)}
    <button class="fav ${state.fav.has(it.id) ? 'on' : ''}" onclick="toggleFav(event,${it.id})">♥</button>
    <div class="card-img"${imgStyle(it)}>${it.image ? '' : esc(it.emoji)}</div>
    <div class="card-body"><h3>${esc(it.title)}</h3>
      <div class="card-meta">${esc(it.cat)} · ${esc(it.cond)}</div>
      <div class="card-foot"><div class="price">${brl(it.price)}<small>pagamento protegido</small></div>
      <div class="seller-tag">${esc(s.avatar || '')} ${s.nota ? esc(s.nota) + '★' : 'Novo'}</div></div></div>
    <button class="card-add" title="Adicionar ao carrinho" onclick="addToCart(event,${it.id})">+</button></div>`;
}
const EMPTY = '<p style="color:var(--muted);grid-column:1/-1">Ainda não há anúncios aqui. Seja o primeiro a vender! 🍒</p>';
const toggleFav = safe(async (e, id) => {
  e.stopPropagation(); if (!state.user) { openAuth(); return toast('Entre para favoritar ❤️'); }
  const r = await api('/api/favorites/' + id, {}); r.on ? state.fav.add(id) : state.fav.delete(id);
  document.querySelectorAll('.fav').forEach((b) => { if ((b.getAttribute('onclick') || '').includes(',' + id + ')')) b.classList.toggle('on', r.on); });
  toast(r.on ? 'Adicionado aos favoritos ❤️' : 'Removido dos favoritos'); if (state.cSection === 'favoritos' && $('p-comprador').classList.contains('on')) cTab('favoritos');
});

/* ============ CARRINHO ============ */
function addToCart(e, id) { if (e) e.stopPropagation(); if (state.cart.length >= 10) return toast('Máximo de 10 itens por compra.'); if (!state.cart.includes(id)) state.cart.push(id); saveCart(); renderCart(); toast('Adicionado ao carrinho 🛒'); }
function removeFromCart(id) { state.cart = state.cart.filter((x) => x !== id); saveCart(); renderCart(); }
async function fetchCartItems() {
  const out = [];
  for (const id of [...state.cart]) { try { out.push((await api('/api/items/' + id)).item); } catch { state.cart = state.cart.filter((x) => x !== id); } }
  saveCart(); state.cartItems = out.filter((i) => i.status === 'active' && i.stock > 0); return state.cartItems;
}
async function renderCart() {
  const c = $('cartCount'); c.textContent = state.cart.length; c.classList.toggle('zero', !state.cart.length);
  if (!$('cartDrawer').classList.contains('open')) return;
  const items = await fetchCartItems(); c.textContent = state.cart.length; c.classList.toggle('zero', !state.cart.length);
  $('cartItems').innerHTML = items.length ? items.map((it) => `<div class="cart-it"><div class="ci-emoji"${imgStyle(it)}>${it.image ? '' : esc(it.emoji)}</div><div><b>${esc(it.title)}</b><span class="ci-price">${brl(it.price)}</span></div><button class="ci-remove" onclick="removeFromCart(${it.id})">remover</button></div>`).join('')
    : '<div class="cart-empty">Seu carrinho está vazio 🍒<br><span style="font-size:12px">Explore o catálogo e adicione itens!</span></div>';
  $('cartSub').textContent = brl(items.reduce((s, i) => s + i.price, 0));
}
function openCart() { $('cartOverlay').classList.add('open'); $('cartDrawer').classList.add('open'); renderCart(); }
function closeCart() { $('cartOverlay').classList.remove('open'); $('cartDrawer').classList.remove('open'); }
function checkoutCart() {
  if (!state.cart.length) return toast('Seu carrinho está vazio 🛒');
  closeCart(); if (!state.user) { state.afterLogin = () => go('checkout'); openAuth(); return toast('Entre ou crie sua conta para finalizar 🍒'); } go('checkout');
}

/* ============ HOME ============ */
const loadHome = safe(async () => {
  const [st, list] = await Promise.all([api('/api/stats'), api('/api/items')]);
  $('stAn').textContent = st.anuncios.toLocaleString('pt-BR'); $('stVend').textContent = st.vendedores.toLocaleString('pt-BR'); $('stNota').textContent = st.nota ? st.nota.toString().replace('.', ',') + '★' : '—';
  const items = list.items; const top = items.filter((i) => i.badge === 'destaque' || i.badge === 'hot'); const feat = (top.length ? top : items).slice(0, 4);
  $('featuredGrid').innerHTML = feat.map(cardHTML).join('') || EMPTY;
  const nw = items.filter((i) => i.badge === 'novo' && !feat.includes(i)); $('newGrid').innerHTML = (nw.length ? nw : items.filter((i) => !feat.includes(i))).slice(0, 4).map(cardHTML).join('') || EMPTY;
});
function buildCats() {
  $('catTiles').innerHTML = state.cfg.cats.map((c) => `<div class="cat" onclick="openCat('${esc(c[1])}')"><span class="em">${c[0]}</span><span>${esc(c[1])}</span></div>`).join('');
  $('fCat').innerHTML = '<option value="">Todas</option>' + state.cfg.cats.map((c) => `<option>${esc(c[1])}</option>`).join('');
}

/* ============ CATÁLOGO ============ */
function openCat(c) { $('fCat').value = c; state.filters.q = ''; go('catalogo'); }
function doSearch(e) { e.preventDefault(); state.filters.q = $('globalSearch').value.trim(); $('fCat').value = ''; go('catalogo'); applyFilters(); }
function toggleChip(el) { el.classList.toggle('on'); applyFilters(); }
function clearFilters() { ['fCat', 'fGame', 'fMin', 'fMax'].forEach((i) => ($(i).value = '')); $('fSort').value = 'rel'; state.filters.q = ''; $('globalSearch').value = ''; document.querySelectorAll('#p-catalogo .chip').forEach((c) => c.classList.remove('on')); applyFilters(); }
const applyFilters = safe(async () => {
  const p = new URLSearchParams(); const f = { cat: $('fCat').value, game: $('fGame').value, min: $('fMin').value, max: $('fMax').value, sort: $('fSort').value, q: state.filters.q };
  Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
  const conds = [...document.querySelectorAll('#p-catalogo .chip.on')].map((c) => c.textContent.trim()); if (conds.length) p.set('conds', conds.join(','));
  const r = await api('/api/items?' + p);
  const cur = $('fGame').value; $('fGame').innerHTML = '<option value="">Todos</option>' + r.games.map((g) => `<option${g === cur ? ' selected' : ''}>${esc(g)}</option>`).join('');
  $('catTitle').textContent = f.q ? `Busca: “${f.q}”` : f.cat || 'Todos os anúncios';
  $('resultsInfo').textContent = `${r.items.length} anúncio(s) encontrado(s)`;
  $('catalogGrid').innerHTML = r.items.map(cardHTML).join('') || '<p style="color:var(--muted);grid-column:1/-1">Nenhum anúncio encontrado com esses filtros 🍒</p>';
});

/* ============ ITEM ============ */
function openItem(id) { go('item/' + id); }
const loadItem = safe(async (id) => {
  let r; try { r = await api('/api/items/' + +id); } catch (e) { $('itemContent').innerHTML = '<p style="color:var(--muted)">Anúncio não encontrado. <a style="color:var(--pink2);cursor:pointer" onclick="go(\'catalogo\')">Ver catálogo</a></p>'; return; }
  const it = r.item, s = it.seller; state.item = it; state.itemReviews = r.reviews; const mine = state.user && state.user.id === it.seller_id; const avail = it.status === 'active' && it.stock > 0;
  $('itemContent').innerHTML = `
  <div class="crumb"><a onclick="go('home')">Início</a> › <a onclick="openCat('${esc(it.cat)}')">${esc(it.cat)}</a> › ${esc(it.title)}</div>
  <div class="item-layout">
    <div>
      <div class="item-visual"${imgStyle(it)}>${it.image ? '' : esc(it.emoji)}${it.badge ? `<span class="badge ${esc(it.badge)}" style="position:absolute;top:16px;left:16px;z-index:2">${it.badge === 'destaque' ? '⭐ Destaque da semana' : it.badge === 'hot' ? '🔥 Mais vendido' : '✨ Novo'}</span>` : ''}</div>
      <div class="item-tabs"><button class="tab on" onclick="itemTab(this,'desc')">Descrição</button><button class="tab" onclick="itemTab(this,'seg')">Segurança</button><button class="tab" onclick="itemTab(this,'avl')">Avaliações (${r.reviews.length})</button></div>
      <div class="tab-body" id="tabBody"></div>
      <div class="spec-grid">
        <div class="spec"><b>${esc(it.game)}</b>Jogo</div><div class="spec"><b>${esc(it.cat)}</b>Categoria</div>
        <div class="spec"><b style="color:var(--green)">${esc(it.cond)}</b>Entrega</div><div class="spec"><b>${esc(it.garantia)}</b>Garantia</div>
      </div>
    </div>
    <aside class="buy-box">
      <span class="pill pink" style="font-size:11px">${esc(it.cat)}</span>
      <h2 style="font-size:21px;margin:8px 0 4px">${esc(it.title)}</h2>
      <div class="card-meta">${esc(it.game)} · Entrega: <b style="color:var(--green)">${esc(it.cond)}</b> · ${it.stock} em estoque</div>
      <div class="price" style="margin:12px 0">${brl(it.price)}<small>Pix, cartão em até 3x ou boleto</small></div>
      ${mine ? '<div class="escrow-box">Este é o seu anúncio. Gerencie em <a style="color:var(--pink2);cursor:pointer" onclick="vTab(\'anuncios\');go(\'painelv\')">Painel do vendedor → Meus anúncios</a>.</div>'
        : avail ? `<button class="btn btn-solid" style="width:100%" onclick="buyNow()">Comprar com proteção 🛡️</button>
      <button class="btn btn-ghost" style="width:100%;margin-top:10px" onclick="addToCart(event,${it.id})">🛒 Adicionar ao carrinho</button>
      <button class="btn btn-ghost" style="width:100%;margin-top:10px" onclick="toggleFav(event,${it.id})">♥ Favoritar</button>
      <button class="btn btn-ghost" style="width:100%;margin-top:10px;border-color:var(--line);color:var(--muted)" onclick="chatSeller(${it.id})">💬 Conversar com o vendedor</button>`
        : '<div class="escrow-box" style="border-color:var(--line);color:var(--muted)">Este anúncio não está disponível no momento.</div>'}
      <div class="seller-line clickable" onclick="openSeller(${s.id})"><div class="avatar">${esc(s.avatar)}</div><div><b style="font-size:14px">${esc(s.name)}</b><div class="stars">${s.nota ? '★★★★★ <span style="color:var(--muted)">' + esc(s.nota) + ' · ' + s.vendas + ' vendas</span>' : '<span style="color:var(--muted)">Vendedor novo · ' + s.vendas + ' vendas</span>'}</div></div>${s.verified ? '<span class="pill ok" style="margin-left:auto">✔ Verificado</span>' : ''}</div>
      <div class="escrow-box">🔒 <b>Cherry Protege:</b> seu pagamento fica retido até você confirmar a entrega. Se o item vier diferente do anunciado, abra uma disputa.</div>
      <div class="info-list">
        <div>📦 <span>Entrega ${esc(it.cond.toLowerCase())} pelo chat após confirmação do pagamento</span></div>
        <div>⚖️ <span>Disputa em até 72h após a entrega, com mediação da Cherry</span></div>
        <div>🚫 <span>Nunca pague fora da plataforma — você perderia a proteção</span></div>
      </div>
    </aside>
  </div>`;
  $('tabBody').textContent = it.desc;
});
function itemTab(btn, tab) {
  document.querySelectorAll('#p-item .tab').forEach((b) => b.classList.remove('on')); btn.classList.add('on'); const it = state.item;
  $('tabBody').textContent = tab === 'desc' ? it.desc : tab === 'seg' ? 'Toda compra na Cherry Trades passa pelo pagamento protegido: o valor é retido até você confirmar a entrega.\nNunca combine pagamento fora da plataforma — anúncios que pedem isso devem ser denunciados.\nA reputação do vendedor fica visível em todos os anúncios.'
    : (state.itemReviews.length ? state.itemReviews.map((r) => '★'.repeat(r.stars) + '☆'.repeat(5 - r.stars) + `  ${r.user} — ${dt(r.created_at)}` + (r.text ? `\n“${r.text}”` : '')).join('\n\n') : 'Este vendedor ainda não recebeu avaliações.');
}
function buyNow() { state.cart = [state.item.id]; saveCart(); renderCart(); checkoutCart(); }
const chatSeller = safe(async (itemId) => { if (!state.user) { state.afterLogin = () => chatSeller(itemId); return openAuth(); } state.cSection = 'chat'; state.openThread = [itemId, state.user.id]; go('comprador'); });

/* ============ PERFIL DO VENDEDOR ============ */
function openSeller(id) { go('vendedor-perfil/' + id); }
const loadSeller = safe(async (id) => {
  const r = await api('/api/sellers/' + +id); const s = r.seller;
  $('sellerContent').innerHTML = `
  <div class="crumb"><a onclick="go('home')">Início</a> › Vendedor</div>
  <div class="seller-hero"><div class="big-avatar">${esc(s.avatar)}</div>
    <div style="flex:1;min-width:260px"><h2>${esc(s.name)} ${s.verified ? '<span class="pill ok">✔ Verificado</span>' : ''} <span class="pill pink">${esc({ prata: '🌸 Prata', ouro: '👑 Ouro', diamante: '💎 Diamante' }[s.plan])}</span></h2>
      <p>${esc(s.bio || 'Este vendedor ainda não escreveu uma apresentação.')}</p>
      <div class="seller-stats"><div class="sstat"><b>${s.nota ? esc(s.nota) + '★' : '—'}</b><span>avaliação</span></div><div class="sstat"><b>${s.vendas}</b><span>vendas</span></div><div class="sstat"><b>${s.anuncios}</b><span>anúncios ativos</span></div><div class="sstat"><b>${s.since}</b><span>na Cherry desde</span></div></div></div></div>
  <div class="sec-head" style="margin-top:30px"><h2>Anúncios de ${esc(s.name)} (${r.items.length})</h2></div>
  <div class="grid grid-3">${r.items.map(cardHTML).join('') || '<p style="color:var(--muted)">Nenhum anúncio ativo.</p>'}</div>
  <div class="sec-head" style="margin-top:30px"><h2>Avaliações recebidas</h2></div>
  ${r.reviews.map((v) => `<div class="review-box" style="margin-bottom:10px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b style="font-size:14px">${esc(v.user)}</b><span style="font-size:12px;color:var(--muted)">${dt(v.created_at)}</span></div><div class="stars">${'★'.repeat(v.stars)}${'☆'.repeat(5 - v.stars)}</div>${v.text ? `<p style="font-size:14px;color:var(--muted);margin-top:6px">“${esc(v.text)}”</p>` : ''}</div>`).join('') || '<p style="color:var(--muted)">Ainda sem avaliações.</p>'}`;
});

/* ============ CHECKOUT ============ */
const startCheckout = safe(async () => {
  chkGo(1); const items = await fetchCartItems();
  if (!items.length) { toast('Seu carrinho está vazio 🛒'); return go('catalogo'); }
  $('demoNote').style.display = state.cfg.payments ? 'none' : 'block';
  const u = state.user; if (u) { if (!$('ckName').value) $('ckName').value = u.name; if (!$('ckEmail').value) $('ckEmail').value = u.email; if (!$('ckPhone').value) $('ckPhone').value = u.phone || ''; }
  $('sumItems').innerHTML = items.map((it) => `<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px"><div style="width:52px;height:52px;background:var(--bg2);border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:26px;flex-shrink:0;overflow:hidden${it.image ? `;background:url('${esc(it.image)}') center/cover no-repeat` : ''}">${it.image ? '' : esc(it.emoji)}</div><div><b style="font-size:13.5px;display:block">${esc(it.title)}</b><span style="font-size:12px;color:var(--muted)">${brl(it.price)}</span></div></div>`).join('');
  const sub = items.reduce((s, i) => s + i.price, 0); $('sumSub').textContent = brl(sub); $('sumTotal').textContent = brl(sub);
});
function chkGo(n) {
  document.querySelectorAll('#p-checkout .chk-pane').forEach((p) => p.classList.remove('on')); $('pane' + n).classList.add('on');
  const steps = $('chkSteps').children; for (let i = 0; i < 3; i++) { steps[i].classList.toggle('now', i === n - 1); steps[i].classList.toggle('done', i < n - 1); } window.scrollTo({ top: 0 });
}
function fieldOk(id, errId, ok) { $(id).classList.toggle('err', !ok); $(errId).classList.toggle('show', !ok); return ok; }
function cpfOk(raw) { const c = String(raw).replace(/\D/g, ''); if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false; for (let t = 9; t < 11; t++) { let s = 0; for (let i = 0; i < t; i++) s += +c[i] * (t + 1 - i); if (((s * 10) % 11) % 10 !== +c[t]) return false; } return true; }
function chkNext1() {
  let ok = true;
  ok = fieldOk('ckName', 'errName', $('ckName').value.trim().split(/\s+/).length >= 2) && ok;
  ok = fieldOk('ckEmail', 'errEmail', /.+@.+\..+/.test($('ckEmail').value)) && ok;
  ok = fieldOk('ckPhone', 'errPhone', $('ckPhone').value.replace(/\D/g, '').length >= 10) && ok;
  ok = fieldOk('ckCpf', 'errCpf', cpfOk($('ckCpf').value)) && ok;
  if (!$('ckTerms').checked) return toast('Aceite os termos para continuar 📜');
  if (!ok) return toast('Confira os campos destacados ⚠️'); chkGo(2);
}
function setPay(m, el) {
  state.pay = m; document.querySelectorAll('.pay-opt').forEach((e) => e.classList.remove('on')); el.classList.add('on');
  $('payPix').style.display = m === 'pix' ? 'block' : 'none'; $('payCard').style.display = m === 'card' ? 'block' : 'none'; $('payBoleto').style.display = m === 'boleto' ? 'block' : 'none';
}
function chkNext2() {
  chkGo(3); const items = state.cartItems;
  $('reviewData').innerHTML = `<div class="rv-line"><span>Itens</span><span>${items.map((i) => esc(i.title)).join(', ')}</span></div>
    <div class="rv-line"><span>Comprador</span><span>${esc($('ckName').value)} · ${esc($('ckEmail').value)}</span></div><div class="rv-line"><span>CPF</span><span>${esc($('ckCpf').value)}</span></div>
    <div class="rv-line"><span>Entrega por</span><span>${esc($('ckContact').value)}</span></div>
    <div class="rv-line"><span>Pagamento</span><span>${state.pay === 'pix' ? '⚡ Pix' : state.pay === 'card' ? '💳 Cartão (no Mercado Pago)' : '🧾 Boleto'}</span></div>
    <div class="rv-line"><span>Total</span><span style="color:var(--pink);font-weight:800">${esc($('sumTotal').textContent)}</span></div>`;
}
const finishPay = safe(async () => {
  const btn = $('finishBtn'); btn.disabled = true; btn.textContent = 'Processando…';
  try {
    const r = await api('/api/checkout', { items: state.cart, method: state.pay, buyer: { name: $('ckName').value, email: $('ckEmail').value, phone: $('ckPhone').value, cpf: $('ckCpf').value, contact: $('ckContact').value } });
    state.cart = []; saveCart(); renderCart();
    if (r.redirect) { showDone(r, 'Abrindo o ambiente seguro do Mercado Pago…'); setTimeout(() => (location.href = r.redirect), 700); } else showDone(r);
  } finally { btn.disabled = false; btn.textContent = 'Finalizar e pagar 🍒'; }
});
function showDone(r, redirectMsg) {
  document.querySelectorAll('#p-checkout .chk-pane').forEach((p) => p.classList.remove('on')); $('paneDone').classList.add('on');
  const steps = $('chkSteps').children; for (let i = 0; i < 3; i++) { steps[i].classList.add('done'); steps[i].classList.remove('now'); }
  $('doneOrder').textContent = 'Pedido ' + r.orders.map((o) => '#' + o.code).join(', ') + ' · valor ' + brl(r.total);
  if (r.status === 'paid') return donePaid();
  if (r.pix) {
    $('doneTitle').textContent = 'Pague com Pix 🍒'; $('doneMsg').textContent = 'Escaneie o QR Code ou copie o código no app do seu banco. A confirmação é automática — não feche esta página.';
    const b64 = String(r.pix.qr_b64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
    $('donePix').innerHTML = `${b64 ? `<div style="background:#fff;padding:10px;border-radius:14px;display:inline-block;margin-bottom:6px"><img alt="QR Code Pix" width="190" height="190" src="data:image/png;base64,${b64}" style="margin:auto"></div>` : ''}
      <div class="copy-code" style="max-width:520px;margin:12px auto 0"><input id="pixCode" readonly><button class="btn btn-solid btn-sm" onclick="copyPix()">Copiar código</button></div><p style="font-size:12px;color:var(--muted);margin-top:8px">Válido por 30 minutos.</p>`;
    $('pixCode').value = r.pix.qr; pollCheckout(r.code);
  } else { $('doneTitle').textContent = 'Quase lá! 🍒'; $('doneMsg').textContent = redirectMsg || 'Conclua o pagamento no Mercado Pago.'; $('donePix').innerHTML = ''; }
}
function donePaid() {
  clearInterval(state.pollT); $('doneTitle').textContent = 'Pagamento confirmado! 🍒✅'; $('doneMsg').textContent = 'O valor ficou retido pela Cherry Protege e o vendedor já foi avisado. Acompanhe a entrega no seu painel.'; $('donePix').innerHTML = '';
}
function copyPix() { const v = $('pixCode').value; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).then(() => toast('Código Pix copiado! 📋')).catch(() => { $('pixCode').select(); document.execCommand('copy'); toast('Código Pix copiado! 📋'); }); }
function pollCheckout(code) {
  clearInterval(state.pollT); let n = 0;
  state.pollT = setInterval(async () => {
    if (++n > 450) return clearInterval(state.pollT);
    try { const r = await api('/api/checkout/' + code); if (r.status === 'paid') donePaid(); else if (r.status === 'cancelled') { clearInterval(state.pollT); $('doneTitle').textContent = 'Pix expirado'; $('doneMsg').textContent = 'O tempo para pagar acabou. Volte ao carrinho e tente de novo.'; $('donePix').innerHTML = ''; } } catch {}
  }, 4000);
}
const reopenPix = safe(async (code) => { const r = await api('/api/checkout/' + code); go('checkout'); setTimeout(() => showDone(r), 50); });

/* ============ PAINÉIS — componentes ============ */
const ST = { awaiting_payment: ['wait', 'Aguardando pagamento'], paid: ['wait', 'Pago · aguardando entrega'], delivered: ['wait', 'Entregue · aguardando confirmação'], disputed: ['pink', 'Em disputa'], completed: ['ok', 'Concluído'], refunded: ['pink', 'Reembolsado'] };
const pill = (s) => `<span class="pill ${(ST[s] || ['wait'])[0]}">${esc((ST[s] || [0, s])[1])}</span>`;
function setSide(root, key) { document.querySelectorAll(root + ' .side a').forEach((a) => a.classList.toggle('on', a.dataset.t === key)); }
const tblEmpty = (t, m) => `<div class="tbl-wrap"><h3>${t}</h3><p class="tbl-pad" style="color:var(--muted)">${m}</p></div>`;
function track(o) {
  const d = [true, ['delivered', 'completed'].includes(o.status), o.status === 'completed', o.status === 'completed'];
  return `<div class="order-track">${['Pagamento retido', 'Vendedor entregou', 'Sua confirmação', 'Pagamento liberado'].map((t, i) => `<div class="track-step ${d[i] ? 'done' : ''}"><div class="dot">${d[i] ? '✓' : ''}</div>${t}</div>`).join('')}</div>`;
}
function openAct(id, type) {
  const t = { deliver: ['Como foi feita a entrega? (o comprador verá isso)', 'Confirmar entrega 📦'], dispute: ['Explique o que deu errado (a Cherry vai analisar)', 'Abrir disputa ⚖️'], review: ['Conte como foi (opcional)', 'Enviar avaliação ⭐'] }[type];
  const el = $('act-' + id); if (el.innerHTML) { el.innerHTML = ''; return; }
  el.innerHTML = `<div style="margin-top:12px">${type === 'review' ? `<select id="rs-${id}" style="margin-bottom:8px;width:100%;background:var(--bg2);border:1px solid var(--line);border-radius:10px;padding:9px 12px;color:var(--text)">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${'★'.repeat(n)} (${n})</option>`).join('')}</select>` : ''}
    <textarea id="ta-${id}" rows="3" placeholder="${t[0]}" style="width:100%;background:var(--bg2);border:1px solid var(--line);border-radius:12px;padding:11px 14px;color:var(--text);outline:none;font-family:inherit"></textarea>
    <button class="btn btn-solid btn-sm" style="margin-top:8px" onclick="sendAct(${id},'${type}')">${t[1]}</button></div>`;
}
const sendAct = safe(async (id, type) => {
  const text = $('ta-' + id).value;
  if (type === 'deliver') await api(`/api/orders/${id}/deliver`, { proof: text }); if (type === 'dispute') await api(`/api/orders/${id}/dispute`, { reason: text });
  if (type === 'review') await api(`/api/orders/${id}/review`, { stars: $('rs-' + id).value, text });
  toast('Pronto! ✅'); refreshPanel();
});
const confirmOrder = safe(async (id) => { await api(`/api/orders/${id}/confirm`, {}); toast('Entrega confirmada! Obrigado por comprar na Cherry 🍒'); refreshPanel(); });
function refreshPanel() { if ($('p-comprador').classList.contains('on')) cTab(state.cSection); else if ($('p-painelv').classList.contains('on')) vTab(state.vSection); else if ($('p-admin').classList.contains('on')) aTab(state.aSection); }
function openChat(itemId, buyerId) { state.openThread = [itemId, buyerId]; if ($('p-painelv').classList.contains('on')) vTab('chat'); else { state.cSection = 'chat'; go('comprador'); cTab('chat'); } }

/* chat */
async function chatView(target) {
  const r = await api('/api/threads'); let html = '';
  if (state.openThread) {
    const [it, by] = state.openThread; const t = await api(`/api/threads/${it}/${by}`);
    html += `<div class="tbl-wrap" style="margin-bottom:16px"><h3>💬 ${esc(t.other)} · ${esc(t.title)}</h3><div class="tbl-pad" style="display:flex;flex-direction:column;gap:8px;max-height:380px;overflow:auto" id="msgBox">
      ${t.messages.map((m) => `<div style="align-self:${m.sender_id === t.me ? 'flex-end' : 'flex-start'};max-width:80%;background:${m.sender_id === t.me ? 'var(--card2)' : 'var(--bg2)'};border:1px solid var(--line);border-radius:14px;padding:9px 13px;font-size:14px;white-space:pre-wrap">${esc(m.body)}<div style="font-size:10.5px;color:var(--muted);margin-top:3px">${dt(m.created_at)}</div></div>`).join('') || '<p style="color:var(--muted)">Nenhuma mensagem ainda. Diga oi! 🍒</p>'}</div>
      <div class="tbl-pad" style="display:flex;gap:8px;border-top:1px solid var(--line)"><input id="msgIn" maxlength="1000" placeholder="Escreva sua mensagem…" style="flex:1;background:var(--bg2);border:1px solid var(--line);border-radius:12px;padding:10px 14px;color:var(--text);outline:none" onkeydown="if(event.key==='Enter')sendMsg()"><button class="btn btn-solid btn-sm" onclick="sendMsg()">Enviar</button></div>
      <p class="tbl-pad" style="font-size:12px;color:var(--muted);padding-top:0">🚫 Nunca combine pagamento fora da Cherry — você perde a proteção.</p></div>`;
  }
  html += `<div class="tbl-wrap"><h3>Conversas</h3><div class="tbl-pad" style="display:flex;flex-direction:column;gap:10px">${r.threads.map((t) => `<div class="cart-it" style="cursor:pointer" onclick="openChat(${t.item_id},${t.buyer_id})"><div class="avatar">${esc(t.other[0].toUpperCase())}</div><div><b>${esc(t.other)} · ${esc(t.title)}</b><p style="font-size:13px;color:var(--muted)">${esc(t.last)}</p></div><span style="font-size:11px;color:var(--muted);margin-left:auto;text-align:right">${dt(t.at)}${t.unread ? `<br><span class="pill pink">${t.unread} nova(s)</span>` : ''}</span></div>`).join('') || '<p style="color:var(--muted)">Você ainda não tem conversas. Abra um anúncio e toque em “Conversar com o vendedor”.</p>'}</div></div>`;
  target.innerHTML = html; const box = $('msgBox'); if (box) box.scrollTop = box.scrollHeight;
  if (state.openThread) { clearInterval(state.threadT); state.threadT = setInterval(() => { if (!$('msgIn') || document.activeElement === $('msgIn') && $('msgIn').value) return; chatView(target).catch(() => {}); }, 9000); }
}
const sendMsg = safe(async () => { const [it, by] = state.openThread; const v = $('msgIn').value.trim(); if (!v) return; await api(`/api/threads/${it}/${by}`, { body: v }); const tgt = $('p-painelv').classList.contains('on') ? $('vBody') : $('cBody'); await chatView(tgt); $('msgIn').focus(); });

/* ============ PAINEL COMPRADOR ============ */
const cTab = safe(async (sec) => {
  state.cSection = sec; setSide('#p-comprador', sec); const B = $('cBody'); clearInterval(state.threadT);
  if (sec !== 'chat') state.openThread = null;
  if (sec === 'pedidos') {
    const { orders } = await api('/api/my/orders');
    B.innerHTML = orders.length ? `<div class="sec-head"><h2 style="font-size:22px">Meus pedidos</h2></div>` + orders.map((o) => `<div class="tbl-wrap" style="margin-bottom:14px"><div class="tbl-pad">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center"><b style="font-size:15px">${esc(o.title)}</b>${pill(o.status)}</div>
      <p style="font-size:12.5px;color:var(--muted);margin:4px 0 12px">#${esc(o.code)} · ${brl(o.price)} · ${{ pix: 'Pix', card: 'cartão', boleto: 'boleto' }[o.method]} · vendedor ${esc(o.seller.name)} · ${dt(o.created_at)}</p>
      ${['paid', 'delivered', 'completed'].includes(o.status) ? track(o) : ''}
      ${o.proof ? `<div class="escrow-box"><b>Entrega informada pelo vendedor:</b><br>${esc(o.proof)}</div>` : ''}
      ${o.status === 'delivered' ? `<p style="font-size:12.5px;color:var(--muted);margin-top:8px">Se você não fizer nada, o pagamento é liberado ao vendedor em ${dt(o.release_at)}.</p>` : ''}
      ${o.dispute ? `<div class="escrow-box" style="border-color:var(--gold);color:var(--gold)">⚖️ Disputa ${o.dispute.status === 'open' ? 'em análise' : o.dispute.status === 'refunded' ? 'decidida: reembolso' : 'decidida: pagamento liberado ao vendedor'}${o.dispute.note ? ' — ' + esc(o.dispute.note) : ''}</div>` : ''}
      <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
        ${o.status === 'awaiting_payment' ? (o.method === 'pix' ? `<button class="btn btn-solid btn-sm" onclick="reopenPix('${esc(o.checkout_code)}')">Ver QR Code Pix</button>` : o.pay_link ? `<a class="btn btn-solid btn-sm" href="${esc(o.pay_link)}">Pagar agora</a>` : '') : ''}
        ${o.status === 'delivered' ? `<button class="btn btn-solid btn-sm" onclick="confirmOrder(${o.id})">Confirmar entrega</button>` : ''}
        ${['paid', 'delivered'].includes(o.status) ? `<button class="btn btn-ghost btn-sm" onclick="openAct(${o.id},'dispute')">Abrir disputa</button>` : ''}
        ${o.status === 'completed' && !o.reviewed ? `<button class="btn btn-ghost btn-sm" onclick="openAct(${o.id},'review')">⭐ Avaliar</button>` : ''}${o.reviewed ? `<span class="pill ok">Você avaliou: ${'★'.repeat(o.reviewed)}</span>` : ''}
        <button class="btn btn-ghost btn-sm" style="border-color:var(--line);color:var(--muted)" onclick="openChat(${o.item_id},${o.buyer.id})">💬 Chat do pedido</button></div>
      <div id="act-${o.id}"></div></div></div>`).join('') : tblEmpty('Meus pedidos', 'Você ainda não comprou nada. Que tal dar uma olhada no <a style="color:var(--pink2);cursor:pointer" onclick="go(\'catalogo\')">catálogo</a>? 🍒');
  } else if (sec === 'favoritos') {
    const r = await api('/api/favorites'); B.innerHTML = r.items.length ? `<div class="sec-head"><h2 style="font-size:22px">Itens favoritados</h2></div><div class="grid grid-3">${r.items.map(cardHTML).join('')}</div>` : tblEmpty('Favoritos', 'Você ainda não favoritou nenhum item. Toque no ♥ nos anúncios para salvar aqui. 🍒');
  } else if (sec === 'chat') { await chatView(B); }
  else if (sec === 'dados') { dadosView(B); }
});
function dadosView(B) {
  const u = state.user;
  B.innerHTML = `<div class="tbl-wrap"><h3>Meus dados</h3><div class="tbl-pad"><div class="seller-line" style="background:var(--bg2);margin-top:0"><div class="avatar">${esc(u.avatar)}</div><div><b>${esc(u.name)}</b><div style="font-size:12px;color:var(--muted)">Na Cherry desde ${u.since}${u.verified ? ' · vendedor verificado' : ''}</div></div>${u.emailVerified ? '<span class="pill ok" style="margin-left:auto">E-mail verificado</span>' : '<span class="pill wait" style="margin-left:auto">E-mail não confirmado</span>'}</div>
    <div class="form-grid" style="margin-top:14px"><div class="field"><label>Nome</label><input id="dNome" maxlength="80" value="${esc(u.name)}"></div><div class="field"><label>E-mail</label><input value="${esc(u.email)}" disabled></div>
    <div class="field"><label>CPF ${u.hasCpf ? '(já cadastrado)' : ''}</label><input id="dCpf" placeholder="${u.hasCpf ? '••• salvo •••' : '000.000.000-00'}"></div><div class="field"><label>Telefone</label><input id="dTel" maxlength="20" value="${esc(u.phone)}" placeholder="(00) 00000-0000"></div>
    <div class="field full"><label>Sobre você (aparece no seu perfil de vendedor)</label><textarea id="dBio" rows="3" maxlength="300">${esc(u.bio)}</textarea></div></div>
    <button class="btn btn-solid btn-sm" style="margin-top:14px" onclick="saveDados()">Salvar alterações</button></div></div>
    <div class="tbl-wrap" style="margin-top:16px"><h3>Trocar senha</h3><div class="tbl-pad"><div class="form-grid"><div class="field"><label>Senha atual (deixe vazio se entra só com Google)</label><input id="pOld" type="password"></div><div class="field"><label>Nova senha (8+ caracteres)</label><input id="pNew" type="password"></div></div><button class="btn btn-ghost btn-sm" style="margin-top:14px" onclick="savePass()">Trocar senha</button></div></div>`;
}
const saveDados = safe(async () => { const r = await api('/api/me', { name: $('dNome').value, phone: $('dTel').value, bio: $('dBio').value, cpf: $('dCpf').value || undefined }); state.user = r.user; updateNav(); toast('Dados salvos 💾'); dadosView($(state.vSection && $('p-painelv').classList.contains('on') ? 'vBody' : 'cBody')); });
const savePass = safe(async () => { await api('/api/me/password', { oldPassword: $('pOld').value, newPassword: $('pNew').value }); $('pOld').value = $('pNew').value = ''; toast('Senha alterada 🔒'); });

/* ============ PAINEL VENDEDOR ============ */
const vTab = safe(async (sec) => {
  state.vSection = sec; setSide('#p-painelv', sec); const B = $('vBody'); clearInterval(state.threadT); if (sec !== 'chat') state.openThread = null;
  if (sec === 'inicio') {
    const d = await api('/api/my/sales');
    B.innerHTML = `<div class="dash-stats"><div class="dash-stat"><span class="em">💰</span><b>${brl(d.balance.available)}</b><span>saldo disponível</span></div><div class="dash-stat"><span class="em">⏳</span><b>${brl(d.balance.held)}</b><span>em pagamento protegido</span></div>
      <div class="dash-stat"><span class="em">📦</span><b>${d.month}</b><span>vendas (30 dias)</span></div><div class="dash-stat"><span class="em">⭐</span><b>${d.nota ? esc(d.nota) : '—'}</b><span>reputação · ${d.vendas} concluídas</span></div></div>
      ${d.orders.some((o) => o.status === 'paid') ? `<div class="escrow-box" style="margin-bottom:16px;border-color:var(--gold);color:var(--gold)">🔔 Você tem ${d.orders.filter((o) => o.status === 'paid').length} venda(s) para entregar! <a style="text-decoration:underline;cursor:pointer" onclick="vTab('vendas')">Ver vendas</a></div>` : ''}
      ${!d.verified ? `<div class="escrow-box" style="margin-bottom:16px;border-color:var(--line);color:var(--muted)">🪪 Seu perfil ainda não é <b>verificado</b>. Fale com o suporte para validar sua identidade e liberar os saques.</div>` : ''}
      <div class="tbl-wrap" style="margin-bottom:16px"><h3>Seu plano: ${esc({ prata: '🌸 Prata', ouro: '👑 Ouro', diamante: '💎 Diamante' }[d.plan])} — taxa de ${String(d.fee_pct).replace('.', ',')}% por venda</h3><div class="tbl-pad"><div style="display:flex;gap:10px;flex-wrap:wrap">${['prata', 'ouro', 'diamante'].map((p) => `<button class="btn ${p === d.plan ? 'btn-solid' : 'btn-ghost'} btn-sm" onclick="startPlan('${p}')">${{ prata: '🌸 Prata 9,99%', ouro: '👑 Ouro 11,99%', diamante: '💎 Diamante 12,99%' }[p]}</button>`).join('')}</div><p style="font-size:12px;color:var(--muted);margin-top:10px">A taxa vale para vendas feitas depois da troca.</p></div></div>
      ${d.orders.length ? salesTable(d.orders.slice(0, 5), 'Últimas vendas') : tblEmpty('Últimas vendas', 'Nenhuma venda ainda. Publique seu primeiro anúncio em “Meus anúncios”! 🍒')}
      <div class="escrow-box" style="margin-top:16px">💡 Dica: anúncios com foto real e descrição honesta vendem mais. Responda o chat rápido para ganhar reputação.</div>`;
  } else if (sec === 'anuncios') {
    const r = await api('/api/my/items');
    B.innerHTML = `<div class="tbl-wrap" style="margin-bottom:18px"><h3>Criar novo anúncio</h3><div class="tbl-pad">
      <div class="upload-zone" onclick="$('adPhoto').click()">📸 Clique para enviar uma foto real do item (opcional)<span id="photoPrev"></span></div><input type="file" id="adPhoto" accept="image/png,image/jpeg,image/webp" style="display:none" onchange="previewPhoto(this)">
      <div class="form-grid" style="margin-top:14px"><div class="field full"><label>Título do anúncio</label><input id="adTitle" maxlength="90" placeholder="Ex: Conta Genshin AR60 — 12 cinco estrelas"></div>
      <div class="field"><label>Categoria</label><select id="adCat">${state.cfg.cats.map((c) => `<option>${esc(c[1])}</option>`).join('')}</select></div><div class="field"><label>Jogo / plataforma</label><input id="adGame" maxlength="40" placeholder="Ex: Valorant"></div>
      <div class="field"><label>Preço (R$)</label><input id="adPrice" type="number" min="1" step="0.01" placeholder="0,00"></div><div class="field"><label>Estoque</label><input id="adStock" type="number" min="1" max="999" value="1"></div>
      <div class="field"><label>Prazo de entrega</label><select id="adCond"><option>Imediata</option><option>Rápida</option><option>Combinada</option></select></div><div class="field"><label>Garantia</label><input id="adGar" maxlength="60" placeholder="Ex: 7 dias"></div>
      <div class="field full"><label>Descrição</label><textarea id="adDesc" rows="3" maxlength="2000" placeholder="Descreva o item com honestidade: o que está incluso, forma de entrega e garantias."></textarea></div></div>
      <button class="btn btn-solid" style="margin-top:14px" onclick="publishAd()">Publicar anúncio — grátis</button></div></div>
      ${r.items.length ? `<div class="tbl-wrap"><h3>Meus anúncios</h3><div style="overflow:auto"><table><tr><th>Item</th><th>Preço</th><th>Estoque</th><th>Visitas</th><th>Status</th><th>Ações</th></tr>${r.items.map((i) => `<tr><td>${esc(i.emoji)} ${esc(i.title)}</td><td>${brl(i.price)}</td><td>${i.stock}</td><td>${i.views}</td><td><span class="pill ${i.status === 'active' ? 'ok' : 'wait'}">${{ active: 'Ativo', paused: 'Pausado', sold: 'Esgotado' }[i.status] || i.status}</span></td>
      <td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" onclick="setStock(${i.id},${i.stock})">Estoque</button> ${i.status === 'active' ? `<button class="btn btn-ghost btn-sm" onclick="itemStatus(${i.id},'paused')">Pausar</button>` : i.status === 'paused' ? `<button class="btn btn-ghost btn-sm" onclick="itemStatus(${i.id},'active')">Ativar</button>` : ''} <button class="btn btn-ghost btn-sm" onclick="itemStatus(${i.id},'removed')">Excluir</button></td></tr>`).join('')}</table></div></div>` : tblEmpty('Meus anúncios', 'Você ainda não tem anúncios.')}`;
  } else if (sec === 'vendas') {
    const d = await api('/api/my/sales'); B.innerHTML = '<div id="saleAct"></div>' + (d.orders.length ? salesTable(d.orders, 'Todas as vendas') + '<div class="escrow-box" style="margin-top:16px">🔒 O valor retido é liberado quando o comprador confirma a entrega — ou automaticamente depois do prazo de segurança, se não houver disputa.</div>' : tblEmpty('Todas as vendas', 'Nenhuma venda ainda.'));
  } else if (sec === 'disputas') {
    const d = await api('/api/my/sales'); const ds = d.orders.filter((o) => o.dispute);
    B.innerHTML = ds.length ? `<div class="tbl-wrap"><h3>Disputas</h3><div style="overflow:auto"><table><tr><th>Pedido</th><th>Motivo</th><th>Valor em jogo</th><th>Status</th></tr>${ds.map((o) => `<tr><td>#${esc(o.code)}</td><td>“${esc(o.dispute.reason)}”</td><td>${brl(o.price)}</td><td><span class="pill ${o.dispute.status === 'open' ? 'wait' : 'pink'}">${{ open: 'Em análise', refunded: 'Decidido: reembolso', released: 'Decidido: liberado a você' }[o.dispute.status]}</span></td></tr>`).join('')}</table></div></div><div class="escrow-box" style="margin-top:16px">⚖️ Use o chat do pedido para enviar provas (prints, vídeos, logs). Decisões são tomadas pela equipe da Cherry.</div>` : tblEmpty('Disputas', 'Nenhuma disputa aberta. 🍒');
  } else if (sec === 'chat') { await chatView(B); }
  else if (sec === 'saque') {
    const [d, w] = await Promise.all([api('/api/my/sales'), api('/api/withdrawals')]);
    B.innerHTML = `<div class="dash-stats" style="grid-template-columns:repeat(2,1fr)"><div class="dash-stat"><span class="em">💰</span><b>${brl(d.balance.available)}</b><span>disponível para saque</span></div><div class="dash-stat"><span class="em">⏳</span><b>${brl(d.balance.held)}</b><span>em pagamento protegido</span></div></div>
      ${!d.verified ? `<div class="escrow-box" style="margin-bottom:16px;border-color:var(--gold);color:var(--gold)">🪪 Para sacar, seu perfil precisa ser verificado. Fale com o suporte para validar sua identidade. <a style="text-decoration:underline;cursor:pointer" onclick="support()">Falar com suporte</a></div>` : ''}
      <div class="tbl-wrap" style="margin-bottom:16px"><h3>Solicitar saque via Pix</h3><div class="tbl-pad"><div class="form-grid"><div class="field"><label>Chave Pix</label><input id="wPix" maxlength="120" placeholder="CPF, e-mail, telefone ou aleatória"></div><div class="field"><label>Valor (R$)</label><input id="wAmt" type="number" min="10" step="0.01" value="${d.balance.available.toFixed(2)}"></div></div>
      <div style="display:flex;gap:10px;margin-top:14px;flex-wrap:wrap"><button class="btn btn-solid" onclick="withdraw('normal')">Pix Normal — grátis</button><button class="btn btn-ghost" onclick="withdraw('turbo')">Pix Turbo — taxa ${brl(state.cfg.turboFee)}</button></div><p style="font-size:12px;color:var(--muted);margin-top:10px">Mínimo R$ 10,00. Os saques são conferidos e pagos pela equipe da Cherry.</p></div></div>
      ${w.list.length ? `<div class="tbl-wrap"><h3>Histórico de saques</h3><div style="overflow:auto"><table><tr><th>Data</th><th>Valor</th><th>Tipo</th><th>Status</th></tr>${w.list.map((x) => `<tr><td>${dt(x.created_at)}</td><td>${brl(x.amount)}</td><td>${x.type === 'turbo' ? 'Turbo' : 'Normal'}</td><td><span class="pill ${x.status === 'paid' ? 'ok' : x.status === 'pending' ? 'wait' : 'pink'}">${{ pending: 'Em análise', paid: 'Pago', rejected: 'Recusado (valor devolvido)' }[x.status]}</span></td></tr>`).join('')}</table></div></div>` : ''}`;
  }
});
function salesTable(list, title) {
  return `<div class="tbl-wrap"><h3>${title}</h3><div style="overflow:auto"><table><tr><th>Pedido</th><th>Item</th><th>Comprador</th><th>Valor</th><th>Taxas</th><th>Você recebe</th><th>Status</th><th>Ação</th></tr>${list.map((o) => `<tr><td>#${esc(o.code)}</td><td>${esc(o.title)}</td><td>${esc(o.buyer.name)}</td><td>${brl(o.price)}</td><td>${brl(o.fee + o.mp_fee)}</td><td><b style="color:var(--green)">${brl(o.net)}</b></td>
    <td>${pill(o.status)}</td><td style="white-space:nowrap">${o.status === 'paid' ? `<button class="btn btn-solid btn-sm" onclick="saleDeliver(${o.id})">Marcar entregue</button> ` : ''}<button class="btn btn-ghost btn-sm" onclick="openChat(${o.item_id},${o.buyer.id})">💬 Chat</button></td></tr>`).join('')}</table></div></div>`;
}
function saleDeliver(id) { const t = $('saleAct') || $('vBody'); window.scrollTo({ top: 0 }); if (!$('saleAct')) { vTab('vendas').then(() => saleDeliver(id)); return; } $('saleAct').innerHTML = `<div class="tbl-wrap" style="margin-bottom:16px"><h3>Marcar entrega</h3><div class="tbl-pad"><div id="act-${id}"></div></div></div>`; openAct(id, 'deliver'); }
const publishAd = safe(async () => {
  const img = state.adImage || ''; await api('/api/items', { title: $('adTitle').value, cat: $('adCat').value, game: $('adGame').value, price: $('adPrice').value, stock: $('adStock').value, cond: $('adCond').value, garantia: $('adGar').value, desc: $('adDesc').value, image: img });
  state.adImage = ''; toast('Anúncio publicado! 🍒✨'); vTab('anuncios');
});
const itemStatus = safe(async (id, status) => { if (status === 'removed' && !confirm('Excluir este anúncio?')) return; await api(`/api/items/${id}/status`, { status }); toast('Anúncio atualizado ✅'); vTab('anuncios'); });
const setStock = safe(async (id, cur) => { const n = prompt('Novo estoque:', cur); if (n === null) return; await api(`/api/items/${id}/stock`, { stock: n }); toast('Estoque atualizado ✅'); vTab('anuncios'); });
const withdraw = safe(async (type) => { await api('/api/withdrawals', { type, pix_key: $('wPix').value, amount: $('wAmt').value }); toast('Saque solicitado! 🏦'); vTab('saque'); });
function previewPhoto(inp) {
  const f = inp.files[0]; if (!f) return; const rd = new FileReader();
  rd.onload = (e) => { const im = new Image(); im.onload = () => { const m = 900, k = Math.min(1, m / Math.max(im.width, im.height)); const cv = document.createElement('canvas'); cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); state.adImage = cv.toDataURL('image/jpeg', 0.82); $('photoPrev').innerHTML = `<img src="${state.adImage}" alt="prévia">`; }; im.onerror = () => toast('Imagem inválida.'); im.src = e.target.result; };
  rd.readAsDataURL(f);
}

/* ============ ADMIN ============ */
const aTab = safe(async (sec) => {
  state.aSection = sec; setSide('#p-admin', sec); const B = $('aBody');
  if (sec === 'resumo') {
    const o = await api('/api/admin/overview');
    B.innerHTML = `<div class="dash-stats"><div class="dash-stat"><span class="em">💸</span><b>${brl(o.fees)}</b><span>suas taxas (vendas concluídas)</span></div><div class="dash-stat"><span class="em">🔒</span><b>${brl(o.held)}</b><span>retido em escrow agora</span></div><div class="dash-stat"><span class="em">🏦</span><b>${brl(o.owed)}</b><span>saldo dos vendedores (a pagar)</span></div><div class="dash-stat"><span class="em">🧾</span><b>${brl(o.gmv)}</b><span>volume vendido (concluído)</span></div></div>
      <div class="dash-stats"><div class="dash-stat"><span class="em">⚖️</span><b>${o.disputes}</b><span>disputas abertas</span></div><div class="dash-stat"><span class="em">🏧</span><b>${o.withdrawals}</b><span>saques pendentes</span></div><div class="dash-stat"><span class="em">📦</span><b>${o.orders_open}</b><span>pedidos em andamento</span></div><div class="dash-stat"><span class="em">👥</span><b>${o.users}</b><span>usuários · ${o.items} anúncios ativos</span></div></div>
      <div class="escrow-box" style="border-color:${o.mp ? 'var(--green)' : 'var(--gold)'};color:${o.mp ? 'var(--green)' : 'var(--gold)'}">${o.mp ? '✅ Mercado Pago ligado.' : '⚠️ Mercado Pago NÃO configurado — ninguém consegue comprar. Preencha MP_ACCESS_TOKEN no .env.'}<br>${o.google ? '✅ Login com Google ligado.' : '⚠️ Login com Google NÃO configurado (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET no .env).'}</div>`;
  } else if (sec === 'pedidos') {
    const { orders } = await api('/api/admin/orders'); B.innerHTML = `<div class="tbl-wrap"><h3>Pedidos</h3><div style="overflow:auto"><table><tr><th>Pedido</th><th>Item</th><th>Comprador</th><th>Vendedor</th><th>Valor</th><th>Sua taxa</th><th>Status</th><th>Data</th></tr>${orders.map((o) => `<tr><td>#${esc(o.code)}</td><td>${esc(o.title)}</td><td>${esc(o.buyer.name)}</td><td>${esc(o.seller.name)}</td><td>${brl(o.price)}</td><td>${brl(o.fee)}</td><td>${pill(o.status)}</td><td>${dt(o.created_at)}</td></tr>`).join('') || '<tr><td colspan="8" style="color:var(--muted)">Sem pedidos.</td></tr>'}</table></div></div>`;
  } else if (sec === 'disputas') {
    const { disputes } = await api('/api/admin/disputes');
    B.innerHTML = disputes.length ? disputes.map((d) => `<div class="tbl-wrap" style="margin-bottom:14px"><div class="tbl-pad"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>#${esc(d.code)} · ${esc(d.title)} · ${brl(d.price)}</b><span class="pill ${d.status === 'open' ? 'wait' : 'ok'}">${{ open: 'Aberta', refunded: 'Reembolsada', released: 'Liberada ao vendedor' }[d.status]}</span></div>
      <p style="font-size:13.5px;margin:10px 0"><b>Motivo do comprador:</b> “${esc(d.reason)}”</p>${d.proof ? `<p style="font-size:13.5px;margin-bottom:10px"><b>Entrega informada pelo vendedor:</b> ${esc(d.proof)}</p>` : '<p style="font-size:13.5px;margin-bottom:10px;color:var(--muted)">Vendedor ainda não informou entrega.</p>'}
      <details class="faq-item"><summary>Ver conversa do pedido (${d.thread.length})</summary><div style="padding:0 20px 16px;font-size:13px;color:var(--muted)">${d.thread.map((m) => `<p style="padding:0 0 6px">[${dt(m.created_at)}] ${esc(m.body)}</p>`).join('') || 'Sem mensagens.'}</div></details>
      ${d.status === 'open' ? `<textarea id="dn-${d.id}" rows="2" placeholder="Nota da decisão (o comprador e o vendedor veem)" style="width:100%;margin-top:10px;background:var(--bg2);border:1px solid var(--line);border-radius:12px;padding:10px 14px;color:var(--text);font-family:inherit"></textarea>
      <div style="display:flex;gap:10px;margin-top:10px;flex-wrap:wrap"><button class="btn btn-solid btn-sm" onclick="decideDispute(${d.id},'refund')">Reembolsar comprador</button><button class="btn btn-ghost btn-sm" onclick="decideDispute(${d.id},'release')">Liberar ao vendedor</button></div>` : d.note ? `<p style="font-size:13px;color:var(--muted)">Nota: ${esc(d.note)}</p>` : ''}</div></div>`).join('') : tblEmpty('Disputas', 'Nenhuma disputa. 🍒');
  } else if (sec === 'saques') {
    const { list } = await api('/api/admin/withdrawals');
    B.innerHTML = `<div class="tbl-wrap"><h3>Saques de vendedores</h3><div style="overflow:auto"><table><tr><th>Data</th><th>Vendedor</th><th>Chave Pix</th><th>Valor</th><th>Pagar</th><th>Status</th><th>Ação</th></tr>${list.map((w) => `<tr><td>${dt(w.created_at)}</td><td>${esc(w.name)}<br><span style="font-size:11px;color:var(--muted)">${esc(w.email)}</span></td><td style="font-family:monospace;font-size:12.5px">${esc(w.pix_key)}</td><td>${brl(w.amount)}</td><td><b style="color:var(--green)">${brl(w.pay)}</b> ${w.type === 'turbo' ? '<span class="pill pink">Turbo</span>' : ''}</td><td><span class="pill ${w.status === 'paid' ? 'ok' : w.status === 'pending' ? 'wait' : 'pink'}">${{ pending: 'Pendente', paid: 'Pago', rejected: 'Recusado' }[w.status]}</span></td>
      <td style="white-space:nowrap">${w.status === 'pending' ? `<button class="btn btn-solid btn-sm" onclick="decideWd(${w.id},'paid')">Já paguei</button> <button class="btn btn-ghost btn-sm" onclick="decideWd(${w.id},'reject')">Recusar</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" style="color:var(--muted)">Sem saques.</td></tr>'}</table></div></div><div class="escrow-box" style="margin-top:16px">Faça o Pix manualmente no seu banco/Mercado Pago para a chave indicada, depois clique em “Já paguei”.</div>`;
  } else if (sec === 'usuarios') {
    const { users } = await api('/api/admin/users');
    B.innerHTML = `<div class="tbl-wrap"><h3>Usuários</h3><div style="overflow:auto"><table><tr><th>Nome</th><th>E-mail</th><th>Plano</th><th>Vendas</th><th>Desde</th><th>Situação</th><th>Ações</th></tr>${users.map((u) => `<tr><td>${esc(u.name)} ${u.isAdmin ? '<span class="pill pink">admin</span>' : ''}</td><td>${esc(u.email)} ${u.google ? '🔵' : ''}</td><td>${esc(u.plan)}</td><td>${u.sales}</td><td>${dt(u.created_at)}</td><td>${u.banned ? '<span class="pill pink">Banido</span>' : u.verified ? '<span class="pill ok">Verificado</span>' : '<span class="pill wait">Comum</span>'}</td>
      <td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" onclick="userFlag(${u.id},'verified',${u.verified ? 0 : 1})">${u.verified ? 'Tirar selo' : 'Verificar'}</button> ${u.isAdmin ? '' : `<button class="btn btn-ghost btn-sm" onclick="userFlag(${u.id},'banned',${u.banned ? 0 : 1})">${u.banned ? 'Desbanir' : 'Banir'}</button>`}</td></tr>`).join('')}</table></div></div>`;
  } else if (sec === 'anuncios') {
    const { items } = await api('/api/admin/items');
    B.innerHTML = `<div class="tbl-wrap"><h3>Anúncios</h3><div style="overflow:auto"><table><tr><th>Item</th><th>Vendedor</th><th>Preço</th><th>Status</th><th>Ações</th></tr>${items.map((i) => `<tr><td><a style="color:var(--pink2);cursor:pointer" onclick="openItem(${i.id})">${esc(i.title)}</a></td><td>${esc(i.seller_name)}</td><td>${brl(i.price)}</td><td><span class="pill ${i.status === 'active' ? 'ok' : 'wait'}">${esc(i.status)}</span> ${i.featured ? '⭐' : ''}</td>
      <td style="white-space:nowrap"><button class="btn btn-ghost btn-sm" onclick="itemFlag(${i.id},'featured',${i.featured ? 0 : 1})">${i.featured ? 'Tirar destaque' : 'Destacar'}</button> <button class="btn btn-ghost btn-sm" onclick="itemFlag(${i.id},'status','${i.status === 'active' ? 'paused' : 'active'}')">${i.status === 'active' ? 'Pausar' : 'Ativar'}</button> <button class="btn btn-ghost btn-sm" onclick="itemFlag(${i.id},'status','removed')">Remover</button></td></tr>`).join('') || '<tr><td colspan="5" style="color:var(--muted)">Sem anúncios.</td></tr>'}</table></div></div>`;
  } else if (sec === 'logs') {
    const { log } = await api('/api/admin/log'); B.innerHTML = `<div class="tbl-wrap"><h3>Registro técnico (erros do Mercado Pago/webhook)</h3><div style="overflow:auto"><table><tr><th>Quando</th><th>Tipo</th><th>Detalhe</th></tr>${log.map((l) => `<tr><td>${dt(l.at)}</td><td>${esc(l.kind)}</td><td style="font-size:12px;word-break:break-all">${esc(l.info)}</td></tr>`).join('') || '<tr><td colspan="3" style="color:var(--muted)">Nada registrado. 🍒</td></tr>'}</table></div></div>`;
  }
});
const decideDispute = safe(async (id, decision) => { if (!confirm(decision === 'refund' ? 'Reembolsar o comprador? (o dinheiro volta pelo Mercado Pago)' : 'Liberar o pagamento ao vendedor?')) return; await api(`/api/admin/disputes/${id}/decide`, { decision, note: ($('dn-' + id) || {}).value || '' }); toast('Decisão registrada ✅'); aTab('disputas'); });
const decideWd = safe(async (id, decision) => { await api(`/api/admin/withdrawals/${id}/decide`, { decision }); toast('Saque atualizado ✅'); aTab('saques'); });
const userFlag = safe(async (id, flag, value) => { await api(`/api/admin/users/${id}/flag`, { flag, value }); toast('Usuário atualizado ✅'); aTab('usuarios'); });
const itemFlag = safe(async (id, flag, value) => { await api(`/api/admin/items/${id}/flag`, { flag, value }); toast('Anúncio atualizado ✅'); aTab('anuncios'); });

/* ============ AJUDA ============ */
const FAQ = [
  { k: 'compras', q: 'Como faço uma compra?', a: 'Escolha o anúncio, toque em Comprar com proteção, preencha seus dados, escolha a forma de pagamento e finalize. O pedido aparece no painel do comprador com a linha do tempo da entrega.' },
  { k: 'compras', q: 'Quanto tempo leva para receber?', a: 'Depende do tipo de entrega do anúncio: Imediata (minutos), Rápida (algumas horas) ou Combinada (prazo combinado no chat). O prazo está visível em todos os anúncios.' },
  { k: 'pagamento', q: 'O pagamento é seguro?', a: 'Sim. Seu dinheiro fica retido pela Cherry Protege e só é liberado ao vendedor quando você confirma que recebeu o item como anunciado (ou quando o prazo de segurança termina sem disputa).' },
  { k: 'pagamento', q: 'O pagamento vai direto para o vendedor?', a: 'Não. Ele fica retido com a Cherry durante todo o processo. Por isso, nunca pague por fora: sem a intermediação, não há proteção nem reembolso.' },
  { k: 'pagamento', q: 'Quais as formas de pagamento?', a: 'Pix (confirmação em segundos), cartão de crédito em até 3x e boleto bancário (até 3 dias úteis), tudo processado pelo Mercado Pago. Seus dados de cartão nunca passam por este site.' },
  { k: 'vendas', q: 'Quanto custa vender?', a: 'Anunciar é grátis. A taxa só existe quando você vende: 9,99% no Prata, 11,99% no Ouro e 12,99% no Diamante. A taxa do gateway de pagamento também é descontada do valor da venda.' },
  { k: 'vendas', q: 'Quando e como recebo o dinheiro?', a: 'Após a confirmação do comprador (ou ao fim do prazo de segurança sem disputa), o valor vira saldo disponível no seu painel. Daí você pede o saque via Pix — normal (grátis) ou Turbo (com taxa fixa).' },
  { k: 'seguranca', q: 'Como reconheço um golpe?', a: 'Desconfie de qualquer pedido de pagamento por fora (Pix direto, “presente”, contato por WhatsApp antes da compra). Todo contato e pagamento devem acontecer dentro da Cherry.' },
  { k: 'seguranca', q: 'Como funciona a disputa?', a: 'Você abre a disputa no pedido enquanto ele estiver aguardando sua confirmação. As duas partes enviam provas pelo chat do pedido e a equipe da Cherry decide. O valor fica retido até a decisão.' },
  { k: 'conta', q: 'Por que verificar minha identidade?', a: 'Vendedores verificados ganham o selo na loja e liberam o saque. Fale com o suporte para validar seu perfil. Seus dados são tratados conforme a LGPD.' },
  { k: 'conta', q: 'Esqueci minha senha, e agora?', a: 'Se você criou a conta com o Google, é só entrar de novo com o Google. Se usou e-mail e senha, fale com o suporte pelo botão “Falar com suporte”.' },
];
$('faqList').innerHTML = FAQ.map((f, i) => `<details class="faq-item" id="faq${i}" data-k="${f.k}"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('');
function jumpFaq(k) { document.querySelectorAll('.faq-item[data-k]').forEach((d) => (d.open = d.dataset.k === k)); $('faqList').scrollIntoView({ behavior: 'smooth' }); }

/* ============ INICIALIZAÇÃO ============ */
(async function init() {
  try { state.cfg = await api('/api/config'); } catch { toast('Sem conexão com o servidor.'); }
  buildCats();
  try { state.user = (await api('/api/me')).user; } catch {}
  if (state.user) await loadFavs();
  updateNav(); renderCart();
  const qs = new URLSearchParams(location.search);
  if (qs.get('erro') === 'google') toast('Não foi possível entrar com o Google. Tente de novo.');
  if (qs.get('pago')) { toast('Pagamento recebido! Estamos confirmando com o Mercado Pago… 🍒'); state.cSection = 'pedidos'; api('/api/checkout/' + qs.get('pago').replace(/[^A-Z0-9]/g, '')).catch(() => {}); }
  if (qs.get('falha')) toast('O pagamento não foi concluído. Você pode tentar de novo em “Meus pedidos”.');
  if (qs.toString()) history.replaceState(null, '', location.pathname + location.hash);
  router();
})();
