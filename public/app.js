'use strict';
/* Vinco — JavaScript puro, sem bibliotecas. */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');

// Estado do arrastar e soltar (ver "Arrastar e soltar")
const drag = { active: false, pending: null, suppressUntil: 0 };
const COLORS = {
  coral: '#FF6B6B', sky: '#87CEEB', sage: '#A8D5BA', crease: '#F0C987', steel: '#4A4A4A', fold: '#B0B0B0',
};
const CAT_ICONS = ['folder', 'users', 'video', 'book', 'box', 'code', 'briefcase', 'calendar', 'mail', 'chat',
  'chart', 'wallet', 'shield', 'cloud', 'database', 'terminal', 'globe', 'server', 'star', 'link'];
const TYPE_LABEL = { url: 'web', doc: 'docs', docker: 'docker', file: 'arquivo' };
const TEXT_EXT = /\.(md|markdown|txt)$/i;
const fileHref = (abs) => '/files' + encPath(abs.startsWith('/') ? abs : '/' + abs);
const MD_EXT = /\.(md|markdown)$/i;

const state = {
  categories: [],
  links: [],
  docker: null,
  docs: [],          // todos os arquivos de todas as fontes (lista plana)
  sources: [],
  sourceFiles: {},
  sourceFilter: {},
  sourceExpanded: {},
  docsRoot: '',
  docAllowed: [],
  projects: [],
  health: {},
  filter: 'all',
  host: '',
};

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */
async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = `${icon(kind === 'err' ? 'alert' : 'check')}<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity 200ms'; el.style.opacity = '0'; }, 2600);
  setTimeout(() => el.remove(), 2900);
}

const thisHost = () => `${location.protocol}//${location.hostname}`;

function resolveUrl(link) {
  const u = link.url.trim();
  if (link.type === 'file') return fileHref(u);
  if (/^:\d+/.test(u)) return thisHost() + u;
  return u;
}

function hostOf(url) {
  if (/^:\d+/.test(url)) return `${location.hostname}${url}`;
  try {
    const u = new URL(url);
    if (u.protocol.startsWith('http')) return u.host + (u.pathname !== '/' ? u.pathname : '');
    return `${u.protocol}//${u.host}${u.pathname}`.replace(/\/$/, '');
  } catch { return url; }
}

function initials(name) {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).replace(/^./, (c) => c.toUpperCase());
  return (words[0][0] + words[1][0]).toUpperCase();
}

function tileStyle(color) {
  const bg = COLORS[color] || COLORS.coral;
  const fg = color === 'steel' ? '#FAFAFA' : '#1A1A1A';
  return `background:${bg};color:${fg}`;
}

// Nome legível a partir de nomes técnicos: "minha-loja-api" -> "Minha Loja Api"
const prettify = (v) => String(v || '').replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
// Nome de um projeto compose: o que o usuário deu, o do próprio Vinco ou o da pasta
function projectTitle(project, dir) {
  const reg = dir ? state.projects.find((p) => p.path === dir) : null;
  if (reg?.name) return reg.name;
  const label = state.docker?.containers.find((c) => (project ? c.project === project : c.workdir === dir) && c.projectLabel)?.projectLabel;
  return label || prettify(project || (dir || '').split('/').pop());
}
const containerLabel = (c) => c.alias || (c.project && c.service ? prettify(c.service) : c.name);
const catOf = (id) => state.categories.find((c) => c.id === id);
const isExternal = (href) => /^https?:\/\//i.test(href);
// Losango de status de um link: clicar verifica de novo
const healthDot = (l, h) => (h ? `<span class="dot ${h.cls}" data-recheck="${l.id}" title="${esc(h.title)} · clique para verificar de novo"></span>` : '');
const linkAttrs = (href) => (isExternal(href) ? `href="${esc(href)}" target="_blank" rel="noopener"` : `href="${esc(href)}"`);

function linkHealth(link) {
  const url = link.url.trim();
  const portMatch = url.match(/^:(\d+)/);
  if (portMatch && state.docker?.available) {
    const port = Number(portMatch[1]);
    const c = state.docker.containers.find((x) => x.ports.some((p) => p.public === port));
    if (!c) return { cls: 'idle', title: 'Nenhum container nesta porta' };
    return c.state === 'running' ? { cls: c.health === 'unhealthy' ? 'err' : 'ok', title: `${c.name}: ${c.status}` } : { cls: 'err', title: `${c.name}: parado` };
  }
  const h = state.health[url];
  if (!isExternal(url)) return null;
  if (isLocalUrl(url) && !onThisPc()) return { cls: 'idle', title: 'Endereço do PC: verificado só no próprio PC' };
  if (!h) return { cls: 'idle', title: 'Verificando…' };
  if (h.ok) return { cls: h.ms > 2500 ? 'warn' : 'ok', title: `${h.code ? `HTTP ${h.code}` : 'Respondeu'} · ${h.ms} ms` };
  return { cls: 'err', title: h.code ? `HTTP ${h.code}` : `Sem resposta (${h.error || 'offline'})` };
}

function copy(text, msg = 'Endereço copiado') {
  const done = () => toast(msg);
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } catch { toast('Não foi possível copiar', 'err'); }
  ta.remove();
}

/* ------------------------------------------------------------------ */
/* Carregamento de dados                                               */
/* ------------------------------------------------------------------ */
async function loadState() {
  const s = await api('/api/state');
  state.categories = s.categories;
  state.links = s.links;
  state.host = s.host;
}
async function loadDocker() {
  try {
    state.docker = await api('/api/docker');
    $('#statLive').classList.toggle('off', !state.docker.available);
  } catch {
    state.docker = { available: false, error: 'Servidor indisponível', containers: [] };
    $('#statLive').classList.add('off');
  }
}
async function loadProjects() {
  try { state.projects = (await api('/api/projects')).projects; } catch { state.projects = []; }
}
async function loadDocs(fresh = false) {
  try {
    const [meta, files] = await Promise.all([api('/api/docsources'), api(`/api/docsources/files${fresh ? '?fresh=1' : ''}`)]);
    state.sources = meta.sources;
    state.docsRoot = meta.root;
    state.docAllowed = meta.allowed;
    state.sourceFiles = files;
    state.docs = meta.sources.flatMap((src) => (files[src.id]?.files || []).map((f) => ({ ...f, src })));
  } catch { state.docs = []; }
}
async function loadHealth() {
  try { state.health = await api('/api/health'); render(false); } catch { /* sem rede */ }
  await checkLocalLinks();
}

// Endereços "localhost": o servidor roda num container e não alcança o PC, então quem verifica é a página.
// Só faz sentido quando a página está aberta no próprio PC (no celular, localhost seria o celular).
const isLocalUrl = (u) => /^https?:\/\/(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(u);
const onThisPc = () => /^(localhost|127(\.\d+){3}|\[::1\])$/.test(location.hostname);

async function probeLocal(url) {
  const t0 = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    // no-cors: não dá para ler a resposta, mas dá para saber se o endereço respondeu
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal });
    return { ok: true, code: null, ms: Math.round(performance.now() - t0) };
  } catch (e) {
    return { ok: false, code: 0, ms: Math.round(performance.now() - t0), error: e.name === 'AbortError' ? 'timeout' : 'offline' };
  } finally { clearTimeout(timer); }
}

async function checkLocalLinks() {
  if (!onThisPc()) return;
  const urls = [...new Set(state.links.map((l) => l.url.trim()).filter(isLocalUrl))];
  if (!urls.length) return;
  const results = await Promise.all(urls.map(async (u) => [u, await probeLocal(u)]));
  state.health = { ...state.health, ...Object.fromEntries(results) };
  render(false);
}

// Verificar de novo um link (clique no losango ou "Verificar de novo" no menu)
async function recheck(l) {
  const url = l.url.trim();
  if (/^:\d+/.test(url)) { await loadDocker(); render(false); return toast('Status atualizado'); }
  if (!isExternal(url)) return;
  if (isLocalUrl(url) && !onThisPc()) return toast('Endereço do PC: só dá para verificar no próprio PC', 'err');
  state.health = { ...state.health, [url]: undefined };
  render(false);
  try {
    const r = isLocalUrl(url) ? await probeLocal(url) : (await api(`/api/health?url=${encodeURIComponent(url)}`))[url];
    state.health = { ...state.health, [url]: r };
    render(false);
    toast(r.ok ? `${l.name}: no ar` : `${l.name}: continua sem resposta`, r.ok ? undefined : 'err');
  } catch (e) { toast(e.message, 'err'); }
}

/* ------------------------------------------------------------------ */
/* Renderização                                                        */
/* ------------------------------------------------------------------ */
let lastSignature = '';

function render(animate = true) {
  if (drag.active) return; // redesenha ao soltar
  renderNav();
  renderStats();
  renderChips();
  const isDocs = state.filter === 'docs';
  const isSettings = state.filter === 'settings';
  const pagePlugin = state.filter.startsWith('plugin:') ? state.plugins.find((x) => x.id === state.filter.slice(7) && x.enabled && x.page) : null;
  if (state.filter.startsWith('plugin:') && !pagePlugin && state.plugins.length) { state.filter = 'all'; return render(animate); }
  $('#wiki').hidden = !isDocs;
  $('#settings').hidden = !isSettings;
  $('#pluginPage').hidden = !pagePlugin;
  $('#board').hidden = isDocs || isSettings || !!pagePlugin;
  $('#favorites').hidden = isDocs || isSettings || !!pagePlugin;
  if (pagePlugin) {
    showPluginPage(pagePlugin);
    lastSignature = '';
    return;
  }
  if (isSettings) {
    renderSettings();
    lastSignature = '';
    return;
  }
  if (isDocs) {
    wikiRender();
    lastSignature = '';
    return;
  }
  const sig = JSON.stringify([state.filter, state.categories, state.links, state.docker, state.sources, state.docs.length, state.docs[0]?.mtime, state.health, state.projects, [...runningJobs.keys()]]);
  if (!animate && sig === lastSignature) return;
  lastSignature = sig;
  const board = $('#board');
  board.classList.toggle('settled', !animate);
  renderFavorites(animate);
  const cards = [];
  const f = state.filter;
  if (f === 'all') {
    state.categories.forEach((c) => cards.push(categoryCard(c)));
    const strip = dockerStrip();
    if (strip) cards.push({ full: true, html: strip });
  } else if (f === 'fav') {
    if (!state.links.some((l) => l.pinned)) cards.push(emptyCard('star', 'Nenhum favorito ainda', 'Use o menu de qualquer link para fixá-lo aqui.'));
  } else if (f === 'docker') {
    cards.push(...dockerCards());
  } else if (f.startsWith('cat:')) {
    const c = catOf(Number(f.slice(4)));
    if (c) cards.push({ full: true, html: categoryTiles(c) }); else state.filter = 'all';
  }
  board.innerHTML = cards.map((item, i) => {
    const full = typeof item === 'object';
    return `<div class="card-wrap${full ? ' full' : ''}" style="animation-delay:${animate ? i * 80 : 0}ms${animate ? '' : ';animation:none;opacity:1'}">${full ? item.html : item}</div>`;
  }).join('');
}

function renderNav() {
  const f = state.filter;
  const count = (id) => state.links.filter((l) => l.category_id === id).length;
  const running = state.docker?.running ?? 0;
  const item = (filter, ico, label, extra = '') =>
    `<button type="button" class="side-item${f === filter ? ' active' : ''}" data-filter="${filter}">${ico}${esc(label)}${extra}</button>`;
  $('#sideNav').innerHTML = [
    item('all', icon('grid'), 'Painel'),
    item('fav', icon('star'), 'Favoritos', `<span class="count">${favItems().length}</span>`),
    ...state.plugins.filter((x) => x.enabled && x.page).map((x) => item(`plugin:${x.id}`, icon(x.page.icon), x.page.title, x.page.badge ? `<span class="count">${x.badge}</span>` : '')),
    '<div class="side-label">Categorias</div>',
    ...state.categories.map((c) => item(`cat:${c.id}`, `<span class="swatch" style="background:${COLORS[c.color] || COLORS.coral}"></span>`, c.name, `<span class="count">${count(c.id)}</span>`)),
    '<div class="side-label">Sistema</div>',
    item('docker', icon('box'), 'Docker', `<span class="count">${running}</span>`),
    item('docs', icon('book'), 'Documentação', `<span class="count">${state.docs.length}</span>`),
  ].join('');
  $$('.bottom-nav [data-filter]').forEach((b) => b.classList.toggle('active', b.dataset.filter === f));
  $('#sideSettings').classList.toggle('active', f === 'settings');
}

function renderChips() {
  const f = state.filter;
  const chip = (filter, label) => `<button type="button" class="chip${f === filter ? ' active' : ''}" data-filter="${filter}" role="tab" aria-selected="${f === filter}">${esc(label)}</button>`;
  $('#chips').innerHTML = [chip('all', 'Tudo'), chip('fav', 'Favoritos'), ...state.plugins.filter((x) => x.enabled && x.page).map((x) => chip(`plugin:${x.id}`, x.page.title)), ...state.categories.map((c) => chip(`cat:${c.id}`, c.name)), chip('docker', 'Docker'), chip('docs', 'Docs')].join('');
  const titles = { all: 'Serviços', fav: 'Favoritos', docker: 'Docker', docs: 'Documentação', settings: 'Configurações' };
  const plug = f.startsWith('plugin:') ? state.plugins.find((x) => x.id === f.slice(7)) : null;
  $('#pageTitle').textContent = titles[f] || plug?.page?.title || catOf(Number(f.slice(4)))?.name || 'Serviços';
}

function renderStats() {
  $('#statHost').textContent = state.host || location.hostname;
  $('#statDocker').textContent = state.docker?.version || (state.docker?.available === false ? 'off' : '—');
  $('#statRunning').textContent = state.docker?.running ?? 0;
  $('#statTotal').textContent = state.docker?.total ?? 0;
  $('#statLinks').textContent = state.links.length;
}

// Favoritos na ordem própria (arrastar e soltar). Um grupo aparece uma vez só, com um botão por link
function favItems() {
  const pinned = state.links.filter((l) => l.pinned)
    .sort((a, b) => a.fav_position - b.fav_position || a.position - b.position || a.id - b.id);
  const seen = new Set();
  const items = [];
  pinned.forEach((l) => {
    const k = groupKey(l);
    if (k) {
      const key = `${l.category_id}|${k}`;
      if (seen.has(key)) return;
      seen.add(key);
      const members = state.links.filter((x) => x.category_id === l.category_id && groupKey(x) === k);
      if (members.length > 1) return items.push({ group: l.group_name.trim(), cat: l.category_id, links: members });
    }
    items.push({ link: l });
  });
  return items;
}

function renderFavorites(animate) {
  const show = state.filter === 'all' || state.filter === 'fav';
  const items = show ? favItems() : [];
  const delay = (i) => `animation-delay:${animate ? i * 50 : 0}ms${animate ? '' : ';animation:none;opacity:1'}`;
  const tiles = items.map((it, i) => {
    if (it.group) {
      const c = catOf(it.cat);
      return `<div class="fav fav-group" data-sort="${sortIds(it.links)}" style="--cat:${COLORS[c?.color] || COLORS.coral};${delay(i)}">
        <div class="fav-main">
          <span class="mono-tile" style="${tileStyle(c?.color)}">${esc(initials(it.group))}</span>
          <div><div class="fav-name">${esc(it.group)}</div>${envButtons(it.links)}</div>
        </div>
        ${groupMore(it)}
      </div>`;
    }
    const l = it.link;
    const c = catOf(l.category_id);
    const href = resolveUrl(l);
    const h = linkHealth(l);
    return `<div class="fav" data-sort="${l.id}" style="--cat:${COLORS[c?.color] || COLORS.coral};${delay(i)}">
      <a class="fav-main" ${linkAttrs(href)} data-link="${l.id}">
        <span class="mono-tile" style="${tileStyle(c?.color)}">${esc(initials(l.name))}</span>
        <div><div class="fav-name">${esc(l.name)}</div><div class="fav-host" title="${esc(hostOf(l.url))}">${esc(c?.name || '')} · ${esc(hostOf(l.url))}</div></div>
      </a>
      ${healthDot(l, h)}
      <button type="button" class="icon-btn more" data-menu="link" data-id="${l.id}" aria-label="Ações de ${esc(l.name)}" aria-haspopup="menu">${icon('more')}</button>
    </div>`;
  }).join('');
  const box = $('#favorites');
  box.dataset.sortList = 'fav';
  box.innerHTML = items.length ? `<div class="section-label fav-label">${icon('star')}Favoritos <span class="section-count mono">${items.length}</span></div>${tiles}` : '';
}

function emptyCard(ico, title, text, action = '') {
  return `<div class="card"><div class="card-empty">${icon(ico)}<strong>${esc(title)}</strong><br>${esc(text)}${action}</div></div>`;
}

function linkRow(l, color) {
  const href = resolveUrl(l);
  const h = linkHealth(l);
  return `<li class="row" data-link="${l.id}" data-sort="${l.id}">
    <a class="row-main" ${linkAttrs(href)} data-link="${l.id}">
      <span class="mono-tile" style="${tileStyle(color)}">${esc(initials(l.name))}</span>
      <span class="row-text">
        <span class="row-name"><span>${esc(l.name)}</span>${l.pinned ? icon('star', 'pin') : ''}</span>
        <span class="row-sub" title="${esc(l.description ? `${l.description}\n${hostOf(l.url)}` : hostOf(l.url))}">${esc(l.description || hostOf(l.url))}</span>
      </span>
    </a>
    ${l.type !== 'url' ? `<span class="tag ${l.type}">${TYPE_LABEL[l.type]}</span>` : ''}
    ${healthDot(l, h)}
    <button type="button" class="icon-btn more" data-menu="link" data-id="${l.id}" aria-label="Ações de ${esc(l.name)}" aria-haspopup="menu">${icon('more')}</button>
  </li>`;
}

// Categoria aberta: links como blocos soltos (no estilo dos favoritos)
function linkTile(l, color) {
  const href = resolveUrl(l);
  const h = linkHealth(l);
  return `<div class="ltile" data-sort="${l.id}" style="--cat:${COLORS[color] || COLORS.coral}">
    <a class="ltile-main" ${linkAttrs(href)} data-link="${l.id}">
      <span class="mono-tile big" style="${tileStyle(color)}">${esc(initials(l.name))}</span>
      <span class="ltile-text">
        <span class="ltile-name"><span>${esc(l.name)}</span>${l.pinned ? icon('star', 'pin') : ''}</span>
        ${l.description ? `<span class="ltile-sub">${esc(l.description)}</span>` : ''}
        <span class="ltile-host mono" title="${esc(hostOf(l.url))}">${esc(hostOf(l.url))}</span>
      </span>
    </a>
    ${healthDot(l, h)}
    <button type="button" class="icon-btn more" data-menu="link" data-id="${l.id}" aria-label="Ações de ${esc(l.name)}" aria-haspopup="menu">${icon('more')}</button>
  </div>`;
}

/* ---------- Links agrupados (ex: N8N Local / Dev / Prod) ---------- */
const groupKey = (l) => (l.group_name || '').trim().toLowerCase();

// Nome do botão dentro do grupo: o que o usuário escreveu em "Nome no grupo" (sem isso, o nome do link)
const envLabel = (l) => (l.group_label || '').trim() || l.name;

// Sugestão para "Nome no grupo" no formulário: o nome sem o grupo no começo ("N8N Dev" no grupo "N8N" -> "Dev")
function suggestLabel(name, group) {
  const g = group.trim();
  const rest = g && name.toLowerCase().startsWith(g.toLowerCase()) ? name.slice(g.length).replace(/^[\s\-–—·:|/]+/, '') : '';
  return rest || name;
}

// Links na ordem, com os do mesmo grupo juntos na posição do primeiro. Grupo com um link só continua link normal
function linkItems(links) {
  const count = new Map();
  links.forEach((l) => { const k = groupKey(l); if (k) count.set(k, (count.get(k) || 0) + 1); });
  const seen = new Map();
  const items = [];
  links.forEach((l) => {
    const k = groupKey(l);
    if (!k || count.get(k) < 2) return items.push({ link: l });
    if (seen.has(k)) return seen.get(k).links.push(l);
    const g = { group: l.group_name.trim(), cat: l.category_id, links: [l] };
    seen.set(k, g);
    items.push(g);
  });
  return items;
}

// Um botão por link do grupo, no estilo das portas do Docker, com o status de cada endereço
function envButtons(links) {
  return `<span class="envs" data-sort-list="group">${links.map((l) => {
    const h = linkHealth(l);
    const tip = [l.name, hostOf(l.url), h?.title].filter(Boolean).join(' · ');
    return `<a class="env" ${linkAttrs(resolveUrl(l))} data-link="${l.id}" data-sort="${l.id}" title="${esc(tip)}">${h ? `<span class="dot ${h.cls}" data-recheck="${l.id}"></span>` : ''}${esc(envLabel(l))}</a>`;
  }).join('')}</span>`;
}

const groupMore = (g) => `<button type="button" class="icon-btn more" data-menu="group" data-id="${g.cat}|${esc(g.group)}" aria-label="Ações do grupo ${esc(g.group)}" aria-haspopup="menu">${icon('more')}</button>`;
const groupPin = (g) => (g.links.some((l) => l.pinned) ? icon('star', 'pin') : '');

const sortIds = (links) => links.map((l) => l.id).join(',');

function groupRow(g, color) {
  return `<li class="row grouped" data-sort="${sortIds(g.links)}">
    <div class="row-main">
      <span class="mono-tile" style="${tileStyle(color)}">${esc(initials(g.group))}</span>
      <span class="row-text"><span class="row-name"><span>${esc(g.group)}</span>${groupPin(g)}</span>${envButtons(g.links)}</span>
    </div>
    ${groupMore(g)}
  </li>`;
}

function groupTile(g, color) {
  return `<div class="ltile grouped" data-sort="${sortIds(g.links)}" style="--cat:${COLORS[color] || COLORS.coral}">
    <div class="ltile-main">
      <span class="mono-tile big" style="${tileStyle(color)}">${esc(initials(g.group))}</span>
      <span class="ltile-text"><span class="ltile-name"><span>${esc(g.group)}</span>${groupPin(g)}</span>${envButtons(g.links)}</span>
    </div>
    ${groupMore(g)}
  </div>`;
}

function categoryTiles(c) {
  const links = state.links.filter((l) => l.category_id === c.id);
  return `<div class="section-label">${icon(c.icon)}${esc(c.name)} <span class="section-count mono">${links.length}</span>
      <button type="button" class="icon-btn" data-menu="cat" data-id="${c.id}" aria-label="Ações da categoria ${esc(c.name)}">${icon('more')}</button></div>
    <div class="link-tiles" data-sort-list="cat:${c.id}">
      ${linkItems(links).map((it) => (it.link ? linkTile(it.link, c.color) : groupTile(it, c.color))).join('')}
      <button type="button" class="ltile ltile-add" data-action="new-link" data-cat="${c.id}">${icon('plus')}Adicionar link</button>
    </div>`;
}

function categoryCard(c, filterFn = () => true) {
  const links = state.links.filter((l) => l.category_id === c.id && filterFn(l));
  const down = links.filter((l) => linkHealth(l)?.cls === 'err').length;
  return `<div class="card" data-cat="${c.id}">
    <div class="card-head">
      <span class="card-icon" style="${tileStyle(c.color)}">${icon(c.icon)}</span>
      <div class="card-title"><h2>${esc(c.name)}</h2><p>${links.length} ${links.length === 1 ? 'link' : 'links'}${down ? ` · ${down} fora do ar` : ''}</p></div>
      <div class="card-tools">
        <button type="button" class="icon-btn" data-action="new-link" data-cat="${c.id}" aria-label="Adicionar link em ${esc(c.name)}">${icon('plus')}</button>
        <button type="button" class="icon-btn" data-menu="cat" data-id="${c.id}" aria-label="Ações da categoria ${esc(c.name)}">${icon('more')}</button>
      </div>
    </div>
    ${links.length ? `<ul class="rows" data-sort-list="cat:${c.id}">${linkItems(links).map((it) => (it.link ? linkRow(it.link, c.color) : groupRow(it, c.color))).join('')}</ul>`
      : `<div class="card-empty">${icon('link')}Nenhum link aqui ainda.<br><button type="button" data-action="new-link" data-cat="${c.id}">Adicionar o primeiro</button></div>`}
  </div>`;
}

function containerState(c) {
  if (c.state !== 'running') return { cls: c.state === 'restarting' || c.state === 'created' ? 'warn' : 'idle', label: c.state };
  if (c.health === 'unhealthy') return { cls: 'err', label: 'unhealthy' };
  if (c.health === 'starting' || c.state === 'restarting') return { cls: 'warn', label: 'iniciando' };
  return { cls: 'ok', label: 'running' };
}

function containerUrl(c, port) {
  if (c.url) return c.url;
  const p = port ?? c.ports[0]?.public;
  return p ? `${thisHost()}:${p}` : '';
}

function containerRow(c) {
  const st = containerState(c);
  const url = c.state === 'running' ? containerUrl(c) : '';
  const name = containerLabel(c);
  const image = c.image.replace(/^docker\.io\//, '').replace(/@sha256:.*/, '');
  const tech = c.project && c.service ? c.service : c.name;
  const ports = c.ports.length
    ? `<span class="ports">${c.ports.map((p) => c.state === 'running'
      ? `<a class="port" href="${esc(`${thisHost()}:${p.public}`)}" target="_blank" rel="noopener" title="${p.public} → ${p.private}">:${p.public}</a>`
      : `<span class="port muted">:${p.public}</span>`).join('')}</span>`
    : '';
  const title = url
    ? `<a class="stretch" href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>`
    : `<span>${esc(name)}</span>`;
  return `<li class="row" data-container="${c.id}">
    <span class="dot ${st.cls}" title="${esc(c.status)}"></span>
    <div class="row-main">
      <span class="row-text">
        <span class="row-name">${title}${c.self ? '<span class="tag">este painel</span>' : ''}</span>
        <span class="row-sub mono" title="${esc(c.name)}">${c.alias ? `${esc(tech)} · ` : ''}${esc(image)}</span>
        ${ports}
      </span>
    </div>
    <button type="button" class="icon-btn more" data-menu="container" data-id="${c.id}" aria-label="Ações de ${esc(name)}" aria-haspopup="menu">${icon('more')}</button>
  </li>`;
}

const underRoot = (dir) => {
  const root = state.docker?.projectsDir;
  return !!(root && dir && (dir === root || dir.startsWith(root + '/')));
};
const runningJobs = new Map(); // dir -> job id

function composeTools(dir, project, running, compact = false) {
  const d = state.docker;
  if (!d?.compose || !underRoot(dir)) return '';
  if (dir === d.selfWorkdir && d.selfMode !== 'full') {
    return `<div class="card-tools"><button type="button" class="icon-btn" data-menu="compose" data-id="${esc(dir)}" aria-label="Ações do painel">${icon('more')}</button></div>`;
  }
  const busy = runningJobs.has(dir);
  const quick = busy
    ? `<button type="button" class="running-job" data-job-dir="${esc(dir)}"><i></i>executando…</button>`
    : running
      ? `<button type="button" class="${compact ? 'icon-btn' : 'btn btn-ghost quick'}" data-compose="restart" data-dir="${esc(dir)}" title="Reiniciar">${icon('restart')}${compact ? '' : 'Reiniciar'}</button>`
      : `<button type="button" class="${compact ? 'icon-btn dock-up' : 'btn btn-primary quick'}" data-compose="up" data-dir="${esc(dir)}" title="Subir">${icon('play')}${compact ? '' : 'Subir'}</button>`;
  return `<div class="card-tools">${quick}<button type="button" class="icon-btn" data-menu="compose" data-id="${esc(dir)}" aria-label="Ações do projeto ${esc(project?.name || dir)}">${icon('more')}</button></div>`;
}

// Containers agrupados por projeto compose + projetos cadastrados (usado nos cards e na faixa da Home)
function dockerGroups() {
  const d = state.docker;
  if (!d?.available) return [];
  const groups = new Map();
  d.containers.forEach((c) => {
    const key = c.project ? `p:${c.project}` : '';
    if (!groups.has(key)) groups.set(key, { name: c.project, dir: c.workdir, list: [] });
    groups.get(key).list.push(c);
  });
  state.projects.forEach((p) => {
    const g = [...groups.values()].find((x) => x.dir === p.path);
    if (g) g.registered = p;
    else groups.set(`r:${p.id}`, { name: p.name, dir: p.path, list: [], registered: p });
  });
  return [...groups.keys()]
    .sort((a, b) => {
      if (!a) return 1;
      if (!b) return -1;
      return (groups.get(a).registered?.name || groups.get(a).name).localeCompare(groups.get(b).registered?.name || groups.get(b).name);
    })
    .map((key) => {
      const g = groups.get(key);
      const list = g.list.sort((a, b) => (a.state === 'running' ? 0 : 1) - (b.state === 'running' ? 0 : 1) || a.name.localeCompare(b.name));
      const running = list.filter((c) => c.state === 'running').length;
      const bad = list.filter((c) => c.health === 'unhealthy').length;
      return {
        key, g, list, running, bad,
        stopped: list.length - running,
        title: key ? (g.registered?.name || projectTitle(g.name, g.dir)) : 'Containers avulsos',
        dot: bad ? 'err' : !list.length || !running ? 'idle' : running < list.length ? 'warn' : 'ok',
      };
    });
}

// Home: uma faixa só, compacta — nome, status, botões e portas
function dockerStrip() {
  const d = state.docker;
  if (!d) return null;
  const head = (extra = '') => `<div class="section-label">${icon('box')}Docker${extra}<button type="button" class="section-link" data-filter="docker">ver detalhes</button></div>`;
  if (!d.available) return `${head()}<p class="notice">${icon('alert')} Docker indisponível.</p>`;
  const groups = dockerGroups();
  const tiles = groups.map(({ key, g, list, running, title, dot }) => {
    const ports = list.filter((c) => c.state === 'running').flatMap((c) => c.ports.map((p) => ({ c, p })));
    const portsHtml = ports.length
      ? ports.map(({ c, p }) => `<a class="port" href="${esc(`${thisHost()}:${p.public}`)}" target="_blank" rel="noopener" title="${esc(containerLabel(c))} · ${p.public} → ${p.private}">:${p.public}</a>`).join('')
      : `<span class="dock-off">${list.length ? (running ? 'sem portas publicadas' : 'parado') : 'desligado'}</span>`;
    const tools = key
      ? composeTools(g.dir, g.registered || { name: g.name }, running, true)
        || `<div class="card-tools"><button type="button" class="icon-btn" data-menu="project" data-id="${esc(g.name)}" aria-label="Ações de ${esc(title)}">${icon('more')}</button></div>`
      : '';
    const tip = [g.name && `compose: ${g.name}`, g.dir, `${running}/${list.length} rodando`].filter(Boolean).join('\n');
    return `<div class="dock-tile ${dot}">
      <div class="dock-head">
        <span class="dot ${dot}"></span>
        <span class="dock-name" title="${esc(tip)}">${esc(title)}</span>
        <span class="dock-count mono">${running}/${list.length}</span>
        ${tools}
      </div>
      <div class="ports">${portsHtml}</div>
    </div>`;
  });
  if (d.compose) tiles.push(`<button type="button" class="dock-tile dock-add" data-action="add-project">${icon('plus')}Projeto</button>`);
  return `${head(` <span class="section-count mono">${d.running}/${d.total}</span>`)}<div class="dock-row">${tiles.join('')}</div>`;
}

function dockerCards() {
  const d = state.docker;
  if (!d) return [`<div class="card skeleton"></div>`];
  if (!d.available) {
    return [`<div class="card"><div class="card-head"><span class="card-icon" style="${tileStyle('fold')}">${icon('box')}</span>
      <div class="card-title"><h2>Docker</h2><p>indisponível</p></div></div>
      <div class="banner err">${icon('alert')}Não consegui ler o Docker</div>
      <p class="notice">Confira se o volume <code>/var/run/docker.sock</code> está montado no <code>docker-compose.yml</code>.<br><span class="mono">${esc(d.error || '')}</span></p></div>`];
  }
  const cards = dockerGroups().map(({ key, g, list, running, stopped, bad, title }) => {
    const subtitle = g.registered?.description || g.dir || (key ? 'docker compose' : 'docker run');
    const tip = [g.name && `compose: ${g.name}`, g.dir].filter(Boolean).join('\n');
    const banner = !list.length
      ? `<div class="banner warn">${icon('stop')}Projeto desligado</div>`
      : bad
        ? `<div class="banner err">${icon('alert')}${bad} ${bad === 1 ? 'container com problema' : 'containers com problema'}</div>`
        : stopped && !running
          ? `<div class="banner warn">${icon('stop')}Projeto parado</div>`
          : stopped
            ? `<div class="banner warn">${icon('alert')}${stopped} ${stopped === 1 ? 'container parado' : 'containers parados'}</div>`
            : `<div class="banner ok">${icon('checkcircle')}Todos os containers rodando</div>`;
    const tools = key
      ? composeTools(g.dir, g.registered || { name: g.name }, running)
        || `<div class="card-tools"><button type="button" class="icon-btn" data-menu="project" data-id="${esc(g.name)}" aria-label="Ações do projeto ${esc(g.name)}">${icon('more')}</button></div>`
      : '';
    return `<div class="card">
      <div class="card-head">
        <span class="card-icon" style="${tileStyle(key ? (running ? 'sky' : 'fold') : 'fold')}">${icon(key ? 'layers' : 'box')}</span>
        <div class="card-title"><h2 title="${esc(tip)}">${esc(title)}</h2><p title="${esc(tip)}">${esc(subtitle)}</p></div>
        ${tools}
      </div>
      <div class="counts">
        <span class="c-run" title="Rodando">${icon('play')}${running}</span>
        <span class="c-stop" title="Parados">${icon('stop')}${stopped}</span>
        <span class="c-bad" title="Com problema">${icon('alert')}${bad}</span>
        <span class="total">Total <b>${list.length}</b></span>
      </div>
      ${banner}
      ${list.length ? `<ul class="rows">${list.map(containerRow).join('')}</ul>` : ''}
    </div>`;
  });
  // O que você tirou da lista fica aqui embaixo, para poder voltar
  if (d.hidden?.length) {
    cards.push(`<div class="card">
      <div class="card-head">
        <span class="card-icon" style="${tileStyle('fold')}">${icon('x')}</span>
        <div class="card-title"><h2>Fora da lista</h2><p>${d.hidden.length === 1 ? '1 item escondido' : `${d.hidden.length} itens escondidos`}</p></div>
      </div>
      <p class="notice">Continuam parados no Docker, sem nada apagado. Se subirem de novo, voltam sozinhos.</p>
      <ul class="rows">${d.hidden.map((h) => `<li class="row">
        <span class="dot idle"></span>
        <div class="row-main"><span class="row-text">
          <span class="row-name"><span>${esc(h.title)}</span></span>
          <span class="row-sub mono">${h.total === 1 ? '1 container parado' : `${h.total} containers parados`}</span>
        </span></div>
        <button type="button" class="btn btn-ghost" data-unhide="${esc(h.key)}">Mostrar</button>
      </li>`).join('')}</ul>
    </div>`);
  }
  if (!cards.length && !d.compose) return [emptyCard('box', 'Nenhum container', 'Suba um projeto com docker compose e ele aparece aqui.')];
  if (d.compose) {
    cards.push(`<button type="button" class="add-card" data-action="add-project">${icon('plus')}Adicionar projeto Docker<small>escolha uma pasta com docker-compose.yml</small></button>`);
  }
  return cards;
}

function rulesSummary(src) {
  const parts = [src.extensions];
  parts.push(src.recursive ? `até ${src.max_depth} ${src.max_depth === 1 ? 'nível' : 'níveis'}` : 'só esta pasta');
  if (src.exclude) parts.push(`ignora ${src.exclude}`);
  return parts.join(' · ');
}

function formatSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
function formatDate(ms) {
  return new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

/* ------------------------------------------------------------------ */
/* Menu de ações                                                       */
/* ------------------------------------------------------------------ */
let menuAnchor = null;

function openMenu(anchor, title, items) {
  closeMenu();
  const menu = $('#menu');
  menu.innerHTML = (title ? `<div class="menu-title">${esc(title)}</div>` : '') + items.map((it, i) => {
    if (it === '-') return '<hr>';
    const label = `<span class="menu-label">${esc(it.label)}</span>`;
    if (it.href) return `<a role="menuitem" ${linkAttrs(it.href)} data-i="${i}">${icon(it.icon)}${label}</a>`;
    return `<button type="button" role="menuitem" class="${it.danger ? 'danger' : ''}" data-i="${i}">${icon(it.icon)}${label}</button>`;
  }).join('');
  menu.hidden = false;
  menu._items = items;
  menuAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  if (window.matchMedia('(max-width: 899px)').matches) $('#scrim').hidden = false;
  else {
    const r = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const mh = menu.offsetHeight;
    let left = Math.min(r.right - mw, window.innerWidth - mw - 8);
    left = Math.max(8, left);
    let top = r.bottom + 4;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }
  menu.querySelector('button, a')?.focus({ preventScroll: true });
}

function closeMenu() {
  const menu = $('#menu');
  if (menu.hidden) return;
  menu.hidden = true;
  $('#scrim').hidden = true;
  menuAnchor?.setAttribute('aria-expanded', 'false');
  menuAnchor = null;
}

$('#menu').addEventListener('click', (e) => {
  const el = e.target.closest('[data-i]');
  if (!el) return;
  // O clique para aqui: lá embaixo, o documento fecha qualquer menu aberto, e tem item
  // que abre outro menu (as pastas e volumes), que sumiria assim que aparecesse.
  e.stopPropagation();
  const item = $('#menu')._items[Number(el.dataset.i)];
  closeMenu();
  if (item.run) item.run();
});
$('#scrim').addEventListener('click', closeMenu);

function linkMenu(anchor, id) {
  const l = state.links.find((x) => x.id === id);
  if (!l) return;
  const siblings = state.links.filter((x) => x.category_id === l.category_id);
  const idx = siblings.indexOf(l);
  const href = resolveUrl(l);
  const items = [
    { icon: 'external', label: 'Abrir', run: () => openLink(l) },
    { icon: 'copy', label: 'Copiar endereço', run: () => copy(new URL(href, location.href).href) },
    { icon: 'star', label: l.pinned ? 'Remover dos favoritos' : 'Fixar nos favoritos', run: () => togglePin(l) },
  ];
  if (isExternal(l.url.trim()) || /^:\d+/.test(l.url.trim())) items.push({ icon: 'restart', label: 'Verificar de novo', run: () => recheck(l) });
  items.push('-');
  if (idx > 0) items.push({ icon: 'up', label: 'Mover para cima', run: () => moveLink(l, -1) });
  if (idx < siblings.length - 1) items.push({ icon: 'down', label: 'Mover para baixo', run: () => moveLink(l, 1) });
  items.push({ icon: 'edit', label: 'Editar', run: () => openLinkModal(l) });
  items.push({ icon: 'trash', label: 'Excluir', danger: true, run: () => deleteLink(l) });
  openMenu(anchor, l.name, items);
}

function groupMenu(anchor, id) {
  const sep = id.indexOf('|');
  const cat = Number(id.slice(0, sep));
  const key = id.slice(sep + 1).trim().toLowerCase();
  const links = state.links.filter((l) => l.category_id === cat && groupKey(l) === key);
  if (!links.length) return;
  const group = links[0].group_name.trim();
  const items = links.map((l) => ({ icon: 'edit', label: `Editar ${envLabel(l)}`, run: () => openLinkModal(l) }));
  items.push('-');
  const pinned = links.some((l) => l.pinned);
  items.push({ icon: 'star', label: pinned ? 'Remover dos favoritos' : 'Fixar nos favoritos', run: () => togglePin(links[0], !pinned) });
  items.push({ icon: 'plus', label: 'Adicionar ao grupo', run: () => openLinkModal(null, { category_id: cat, group_name: group, pinned }) });
  items.push({ icon: 'x', label: 'Desfazer grupo', run: () => ungroup(links) });
  openMenu(anchor, group, items);
}

async function ungroup(links) {
  try {
    await Promise.all(links.map((l) => api(`/api/links/${l.id}`, { method: 'PUT', body: { ...l, group_name: '' } })));
    await loadState();
    render(false);
    toast('Grupo desfeito');
  } catch (e) { toast(e.message, 'err'); }
}

function containerMenu(anchor, id) {
  const c = state.docker?.containers.find((x) => x.id === id);
  if (!c) return;
  const items = [];
  if (c.state === 'running') {
    if (c.url) items.push({ icon: 'external', label: 'Abrir', href: c.url });
    c.ports.forEach((p) => items.push({ icon: 'external', label: `Abrir :${p.public}  (→ ${p.private})`, href: `${thisHost()}:${p.public}` }));
  }
  if (c.ports.length || c.url) {
    items.push({ icon: 'copy', label: 'Copiar endereço', run: () => copy(containerUrl(c)) });
    items.push({ icon: 'star', label: 'Salvar como link', run: () => openLinkModal(null, {
      name: containerLabel(c),
      url: c.url || `:${c.ports[0].public}`,
      type: 'docker',
      description: c.image,
    }) });
  }
  if (state.docker.control && (!c.self || state.docker.selfMode === 'full')) {
    if (items.length) items.push('-');
    if (c.state === 'running') {
      items.push({ icon: 'restart', label: 'Reiniciar', run: () => dockerAction(c, 'restart') });
      items.push({ icon: 'stop', label: 'Parar', danger: true, run: () => dockerAction(c, 'stop') });
    } else {
      items.push({ icon: 'play', label: 'Iniciar', run: () => dockerAction(c, 'start') });
    }
  }
  if (c.state === 'running' && state.docker?.control && (!c.self || state.docker.selfMode === 'full')) {
    if (items.length && items[items.length - 1] !== '-') items.push('-');
    items.push({ icon: 'terminal', label: 'Abrir terminal…', run: () => openTerminal(c) });
  }
  if (items.length && items[items.length - 1] !== '-') items.push('-');
  // O painel não abre a pasta: só entrega o caminho do host para colar onde o usuário quiser
  if (c.workdir) items.push({ icon: 'folder', label: 'Copiar pasta do projeto', run: () => copy(c.workdir, 'Pasta copiada') });
  if (c.mounts?.length) items.push({ icon: 'database', label: `Pastas e volumes (${c.mounts.length})…`, run: () => mountsMenu(anchor, containerLabel(c), [c]) });
  if (items.length && items[items.length - 1] !== '-') items.push('-');
  items.push({ icon: 'edit', label: 'Renomear…', run: () => openNamesModal(c.project ? { project: c.project, dir: c.workdir } : { container: c }) });
  // Container avulso parado: sai da lista pelo próprio menu dele (nos de projeto, quem tira é o projeto)
  if (!c.project && c.state !== 'running' && !c.self) {
    items.push({ icon: 'x', label: 'Remover do painel', run: () => removeFromPanel({ container: c.name, title: containerLabel(c) }) });
  }
  openMenu(anchor, `${containerLabel(c)} · ${c.status}`, items);
}

function projectMenu(anchor, project) {
  const list = state.docker?.containers.filter((c) => c.project === project && (!c.self || state.docker.selfMode === 'full')) || [];
  const running = list.filter((c) => c.state === 'running');
  const stopped = list.filter((c) => c.state !== 'running');
  const items = [];
  if (state.docker?.control) {
    if (running.length) items.push({ icon: 'restart', label: 'Reiniciar todos', run: () => bulkDocker(running, 'restart', project) });
    if (stopped.length) items.push({ icon: 'play', label: 'Iniciar parados', run: () => bulkDocker(stopped, 'start', project) });
    if (running.length) items.push({ icon: 'stop', label: 'Parar todos', danger: true, run: () => bulkDocker(running, 'stop', project) });
    if (items.length) items.push('-');
  }
  if (list.some((c) => c.mounts?.length)) {
    items.push({ icon: 'database', label: `Pastas e volumes (${mountList(list).length})…`, run: () => mountsMenu(anchor, projectTitle(project), list) });
  }
  items.push({ icon: 'edit', label: 'Renomear…', run: () => openNamesModal({ project }) });
  if (!running.length) {
    items.push({ icon: 'x', label: 'Remover do painel', run: () => removeFromPanel({ project, title: projectTitle(project) }) });
  }
  openMenu(anchor, projectTitle(project), items);
}

// Pastas (bind) e volumes nomeados de um ou mais containers, sem repetir o mesmo caminho
function mountList(containers) {
  const seen = new Map();
  for (const c of containers) {
    for (const m of c.mounts || []) {
      if (!seen.has(m.source)) seen.set(m.source, m);
    }
  }
  return [...seen.values()].sort((a, b) => (a.type === b.type ? a.dest.localeCompare(b.dest, 'pt-BR') : a.type === 'bind' ? -1 : 1));
}

// Só mostra e copia o caminho no host: o painel nunca abre a pasta nem mexe no conteúdo
function mountsMenu(anchor, title, containers) {
  const list = mountList(containers);
  if (!list.length) return toast('Esse projeto não tem pastas nem volumes', 'err');
  const items = list.map((m) => ({
    icon: m.type === 'bind' ? 'folder' : 'database',
    label: `${m.name || m.source.split('/').filter(Boolean).pop() || m.source} · ${m.dest}${m.rw ? '' : ' (só leitura)'}`,
    run: () => copy(m.source, m.type === 'bind' ? 'Pasta copiada' : 'Caminho do volume copiado'),
  }));
  items.push('-');
  items.push({
    icon: 'copy',
    label: 'Copiar a lista toda',
    run: () => copy(list.map((m) => `${m.dest}\t${m.source}`).join('\n'), 'Lista copiada'),
  });
  openMenu(anchor, `${title} · pastas e volumes`, items);
}

function docMenu(anchor, abs) {
  const href = fileHref(abs);
  const name = abs.split('/').pop();
  const items = [];
  if (TEXT_EXT.test(abs)) items.push({ icon: 'filetext', label: 'Ler aqui', run: () => openDoc(abs) });
  items.push({ icon: 'external', label: 'Abrir arquivo', href });
  items.push({ icon: 'copy', label: 'Copiar caminho', run: () => copy(abs) });
  items.push({ icon: 'star', label: 'Salvar como link', run: () => openLinkModal(null, { name: name.replace(/\.[^.]+$/, ''), url: abs, type: 'file' }) });
  openMenu(anchor, name, items);
}

function sourceMenu(anchor, id) {
  const src = state.sources.find((x) => x.id === id);
  if (!src) return;
  openMenu(anchor, src.name, [
    { icon: 'book', label: 'Abrir a wiki', run: () => { wikiSelect(src.id); setFilter('docs'); } },
    { icon: 'external', label: 'Abrir em nova aba', href: wikiUrl(src.id) },
    { icon: 'settings', label: 'Editar regras', run: () => openSourceModal(src) },
    { icon: 'refresh', label: 'Recarregar arquivos', run: async () => { await loadDocs(true); if (src.id === wiki.selected) wikiForceReload(); render(false); toast('Arquivos recarregados'); } },
    { icon: 'copy', label: 'Copiar caminho', run: () => copy(src.path) },
    '-',
    { icon: 'trash', label: 'Remover do painel', danger: true, run: () => removeSource(src) },
  ]);
}

function catMenu(anchor, id) {
  const c = catOf(id);
  if (!c) return;
  openMenu(anchor, c.name, [
    { icon: 'plus', label: 'Adicionar link', run: () => openLinkModal(null, { category_id: c.id }) },
    { icon: 'edit', label: 'Editar categoria', run: () => openSettings('cats', c) },
    { icon: 'settings', label: 'Gerenciar categorias', run: () => openSettings('cats') },
  ]);
}

/* ------------------------------------------------------------------ */
/* Ações                                                               */
/* ------------------------------------------------------------------ */
function openLink(l) {
  const href = resolveUrl(l);
  if (l.type === 'file' && TEXT_EXT.test(l.url)) return openDoc(l.url.startsWith('/') ? l.url : '/' + l.url);
  if (isExternal(href) || href.startsWith('/')) window.open(href, '_blank', 'noopener');
  else location.href = href;
}

// Num grupo, o servidor fixa ou remove o grupo inteiro
async function togglePin(l, pinned = !l.pinned) {
  try {
    await api(`/api/links/${l.id}`, { method: 'PATCH', body: { pinned } });
    await loadState();
    render(false);
    toast(pinned ? 'Fixado nos favoritos' : 'Removido dos favoritos');
  } catch (e) { toast(e.message, 'err'); }
}

async function moveLink(l, dir) {
  const siblings = state.links.filter((x) => x.category_id === l.category_id);
  const i = siblings.indexOf(l);
  const j = i + dir;
  if (j < 0 || j >= siblings.length) return;
  [siblings[i], siblings[j]] = [siblings[j], siblings[i]];
  try {
    await api('/api/links/order', { method: 'PUT', body: { ids: siblings.map((x) => x.id) } });
    await loadState();
    render(false);
  } catch (e) { toast(e.message, 'err'); }
}

// Confirmação em modal próprio. O confirm() do navegador escurece a página inteira no app de janela
// (fica uma tela cinza) e não segue o visual do painel.
function askConfirm({ title, text = '', ok = 'Confirmar', danger = true }) {
  const dlg = $('#confirmModal');
  $('#confirmTitle').textContent = title;
  $('#confirmText').textContent = text;
  $('#confirmText').hidden = !text;
  const btn = $('#confirmOk');
  btn.textContent = ok;
  btn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
  dlg.returnValue = '';
  dlg.showModal();
  // Foco no Cancelar: Enter sem querer não apaga nada
  setTimeout(() => $('#confirmCancel').focus(), 30);
  return new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true }));
}

async function deleteLink(l) {
  if (!(await askConfirm({ title: `Excluir o link "${l.name}"?`, ok: 'Excluir' }))) return;
  try {
    await api(`/api/links/${l.id}`, { method: 'DELETE' });
    await loadState();
    render(false);
    toast('Link excluído');
  } catch (e) { toast(e.message, 'err'); }
}

async function dockerAction(c, action) {
  const verbs = { restart: 'Reiniciando', stop: 'Parando', start: 'Iniciando' };
  if (c.self) {
    if (!(await askConfirm({
      title: action === 'stop' ? 'Parar o próprio Vinco?' : 'Reiniciar o próprio Vinco?',
      text: action === 'stop' ? 'O painel vai sair do ar. Para voltar, rode "docker compose up -d" na pasta do Vinco.' : 'O painel sai do ar por alguns segundos e a tela volta sozinha.',
      ok: action === 'stop' ? 'Parar' : 'Reiniciar', danger: action === 'stop',
    }))) return;
    api(`/api/docker/${c.id}/${action}`, { method: 'POST' }).catch(() => {});
    return waitForVinco(action === 'stop' ? 'Desligando o Vinco…' : 'Reiniciando o Vinco…',
      action === 'stop' ? 'Para religar, rode "docker compose up -d" na pasta do Vinco.' : 'A tela volta sozinha quando ele estiver no ar.');
  }
  if (action === 'stop' && !(await askConfirm({ title: `Parar o container "${c.name}"?`, ok: 'Parar' }))) return;
  toast(`${verbs[action]} ${c.name}…`);
  try {
    await api(`/api/docker/${c.id}/${action}`, { method: 'POST' });
    await loadDocker();
    render(false);
    toast(`${c.name}: pronto`);
  } catch (e) { toast(e.message, 'err'); }
}

async function bulkDocker(list, action, project) {
  const verbs = { restart: 'Reiniciar', stop: 'Parar', start: 'Iniciar' };
  if (!(await askConfirm({ title: `${verbs[action]} ${list.length} container(s) de "${project}"?`, ok: verbs[action], danger: action === 'stop' }))) return;
  toast(`${verbs[action]}: ${project}…`);
  const results = await Promise.allSettled(list.map((c) => api(`/api/docker/${c.id}/${action}`, { method: 'POST' })));
  const failed = results.filter((r) => r.status === 'rejected').length;
  await loadDocker();
  render(false);
  toast(failed ? `${failed} falharam` : `${project}: pronto`, failed ? 'err' : 'ok');
}

/* ------------------------------------------------------------------ */
/* Projetos docker compose                                             */
/* ------------------------------------------------------------------ */
const COMPOSE_LABELS = {
  up: 'Subir', build: 'Subir com build', restart: 'Reiniciar', stop: 'Parar',
  down: 'Derrubar (down)', downv: 'Derrubar e apagar volumes (down -v)',
  pull: 'Atualizar imagens', logs: 'Ver logs',
};

function composeMenu(anchor, dir) {
  const reg = state.projects.find((p) => p.path === dir);
  const list = state.docker?.containers.filter((c) => c.workdir === dir) || [];
  const running = list.some((c) => c.state === 'running');
  const run = (action) => () => runCompose(dir, action);
  const items = [];
  const title = reg?.name || projectTitle(list[0]?.project, dir);
  if (dir === state.docker?.selfWorkdir && state.docker.selfMode !== 'full') {
    // O painel não se desliga por ele mesmo: só leitura e nomes (modo completo: plugin Vinco Docker)
    items.push({ icon: 'terminal', label: COMPOSE_LABELS.logs, run: run('logs') });
    items.push({ icon: 'edit', label: 'Renomear…', run: () => openNamesModal({ dir }) });
    items.push({ icon: 'folder', label: 'Copiar pasta do projeto', run: () => copy(dir, 'Pasta copiada') });
    if (list.some((c) => c.mounts?.length)) {
      items.push({ icon: 'database', label: `Pastas e volumes (${mountList(list).length})…`, run: () => mountsMenu(anchor, title, list) });
    }
    return openMenu(anchor, `${title} · este painel`, items);
  }
  if (!running) items.push({ icon: 'play', label: COMPOSE_LABELS.up, run: run('up') });
  items.push({ icon: 'code', label: COMPOSE_LABELS.build, run: run('build') });
  if (running) {
    items.push({ icon: 'restart', label: COMPOSE_LABELS.restart, run: run('restart') });
    items.push({ icon: 'stop', label: COMPOSE_LABELS.stop, run: run('stop') });
  }
  items.push({ icon: 'cloud', label: COMPOSE_LABELS.pull, run: run('pull') });
  if (list.length) items.push({ icon: 'terminal', label: COMPOSE_LABELS.logs, run: run('logs') });
  if (list.length) items.push({ icon: 'trash', label: COMPOSE_LABELS.down, danger: true, run: run('down') });
  // Recomeçar do zero: derruba e apaga os volumes nomeados (bancos, uploads, caches do projeto)
  items.push({ icon: 'trash', label: COMPOSE_LABELS.downv, danger: true, run: run('downv') });
  items.push('-');
  items.push({ icon: 'edit', label: 'Renomear…', run: () => openNamesModal({ dir }) });
  items.push({ icon: 'folder', label: 'Copiar pasta do projeto', run: () => copy(dir, 'Pasta copiada') });
  if (list.some((c) => c.mounts?.length)) {
    items.push({ icon: 'database', label: `Pastas e volumes (${mountList(list).length})…`, run: () => mountsMenu(anchor, title, list) });
  }
  if (!reg) items.push({ icon: 'star', label: 'Fixar no painel', run: () => addProject(dir, '') });
  // Parado: dá para tirar da lista, seja ele cadastrado ou descoberto sozinho pelos containers
  if (!running) {
    items.push({ icon: 'x', label: 'Remover do painel', run: () => removeFromPanel({ reg, project: list[0]?.project || '', title }) });
  } else if (reg) {
    items.push({ icon: 'x', label: 'Remover do painel', run: () => removeProject(reg) });
  }
  openMenu(anchor, title, items);
}

async function runCompose(dir, action) {
  const name = state.projects.find((p) => p.path === dir)?.name
    || projectTitle(state.docker?.containers.find((c) => c.workdir === dir)?.project, dir);
  const ask = {
    stop: { title: `Parar "${name}"?`, text: 'Os containers do projeto param, mas continuam existindo.', ok: 'Parar' },
    down: { title: `Derrubar "${name}"?`, text: 'Os containers e as redes do projeto serão removidos. Os volumes nomeados são mantidos.', ok: 'Derrubar' },
    downv: {
      title: `Derrubar "${name}" e apagar os volumes?`,
      text: 'Além dos containers e das redes, os volumes nomeados do projeto serão apagados: bancos de dados, arquivos enviados e caches somem de vez, e o projeto sobe do zero na próxima vez. Pastas do seu computador (bind) não são tocadas.',
      ok: 'Apagar os volumes',
    },
  }[action];
  const isSelf = dir === state.docker?.selfWorkdir && action !== 'logs';
  if (isSelf) {
    const off = action === 'stop' || action === 'down' || action === 'downv';
    if (!(await askConfirm({
      title: { up: 'Subir o próprio Vinco?', build: 'Subir o próprio Vinco com build?', restart: 'Reiniciar o próprio Vinco?', stop: 'Parar o próprio Vinco?', down: 'Derrubar o próprio Vinco?', downv: 'Derrubar o Vinco e apagar os dados dele?', pull: 'Atualizar as imagens do próprio Vinco?' }[action],
      text: action === 'downv' ? 'O painel sai do ar e os volumes dele são apagados. Links, categorias e configurações guardados em volume se perdem. Para voltar, rode "docker compose up -d" na pasta do Vinco.'
        : off ? 'O painel vai sair do ar e não consegue se religar sozinho. Para voltar, rode "docker compose up -d" na pasta do Vinco.'
        : 'O painel sai do ar por alguns segundos e a tela volta sozinha.',
      ok: COMPOSE_LABELS[action], danger: off,
    }))) return;
  } else if (ask && !(await askConfirm(ask))) return;
  try {
    const r = await api('/api/compose/run', { method: 'POST', body: { path: dir, action } });
    if (r.detached) {
      const off = action === 'stop' || action === 'down' || action === 'downv';
      return waitForVinco(off ? 'Desligando o Vinco…' : `${COMPOSE_LABELS[action]}: Vinco…`,
        off ? 'Para religar, rode "docker compose up -d" na pasta do Vinco.' : 'A tela volta sozinha quando ele estiver no ar.');
    }
    const { job } = r;
    if (action !== 'logs') runningJobs.set(dir, job);
    render(false);
    showJob(job, `${name} · ${COMPOSE_LABELS[action]}`, dir);
  } catch (e) { toast(e.message, 'err'); }
}

let jobTimer = null;
function showJob(id, title, dir) {
  clearTimeout(jobTimer);
  $('#jobTitle').textContent = title;
  $('#jobOutput').textContent = '';
  $('#jobDot').className = 'dot warn';
  if (!$('#jobModal').open) $('#jobModal').showModal();
  const out = $('#jobOutput');
  const poll = async () => {
    let job;
    try { job = await api(`/api/jobs/${id}`); } catch (e) { out.textContent += `\n${e.message}`; return; }
    const atBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 40;
    out.textContent = job.output;
    if (atBottom) out.scrollTop = out.scrollHeight;
    if (job.status === 'running') {
      if ($('#jobModal').open) jobTimer = setTimeout(poll, 800);
      else watchJob(id, title, dir);
      return;
    }
    finishJob(job, title, dir);
  };
  poll();
}

// Continua acompanhando em segundo plano quando o usuário fecha a janela de saída
function watchJob(id, title, dir) {
  const tick = async () => {
    let job;
    try { job = await api(`/api/jobs/${id}`); } catch { runningJobs.delete(dir); return; }
    if (job.status === 'running') { setTimeout(tick, 2000); return; }
    finishJob(job, title, dir);
  };
  setTimeout(tick, 2000);
}

async function finishJob(job, title, dir) {
  $('#jobDot').className = `dot ${job.status === 'ok' ? 'ok' : 'err'}`;
  if (job.action !== 'logs' && runningJobs.get(dir) === job.id) {
    runningJobs.delete(dir);
    toast(job.status === 'ok' ? `${title}: concluído` : `${title}: falhou (código ${job.code})`, job.status === 'ok' ? 'ok' : 'err');
  }
  await loadDocker();
  render(false);
}

$('#jobCopy').addEventListener('click', () => copy($('#jobOutput').textContent, 'Saída copiada'));

/* ------------------------------------------------------------------ */
/* Terminal de um container                                            */
/* ------------------------------------------------------------------ */
// Quem desenha o terminal é a página term.html (emulador próprio). Aqui ela entra num quadro
// dentro do diálogo e, se o usuário preferir, sai para uma janela só dela.
const termSrc = (id, embed) => `/term.html?c=${encodeURIComponent(id)}${embed ? '&embed=1' : ''}`;

function openTerminal(c) {
  $('#termTitle').textContent = `${containerLabel(c)} · terminal`;
  $('#termDot').className = 'dot warn';
  $('#termFrame').src = termSrc(c.id, true);
  $('#termPopout').onclick = () => {
    $('#termModal').close();
    const win = window.open(termSrc(c.id, false), `vinco-term-${c.id}`, 'popup=yes,width=920,height=580');
    if (!win) toast('O navegador bloqueou a janela do terminal', 'err');
  };
  $('#termModal').showModal();
}

// Fechou o diálogo: a página do terminal é descarregada e o shell lá dentro cai junto
$('#termModal').addEventListener('close', () => {
  const frame = $('#termFrame');
  try { frame.contentWindow?.postMessage({ vincoTerm: 'close' }, location.origin); } catch { /* já descarregado */ }
  frame.src = 'about:blank';
});

// A página do terminal avisa como está a sessão (ligando, no ar, encerrada)
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== $('#termFrame').contentWindow) return;
  const kind = e.data?.vincoTerm;
  if (kind === 'ok' || kind === 'warn' || kind === 'err') $('#termDot').className = `dot ${kind}`;
});

/* ---------- Adicionar projeto: árvore da pasta de projetos ---------- */
// O painel não adivinha mais quais arquivos são projeto: mostra a pasta em árvore, com TODOS
// os .yml/.yaml, e quem diz se o escolhido presta é o próprio docker compose (ver /api/compose/check).
const ptree = { nodes: new Map(), sel: '', seq: 0 };

async function openProjectModal() {
  const form = $('#projForm');
  form.reset();
  $('#projError').textContent = '';
  $('#projCheck').hidden = true;
  $('#pName').placeholder = 'Usa o nome da pasta se ficar vazio'; // o form.reset() não devolve o placeholder
  $('#projRootHint').textContent = `Dentro de ${state.docker?.projectsDir || 'PROJECTS_DIR'}`;
  ptree.nodes.clear();
  ptree.sel = '';
  $('#projTree').innerHTML = '<li class="p-empty">Abrindo…</li>';
  $('#projModal').showModal();
  await treeOpen(state.docker?.projectsDir || '');
}

async function treeOpen(dir) {
  const known = ptree.nodes.get(dir);
  if (known && !known.error) { known.open = true; return treeRender(); }
  ptree.nodes.set(dir, { open: true, loading: true, dirs: [], files: [] });
  treeRender();
  try {
    const r = await api(`/api/compose/browse?path=${encodeURIComponent(dir)}`);
    ptree.nodes.set(dir, { open: true, loading: false, dirs: r.dirs, files: r.files });
  } catch (e) {
    ptree.nodes.set(dir, { open: true, loading: false, dirs: [], files: [], error: e.message });
  }
  return treeRender();
}

function treeRows(dir, depth) {
  const n = ptree.nodes.get(dir);
  if (!n) return '';
  if (n.loading) return `<li class="p-empty" style="--d:${depth}">abrindo…</li>`;
  if (n.error) return `<li class="p-empty" style="--d:${depth}">${esc(n.error)}</li>`;
  const rows = n.dirs.map((d) => {
    const open = !!ptree.nodes.get(d.path)?.open;
    return `<li>
      <button type="button" class="ftree-row" data-tdir="${esc(d.path)}" style="--d:${depth}" aria-expanded="${open}">
        <span class="chev${open ? ' open' : ''}">${icon('chevron')}</span>${icon('folder')}
        <span class="ftree-name">${esc(d.name)}</span>
        ${d.yamls ? `<span class="tag">${d.yamls} yaml</span>` : ''}
      </button>
      ${open ? `<ul>${treeRows(d.path, depth + 1)}</ul>` : ''}
    </li>`;
  });
  rows.push(...n.files.map((f) => {
    const reg = state.projects.find((p) => p.path === dir && p.file === f.name);
    return `<li>
      <button type="button" class="ftree-row file${ptree.sel === f.path ? ' sel' : ''}" data-tfile="${esc(f.path)}" style="--d:${depth}">
        ${icon('file')}<span class="ftree-name">${esc(f.name)}</span>
        ${reg ? '<span class="tag doc">no painel</span>' : ''}
      </button>
    </li>`;
  }));
  if (!rows.length) return `<li class="p-empty" style="--d:${depth}">pasta vazia</li>`;
  return rows.join('');
}

function treeRender() {
  $('#projTree').innerHTML = treeRows(state.docker?.projectsDir || '', 0) || '<li class="p-empty">Nada aqui.</li>';
}

$('#projTree').addEventListener('click', (e) => {
  const d = e.target.closest('[data-tdir]');
  if (d) {
    const n = ptree.nodes.get(d.dataset.tdir);
    if (n?.open) { n.open = false; return treeRender(); }
    return treeOpen(d.dataset.tdir);
  }
  const f = e.target.closest('[data-tfile]');
  if (f) return pickCompose(f.dataset.tfile);
  return undefined;
});

// Digitou ou colou o caminho na mão: verifica igual
$('#pPath').addEventListener('change', () => {
  const v = $('#pPath').value.trim();
  if (v && /\.ya?ml$/i.test(v)) pickCompose(v);
});

async function pickCompose(file) {
  ptree.sel = file;
  $('#pPath').value = file;
  $('#projError').textContent = '';
  treeRender();
  const box = $('#projCheck');
  const seq = ++ptree.seq;
  box.hidden = false;
  box.className = 'check';
  box.innerHTML = `<span class="dot warn"></span><div><strong>Verificando…</strong><small>perguntando ao docker compose</small></div>`;
  let r;
  try { r = await api('/api/compose/check', { method: 'POST', body: { path: file } }); }
  catch (e) { r = { ok: false, error: e.message }; }
  if (seq !== ptree.seq) return; // chegou atrasado: já escolheram outro
  if (r.ok) {
    const svc = r.services?.length ? `${r.services.length} ${r.services.length === 1 ? 'serviço' : 'serviços'}: ${r.services.join(', ')}` : 'nenhum serviço declarado';
    const warn = r.warnings?.length;
    box.className = `check ${warn ? 'warn' : 'ok'}`;
    box.innerHTML = `<span class="dot ${warn ? 'warn' : 'ok'}"></span>
      <div><strong>${warn ? 'Sobe, mas tem aviso' : 'Compose válido'}</strong>
      <small>${esc(svc)}</small>
      ${warn ? `<ul class="check-list">${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}</div>`;
    if (!$('#pName').value && r.name) $('#pName').placeholder = `Usa "${r.name}" se ficar vazio`;
    return;
  }
  box.className = 'check err';
  box.innerHTML = `<span class="dot err"></span>
    <div><strong>${r.compose === false ? 'Isso não é um compose' : 'Esse arquivo não sobe'}</strong>
    <small>${r.compose === false ? 'O arquivo não tem uma seção "services:".' : 'O docker compose recusou o arquivo:'}</small>
    ${r.error ? `<pre class="check-err">${esc(r.error)}</pre>` : ''}</div>`;
}

// Tirar da lista é coisa só do painel: o projeto cadastrado é esquecido e, se ainda sobrarem
// containers parados, eles ficam escondidos. Nada é apagado no Docker, e se subir de novo, volta.
async function removeFromPanel({ reg, project, container, title }) {
  const parado = project || container;
  if (!(await askConfirm({
    title: `Remover "${title}" do painel?`,
    text: parado
      ? 'Sai da lista e dos contadores. Nada é apagado no Docker: os containers continuam aí, parados. Se o projeto subir de novo, ele volta para a lista sozinho.'
      : 'Os containers não são afetados.',
    ok: 'Remover', danger: false,
  }))) return;
  try {
    if (reg) await api(`/api/projects/${reg.id}`, { method: 'DELETE' });
    if (parado) await api('/api/docker/hidden', { method: 'POST', body: { key: project ? `p:${project}` : `c:${container}` } });
    if (reg) await loadProjects();
    await loadDocker();
    render(false);
    toast('Removido do painel');
  } catch (e) { toast(e.message, 'err'); }
}

async function unhide(key) {
  try {
    await api(`/api/docker/hidden/${encodeURIComponent(key)}`, { method: 'DELETE' });
    await loadDocker();
    render(false);
    toast('De volta à lista');
  } catch (e) { toast(e.message, 'err'); }
}

async function addProject(path, name, btn) {
  try {
    await api('/api/projects', { method: 'POST', body: { path, name } });
    await loadProjects();
    render(false);
    toast('Projeto adicionado');
    if ($('#projModal').open) treeRender(); // a árvore passa a mostrar "no painel"
    return true;
  } catch (e) {
    if (btn || !$('#projModal').open) toast(e.message, 'err');
    else $('#projError').textContent = e.message;
    return false;
  }
}

async function removeProject(p) {
  if (!(await askConfirm({ title: `Remover "${p.name}" do painel?`, text: 'Os containers não são afetados.', ok: 'Remover' }))) return;
  try {
    await api(`/api/projects/${p.id}`, { method: 'DELETE' });
    await loadProjects();
    render(false);
    toast('Projeto removido do painel');
  } catch (e) { toast(e.message, 'err'); }
}

$('#projForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const path = form.path.value.trim();
  if (!path) { $('#projError').textContent = 'Informe o caminho.'; return; }
  if (await addProject(path, form.name.value.trim())) $('#projModal').close();
});

/* ------------------------------------------------------------------ */
/* Nomes amigáveis (projetos e containers)                             */
/* ------------------------------------------------------------------ */
let namesCtx = null;

function openNamesModal({ dir, project, container } = {}) {
  const all = state.docker?.containers || [];
  let list;
  if (container) list = [container];
  else if (dir) list = all.filter((c) => c.workdir === dir);
  else list = all.filter((c) => c.project === project);
  dir = dir || list[0]?.workdir || '';
  project = project || list[0]?.project || '';
  const reg = dir ? state.projects.find((p) => p.path === dir) : null;
  // Só dá para guardar nome do projeto se ele estiver dentro de PROJECTS_DIR (vira um projeto cadastrado)
  const canProject = !container && !!dir && (!!reg || (state.docker?.compose && underRoot(dir)));
  namesCtx = { dir, project, reg, canProject, list };

  const form = $('#namesForm');
  form.reset();
  $('#namesError').textContent = '';
  $('#namesProject').hidden = !canProject;
  $('#nmTech').textContent = project ? `compose: ${project}${dir ? ` · ${dir}` : ''}` : (container ? `container: ${container.name}` : '');
  form.pname.value = reg?.name || '';
  form.pname.placeholder = projectTitle(project, dir);
  form.pdesc.value = reg?.description || '';
  $('#namesList').innerHTML = list.length ? list.map((c, i) => {
    const tech = c.project && c.service ? c.service : c.name;
    return `<div class="field name-row">
      <label for="nm${i}"><span class="mono">${esc(tech)}</span><span class="opt">${esc(c.image.replace(/@sha256:.*/, ''))}</span></label>
      <input id="nm${i}" data-key="${esc(c.key)}" maxlength="80" value="${esc(c.alias || '')}" placeholder="${esc(prettify(tech))}">
    </div>`;
  }).join('') : '<p class="hint">Projeto desligado: os containers aparecem aqui quando ele estiver rodando.</p>';
  $('#namesContainersLabel').hidden = !list.length;
  $('#namesModal').showModal();
  setTimeout(() => (canProject ? form.pname : form.querySelector('[data-key]'))?.focus(), 50);
}

$('#namesForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!namesCtx) return;
  const form = e.currentTarget;
  const { dir, reg, canProject } = namesCtx;
  const name = form.pname.value.trim();
  const description = form.pdesc.value.trim();
  try {
    if (canProject && reg) {
      await api(`/api/projects/${reg.id}`, { method: 'PUT', body: { name: name || reg.name, description } });
    } else if (canProject && (name || description)) {
      await api('/api/projects', { method: 'POST', body: { path: dir, name, description } });
    }
    const items = [...document.querySelectorAll('#namesList [data-key]')].map((inp) => ({ key: inp.dataset.key, name: inp.value.trim() }));
    if (items.length) await api('/api/service-names', { method: 'PUT', body: { items } });
    $('#namesModal').close();
    await Promise.all([loadProjects(), loadDocker()]);
    render(false);
    toast('Nomes atualizados');
  } catch (err) { $('#namesError').textContent = err.message; }
});

/* ------------------------------------------------------------------ */
/* Fontes de documentação                                              */
/* ------------------------------------------------------------------ */
let editingSource = null;
let srcExts = new Set(['md']);

function sourceBody(form) {
  return {
    path: form.path.value.trim(),
    name: form.elements.name.value.trim(),
    extensions: [...srcExts].join(', '),
    recursive: form.recursive.checked,
    max_depth: Number(form.max_depth.value),
    exclude: form.exclude.value,
    sort: form.sort.value,
    show: Number(form.show.value),
  };
}

function openSourceModal(src = null) {
  editingSource = src;
  const form = $('#srcForm');
  form.reset();
  $('#srcError').textContent = '';
  $('#srcPreviewText').textContent = 'Veja quantos arquivos entram antes de salvar.';
  $('#srcPreviewList').innerHTML = '';
  $('#srcBrowser').hidden = true;
  $('#srcTitle').textContent = src ? `Regras de "${src.name}"` : 'Adicionar documentação';
  $('#srcDelete').hidden = !src;
  $('#srcRootHint').textContent = state.docsRoot
    ? `Precisa estar dentro de ${state.docsRoot}. Pastas ocultas (.algo) nunca entram.`
    : 'DOCS_ROOT não está configurado no .env.';
  form.path.value = src?.path || '';
  form.elements.name.value = src?.name || '';
  form.recursive.checked = src ? !!src.recursive : true;
  form.max_depth.value = src?.max_depth ?? 5;
  form.exclude.value = src?.exclude || '';
  form.sort.value = src?.sort || 'recent';
  form.show.value = src?.show ?? 15;
  srcExts = new Set((src?.extensions || 'md').split(/[\s,]+/).filter(Boolean));
  renderExtChips();
  syncDepth();
  $('#srcModal').showModal();
  setTimeout(() => form.path.focus(), 50);
}

function renderExtChips() {
  $('#srcExts').innerHTML = (state.docAllowed.length ? state.docAllowed : ['md', 'txt', 'pdf'])
    .map((e) => `<button type="button" data-ext="${e}" aria-pressed="${srcExts.has(e)}">.${e}</button>`).join('');
}
function syncDepth() { $('#sDepth').disabled = !$('#sRecursive').checked; }

$('#srcExts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ext]');
  if (!b) return;
  const ext = b.dataset.ext;
  if (srcExts.has(ext)) { if (srcExts.size > 1) srcExts.delete(ext); } else srcExts.add(ext);
  renderExtChips();
});
$('#sRecursive').addEventListener('change', syncDepth);

// Navegador de pastas
async function browseTo(path) {
  try {
    const r = await api(`/api/fs/dirs?path=${encodeURIComponent(path || state.docsRoot)}`);
    $('#srcBrowser').hidden = false;
    $('#srcCwd').textContent = r.path;
    $('#srcCwd').dataset.path = r.path;
    $('#srcUp').disabled = !r.parent;
    $('#srcUp').dataset.path = r.parent || '';
    $('#srcDirs').innerHTML = (r.dirs.length
      ? r.dirs.map((d) => `<li data-browse="${esc(d.path)}">${icon('folder')}<span class="row-text"><span class="row-name"><span>${esc(d.name)}</span></span></span></li>`).join('')
      : '<li class="p-empty">Sem subpastas.</li>')
      + (r.files ? `<li class="p-empty">${r.files} ${r.files === 1 ? 'arquivo' : 'arquivos'} de documentação nesta pasta</li>` : '');
  } catch (e) { $('#srcError').textContent = e.message; }
}
$('#srcBrowseBtn').addEventListener('click', () => {
  if (!$('#srcBrowser').hidden) { $('#srcBrowser').hidden = true; return; }
  const cur = $('#sPath').value.trim();
  browseTo(cur && state.docsRoot && cur.startsWith(state.docsRoot) ? cur : state.docsRoot);
});
$('#srcDirs').addEventListener('click', (e) => {
  const li = e.target.closest('[data-browse]');
  if (li) browseTo(li.dataset.browse);
});
$('#srcUp').addEventListener('click', () => { if ($('#srcUp').dataset.path) browseTo($('#srcUp').dataset.path); });
$('#srcPick').addEventListener('click', () => {
  $('#sPath').value = $('#srcCwd').dataset.path;
  $('#srcBrowser').hidden = true;
  testSourceRules();
});

async function testSourceRules() {
  const body = sourceBody($('#srcForm'));
  if (!body.path) { $('#srcError').textContent = 'Informe o caminho.'; return; }
  $('#srcError').textContent = '';
  $('#srcPreviewText').textContent = 'Lendo a pasta…';
  try {
    const r = await api('/api/docsources/preview', { method: 'POST', body });
    $('#srcPreviewText').innerHTML = `<strong>${r.count}${r.truncated ? '+' : ''}</strong> ${r.count === 1 ? 'arquivo entra' : 'arquivos entram'} com essas regras${r.count > r.sample.length ? '. Primeiros:' : ':'}`;
    $('#srcPreviewList').innerHTML = r.sample.map((x) => `<li>${esc(x)}</li>`).join('');
  } catch (e) {
    $('#srcPreviewText').textContent = '';
    $('#srcPreviewList').innerHTML = '';
    $('#srcError').textContent = e.message;
  }
}
$('#srcTest').addEventListener('click', testSourceRules);

$('#srcForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = sourceBody(e.currentTarget);
  if (!body.path) { $('#srcError').textContent = 'Informe o caminho.'; return; }
  try {
    const saved = editingSource
      ? await api(`/api/docsources/${editingSource.id}`, { method: 'PUT', body })
      : await api('/api/docsources', { method: 'POST', body });
    $('#srcModal').close();
    wiki.selected = saved.id;
    wikiForceReload();
    await loadDocs(true);
    render(false);
    toast(editingSource ? 'Regras atualizadas' : 'Documentação adicionada');
  } catch (err) { $('#srcError').textContent = err.message; }
});

async function removeSource(src) {
  if (!(await askConfirm({ title: `Remover "${src.name}" do painel?`, text: 'Os arquivos não são apagados.', ok: 'Remover' }))) return false;
  try {
    await api(`/api/docsources/${src.id}`, { method: 'DELETE' });
    await loadDocs();
    render(false);
    toast('Fonte removida do painel');
    return true;
  } catch (e) { toast(e.message, 'err'); return false; }
}
$('#srcDelete').addEventListener('click', async () => {
  if (editingSource && (await removeSource(editingSource))) $('#srcModal').close();
});

/* ------------------------------------------------------------------ */
/* Documentação: pastas à esquerda, wiki (Docsify) ao lado             */
/* ------------------------------------------------------------------ */
const wiki = { selected: null, routes: {}, reading: false };
try {
  wiki.selected = Number(localStorage.getItem('painel.wiki.src')) || null;
  wiki.routes = JSON.parse(localStorage.getItem('painel.wiki.routes') || '{}');
} catch { /* sem storage */ }

function wikiPersist() {
  try {
    localStorage.setItem('painel.wiki.src', String(wiki.selected ?? ''));
    localStorage.setItem('painel.wiki.routes', JSON.stringify(wiki.routes));
  } catch { /* sem storage */ }
}

const wikiUrl = (id) => `/wiki/${id}/${wiki.routes[id] ? '#' + wiki.routes[id] : ''}`;

function wikiRender() {
  if (!state.sources.some((s) => s.id === wiki.selected)) wiki.selected = state.sources[0]?.id ?? null;
  $('#wikiSources').innerHTML = state.sources.length ? state.sources.map((src) => {
    const r = state.sourceFiles[src.id] || { files: [] };
    const n = r.files.length;
    return `<li class="wsrc${src.id === wiki.selected ? ' active' : ''}">
      <button type="button" class="wsrc-main" data-wsrc="${src.id}" title="${esc(src.path)}&#10;${esc(rulesSummary(src))}">
        <span class="mono-tile" style="${tileStyle('crease')}">${icon('book')}</span>
        <span class="row-text"><span class="row-name"><span>${esc(src.name)}</span></span>
        <span class="row-sub">${n}${r.truncated ? '+' : ''} ${n === 1 ? 'arquivo' : 'arquivos'}${r.error ? ' · erro' : ''}</span></span>
      </button>
      <button type="button" class="icon-btn more" data-menu="source" data-id="${src.id}" aria-label="Ações de ${esc(src.name)}">${icon('more')}</button>
    </li>`;
  }).join('') : '';

  const frame = $('#wikiFrame');
  const has = wiki.selected != null;
  // Sem pastas, a coluna some: o convite grande para adicionar ocupa a área toda
  $('.wiki-side').hidden = !state.sources.length;
  $('#wiki').classList.toggle('no-sources', !state.sources.length);
  frame.hidden = !has;
  $('#wikiEmpty').hidden = has;
  $('#wikiBar').hidden = !has;
  // No celular mostra uma coluna por vez; sem pastas, mostra direto o convite para adicionar
  $('#wiki').classList.toggle('reading', !has || wiki.reading);
  if (!has) return;
  const src = state.sources.find((s) => s.id === wiki.selected);
  $('#wikiTitle').textContent = src.name;
  $('#wikiTitle').title = src.path;
  $('#wikiOpenTab').href = wikiUrl(src.id);
  if (frame.dataset.src !== String(src.id)) {
    frame.dataset.src = String(src.id);
    frame.src = wikiUrl(src.id);
  }
}

function wikiSelect(id, route) {
  wiki.selected = id;
  if (route !== undefined) wiki.routes[id] = route;
  wiki.reading = true;
  wikiPersist();
  wikiForceReload();
  if (state.filter === 'docs') wikiRender();
}

function wikiForceReload() {
  $('#wikiFrame').dataset.src = '';
}

// A wiki avisa a página aberta: guardamos para reabrir no mesmo ponto
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.type !== 'painel-wiki-route') return;
  if (e.source !== $('#wikiFrame').contentWindow || wiki.selected == null) return;
  wiki.routes[wiki.selected] = e.data.path;
  wikiPersist();
  $('#wikiOpenTab').href = wikiUrl(wiki.selected);
});

$('#wikiSources').addEventListener('click', (e) => {
  const b = e.target.closest('[data-wsrc]');
  if (!b) return;
  const id = Number(b.dataset.wsrc);
  if (id === wiki.selected) { wiki.reading = true; return wikiRender(); }
  wiki.selected = id;
  wiki.reading = true;
  wikiPersist();
  wikiRender();
});
$('#wikiBack').addEventListener('click', () => { wiki.reading = false; wikiRender(); });

/* ------------------------------------------------------------------ */
/* Formulário de link                                                  */
/* ------------------------------------------------------------------ */
let editingLink = null;

function openLinkModal(link = null, preset = {}) {
  editingLink = link;
  const form = $('#linkForm');
  form.reset();
  $('#linkError').textContent = '';
  $$('#linkForm [aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
  $('#fCat').innerHTML = state.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');
  if (!state.categories.length) {
    toast('Crie uma categoria primeiro', 'err');
    return openSettings('cats');
  }
  const v = link || preset;
  const currentCat = state.filter.startsWith('cat:') ? Number(state.filter.slice(4)) : null;
  form.name.value = v.name || '';
  form.url.value = v.url || '';
  form.type.value = v.type || 'url';
  form.description.value = v.description || '';
  form.group_name.value = v.group_name || '';
  form.group_label.value = v.group_label || '';
  syncGroupLabel();
  $('#groupList').innerHTML = [...new Set(state.links.map((x) => x.group_name).filter(Boolean))].sort()
    .map((g) => `<option value="${esc(g)}">`).join('');
  form.pinned.checked = !!v.pinned;
  form.category_id.value = String(v.category_id || currentCat || guessCategory(v.type) || state.categories[0].id);
  $('#linkModalTitle').textContent = link ? 'Editar link' : 'Novo link';
  $('#linkDelete').hidden = !link;
  $('#linkModal').showModal();
  setTimeout(() => (link ? form.url : form.name).focus(), 50);
}

// "Nome no grupo" só aparece com grupo preenchido, e vem com uma sugestão que o usuário pode trocar
function syncGroupLabel() {
  const form = $('#linkForm');
  const group = form.group_name.value.trim();
  $('#fGroupLabelField').hidden = !group;
  if (group && !form.group_label.value.trim()) form.group_label.value = suggestLabel(form.name.value.trim(), group);
}
$('#fGroup').addEventListener('change', syncGroupLabel);
$('#fGroup').addEventListener('blur', syncGroupLabel);

function guessCategory(type) {
  if (type === 'doc' || type === 'file') return state.categories.find((c) => /doc|wiki/i.test(c.name))?.id;
  if (type === 'docker') return state.categories.find((c) => /docker|projet|dev/i.test(c.name))?.id;
  return null;
}

$('#linkForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const body = {
    name: form.name.value.trim(),
    url: form.url.value.trim(),
    type: form.type.value,
    category_id: Number(form.category_id.value),
    description: form.description.value.trim(),
    group_name: form.group_name.value.trim(),
    group_label: form.group_name.value.trim() ? form.group_label.value.trim() : '',
    pinned: form.pinned.checked,
  };
  if (/^\d{2,5}(\/|$)/.test(body.url)) body.url = ':' + body.url;
  if (body.type === 'url' && /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(body.url)) body.url = 'https://' + body.url;
  let bad = false;
  [['name', body.name], ['url', body.url]].forEach(([k, val]) => {
    if (val) form[k].removeAttribute('aria-invalid'); else form[k].setAttribute('aria-invalid', 'true');
    bad = bad || !val;
  });
  if (bad) { $('#linkError').textContent = 'Preencha nome e endereço.'; return; }
  try {
    if (editingLink) await api(`/api/links/${editingLink.id}`, { method: 'PUT', body });
    else await api('/api/links', { method: 'POST', body });
    $('#linkModal').close();
    await loadState();
    render(false);
    toast(editingLink ? 'Link atualizado' : 'Link adicionado');
    loadHealth();
  } catch (err) { $('#linkError').textContent = err.message; }
});

$('#linkDelete').addEventListener('click', async () => {
  if (!editingLink) return;
  const l = editingLink;
  if (!(await askConfirm({ title: `Excluir o link "${l.name}"?`, ok: 'Excluir' }))) return;
  try {
    await api(`/api/links/${l.id}`, { method: 'DELETE' });
    $('#linkModal').close();
    await loadState();
    render(false);
    toast('Link excluído');
  } catch (e) { $('#linkError').textContent = e.message; }
});

/* ------------------------------------------------------------------ */
/* Configurações (salvar/restaurar, categorias, organizador, plugins)  */
/* ------------------------------------------------------------------ */
const SETTINGS = [
  { id: 'backup', icon: 'download', name: 'Salvar e restaurar', sub: () => 'Arquivo .vinco', color: 'sky' },
  { id: 'cats', icon: 'folder', name: 'Categorias', sub: () => `${state.categories.length} ${state.categories.length === 1 ? 'categoria' : 'categorias'}`, color: 'crease' },
  { id: 'tree', icon: 'tree', name: 'Organizador', sub: () => `${state.links.length} links em árvore`, color: 'sage' },
  { id: 'plugins', icon: 'plug', name: 'Plugins', sub: () => { const n = state.plugins.filter((x) => x.enabled).length; return `${state.plugins.length} ${state.plugins.length === 1 ? 'plugin' : 'plugins'}${n ? ` · ${n} ${n === 1 ? 'ligado' : 'ligados'}` : ''}`; }, color: 'fold' },
];
const settings = { section: 'backup', reading: false, sig: '', treeClosed: new Set() };
try { settings.section = localStorage.getItem('painel.settings') || 'backup'; } catch { /* sem storage */ }
if (!SETTINGS.some((x) => x.id === settings.section)) settings.section = 'backup';
let restoreText = '';
let restoreSummary = null;

function openSettings(section, editCat = null) {
  settings.section = section;
  settings.reading = true;
  try { localStorage.setItem('painel.settings', section); } catch { /* sem storage */ }
  settings.sig = '';
  if (state.filter !== 'settings') setFilter('settings'); else renderSettings();
  if (section === 'cats') resetCatForm(editCat);
}

// Redesenha só quando algo que aparece na tela mudou: a atualização automática (a cada 10 s)
// não pode apagar o que está sendo digitado num formulário
function renderSettings() {
  const sec = SETTINGS.find((x) => x.id === settings.section) || SETTINGS[0];
  $('#setNav').innerHTML = SETTINGS.map((x) => `<li class="wsrc${x.id === sec.id ? ' active' : ''}">
      <button type="button" class="wsrc-main" data-set-sec="${x.id}">
        <span class="mono-tile" style="${tileStyle(x.color)}">${icon(x.icon)}</span>
        <span class="row-text"><span class="row-name"><span>${esc(x.name)}</span></span><span class="row-sub">${esc(x.sub())}</span></span>
      </button>
    </li>`).join('');
  $('#settings').classList.toggle('reading', settings.reading);
  const sig = JSON.stringify([sec.id, state.categories, state.links, [...settings.treeClosed], restoreSummary, state.plugins]);
  if (sig === settings.sig) return;
  settings.sig = sig;
  $('#setTile').style.cssText = tileStyle(sec.color);
  $('#setTile').innerHTML = icon(sec.icon);
  $('#setTitle').textContent = sec.name;
  const body = $('#setBody');
  if (sec.id === 'backup') body.innerHTML = backupPanel();
  else if (sec.id === 'cats') { body.innerHTML = catsPanel(); renderCatList(); resetCatForm(catDraft.id ? catOf(catDraft.id) : null, false); }
  else if (sec.id === 'tree') body.innerHTML = treePanel();
  else body.innerHTML = pluginsPanel();
}

$('#setBack').addEventListener('click', () => { settings.reading = false; renderSettings(); });

/* ---------- Salvar e restaurar ---------- */
function backupPanel() {
  let theme = '';
  try { theme = localStorage.getItem('painel.theme') || ''; } catch { /* sem storage */ }
  const href = `/api/backup?theme=${encodeURIComponent(theme)}&filter=${encodeURIComponent(state.homeFilter || 'all')}`;
  return `<div class="set-panel">
    <section class="set-card">
      <h3>${icon('download')}Salvar</h3>
      <p>Baixa um arquivo <code>.vinco</code> com tudo do painel: categorias, links (com grupos e favoritos), projetos Docker, nomes amigáveis, pastas de documentação, plugins ligados e as preferências deste aparelho (tema e tela aberta).</p>
      <a class="btn btn-primary" href="${esc(href)}" download data-backup-download>${icon('download')}Baixar cópia</a>
    </section>
    <section class="set-card">
      <h3>${icon('upload')}Restaurar</h3>
      <p>Escolha um arquivo <code>.vinco</code>. Antes de mudar qualquer coisa, o Vinco mostra o que tem nele e pergunta se é para substituir tudo ou mesclar com o que já existe.</p>
      <label class="btn btn-ghost file-btn">${icon('upload')}Escolher arquivo…<input type="file" id="restoreFile" accept=".vinco,.yaml,.yml,text/yaml" hidden></label>
      ${restoreSummary ? restorePreview(restoreSummary) : ''}
    </section>
  </div>`;
}

function restorePreview(r) {
  const when = r.exported_at ? new Date(r.exported_at) : null;
  const n = (v, one, many) => `<b>${v}</b> ${v === 1 ? one : many}`;
  const list = (title, items, cls) => (items.length ? `<div class="restore-note ${cls}">${icon('alert')}<div><strong>${title}</strong><ul>${items.map((x) => `<li class="mono">${esc(x)}</li>`).join('')}</ul></div></div>` : '');
  return `<div class="restore-box">
    <p class="restore-head">${icon('filetext')}Arquivo ${when && !Number.isNaN(+when) ? `de ${when.toLocaleString('pt-BR')}` : 'escolhido'}</p>
    <ul class="restore-counts">
      <li>${n(r.categories, 'categoria', 'categorias')}</li>
      <li>${n(r.links, 'link', 'links')}</li>
      <li>${n(r.projects, 'projeto Docker', 'projetos Docker')}</li>
      <li>${n(r.service_names, 'nome amigável', 'nomes amigáveis')}</li>
      <li>${n(r.doc_sources, 'pasta de documentação', 'pastas de documentação')}</li>
      ${r.plugins?.length ? `<li>${n(r.plugins.length, 'plugin ligado', 'plugins ligados')}</li>` : ''}
      ${r.prefs?.theme ? `<li>tema <b>${r.prefs.theme === 'dark' ? 'escuro' : 'claro'}</b></li>` : ''}
    </ul>
    ${list('Caminhos que não existem nesta máquina: entram no painel, mas só funcionam onde o caminho existir.', r.missing, 'warn')}
    ${list('Pastas de documentação fora da pasta de documentação desta máquina: não serão importadas.', r.ignored, 'err')}
    <p class="restore-ask">Como restaurar?</p>
    <div class="restore-actions">
      <button type="button" class="btn btn-ghost" data-restore="cancel">Cancelar</button>
      <span class="spacer"></span>
      <button type="button" class="btn btn-ghost" data-restore="merge" title="Adiciona o que não existe e mantém o que já está no painel">Mesclar</button>
      <button type="button" class="btn btn-danger" data-restore="replace" title="O painel fica igual ao arquivo">Substituir tudo</button>
    </div>
  </div>`;
}

document.addEventListener('change', async (e) => {
  if (e.target.id !== 'restoreFile') return;
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    restoreText = await file.text();
    restoreSummary = await api('/api/backup/preview', { method: 'POST', body: { text: restoreText } });
    renderSettings();
  } catch (err) { restoreText = ''; restoreSummary = null; toast(err.message, 'err'); }
});

async function runRestore(mode) {
  if (mode === 'cancel') { restoreText = ''; restoreSummary = null; return renderSettings(); }
  if (mode === 'replace' && !(await askConfirm({
    title: 'Substituir tudo pelo arquivo?',
    text: 'Categorias, links, projetos, nomes amigáveis e pastas de documentação do painel serão trocados pelos do arquivo. Dica: baixe uma cópia antes.',
    ok: 'Substituir tudo',
  }))) return;
  try {
    const r = await api('/api/backup/restore', { method: 'POST', body: { text: restoreText, mode } });
    // Preferências do aparelho que vieram no arquivo
    if (r.prefs?.theme) {
      try { localStorage.setItem('painel.theme', r.prefs.theme); } catch { /* sem storage */ }
      document.documentElement.dataset.theme = r.prefs.theme;
      syncThemeIcon();
    }
    if (r.prefs?.filter && r.prefs.filter !== 'settings') state.homeFilter = r.prefs.filter;
    restoreText = '';
    restoreSummary = null;
    await Promise.all([loadState(), loadDocs(true), loadProjects(), loadDocker(), loadPlugins()]);
    wikiForceReload();
    render(false);
    const a = r.added;
    toast(`Restaurado: ${a.categories} categoria(s), ${a.links} link(s), ${a.projects} projeto(s), ${a.doc_sources} pasta(s)`);
    loadHealth();
  } catch (err) { toast(err.message, 'err'); }
}

/* ---------- Categorias (antes era um modal) ---------- */
const catDraft = { id: null, icon: 'folder', color: 'coral' };

function catsPanel() {
  return `<div class="set-panel">
    <p class="set-intro">Arraste para mudar a ordem. Excluir uma categoria exclui os links dela.</p>
    <ul class="cat-list" id="catList" data-sort-list="cats"></ul>
    <form class="cat-form" id="catForm" novalidate>
      <div class="field">
        <label for="cName" id="catFormTitle">Nova categoria</label>
        <input id="cName" name="name" maxlength="60" placeholder="Ex: Financeiro" required>
      </div>
      <div class="field"><label>Ícone</label><div class="picker" id="iconPicker"></div></div>
      <div class="field"><label>Cor</label><div class="picker" id="colorPicker"></div></div>
      <p class="form-error" id="catError" role="alert"></p>
      <div class="cat-form-actions">
        <button type="button" class="btn btn-ghost" id="catCancel" hidden>Cancelar edição</button>
        <button type="submit" class="btn btn-primary" id="catSubmit">${icon('plus')}Adicionar</button>
      </div>
    </form>
  </div>`;
}

function renderCatList() {
  const list = state.categories;
  const box = $('#catList');
  if (!box) return;
  box.innerHTML = list.length ? list.map((c) => `<li data-sort="${c.id}" class="${catDraft.id === c.id ? 'editing' : ''}">
    <span class="mono-tile" style="${tileStyle(c.color)}">${icon(c.icon)}</span>
    <span class="name">${esc(c.name)}</span>
    <span class="cat-count mono">${state.links.filter((l) => l.category_id === c.id).length}</span>
    <button type="button" class="icon-btn" data-cat-act="edit" data-id="${c.id}" aria-label="Editar ${esc(c.name)}">${icon('edit')}</button>
    <button type="button" class="icon-btn" data-cat-act="del" data-id="${c.id}" aria-label="Excluir ${esc(c.name)}">${icon('trash')}</button>
  </li>`).join('') : '<li class="name" style="color:var(--subtle)">Nenhuma categoria.</li>';
}

function resetCatForm(edit = null, focus = true) {
  const form = $('#catForm');
  if (!form) return;
  catDraft.id = edit?.id ?? null;
  catDraft.icon = edit?.icon || 'folder';
  catDraft.color = edit?.color || 'coral';
  form.name.value = edit?.name || '';
  $('#catError').textContent = '';
  $('#catFormTitle').textContent = edit ? `Editando "${edit.name}"` : 'Nova categoria';
  $('#catSubmit').innerHTML = edit ? `${icon('check')}Salvar` : `${icon('plus')}Adicionar`;
  $('#catCancel').hidden = !edit;
  $('#iconPicker').innerHTML = CAT_ICONS.map((n) => `<button type="button" data-pick-icon="${n}" aria-label="${n}" aria-pressed="${n === catDraft.icon}">${icon(n)}</button>`).join('');
  $('#colorPicker').innerHTML = Object.entries(COLORS).map(([n, hex]) => `<button type="button" data-pick-color="${n}" aria-label="${n}" aria-pressed="${n === catDraft.color}"><span class="swatch" style="background:${hex}"></span></button>`).join('');
  $$('#catList li').forEach((li) => li.classList.toggle('editing', Number(li.dataset.sort) === catDraft.id));
  if (edit && focus) { form.name.focus(); form.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}

async function afterCatChange(msg) {
  await loadState();
  settings.sig = '';
  render(false);
  if (msg) toast(msg);
}

$('#settings').addEventListener('click', async (e) => {
  const sec = e.target.closest('[data-set-sec]');
  if (sec) return openSettings(sec.dataset.setSec);
  const rs = e.target.closest('[data-restore]');
  if (rs) return runRestore(rs.dataset.restore);
  if (e.target.closest('[data-backup-download]')) return toast('Baixando a cópia…');
  const tg = e.target.closest('[data-tree-toggle]');
  if (tg) {
    const id = Number(tg.dataset.treeToggle);
    if (settings.treeClosed.has(id)) settings.treeClosed.delete(id); else settings.treeClosed.add(id);
    return renderSettings();
  }
  const te = e.target.closest('[data-tree-edit]');
  if (te) { const l = state.links.find((x) => x.id === Number(te.dataset.treeEdit)); return l && openLinkModal(l); }
  const po = e.target.closest('[data-plugin-open]');
  if (po) return openPluginModal(po.dataset.pluginOpen);
  const pi = e.target.closest('[data-pick-icon]');
  if (pi) {
    catDraft.icon = pi.dataset.pickIcon;
    $$('[data-pick-icon]').forEach((b) => b.setAttribute('aria-pressed', b === pi));
    return;
  }
  const pc = e.target.closest('[data-pick-color]');
  if (pc) {
    catDraft.color = pc.dataset.pickColor;
    $$('[data-pick-color]').forEach((b) => b.setAttribute('aria-pressed', b === pc));
    return;
  }
  if (e.target.closest('#catCancel')) return resetCatForm();
  const act = e.target.closest('[data-cat-act]');
  if (!act) return;
  const id = Number(act.dataset.id);
  const c = catOf(id);
  if (act.dataset.catAct === 'edit') return resetCatForm(c);
  if (act.dataset.catAct === 'del') {
    const n = state.links.filter((l) => l.category_id === id).length;
    if (!(await askConfirm({ title: `Excluir a categoria "${c.name}"?`, text: n ? `Os ${n} link(s) dela também serão excluídos.` : '', ok: 'Excluir' }))) return;
    try {
      await api(`/api/categories/${id}`, { method: 'DELETE' });
      if (state.homeFilter === `cat:${id}`) state.homeFilter = 'all';
      if (catDraft.id === id) catDraft.id = null;
      await afterCatChange('Categoria excluída');
      resetCatForm();
    } catch (err) { toast(err.message, 'err'); }
  }
});

$('#settings').addEventListener('submit', async (e) => {
  if (e.target.id !== 'catForm') return;
  e.preventDefault();
  const name = e.target.name.value.trim();
  if (!name) { $('#catError').textContent = 'Dê um nome para a categoria.'; return; }
  const body = { name, icon: catDraft.icon, color: catDraft.color };
  const editing = catDraft.id;
  try {
    if (editing) await api(`/api/categories/${editing}`, { method: 'PUT', body });
    else await api('/api/categories', { method: 'POST', body });
    catDraft.id = null;
    await afterCatChange(editing ? 'Categoria atualizada' : 'Categoria criada');
    resetCatForm();
  } catch (err) { $('#catError').textContent = err.message; }
});

/* ---------- Organizador (árvore, como os favoritos do navegador) ---------- */
// Categoria = pasta, grupo = subpasta, link = item. Arrastar move entre pastas e reordena.
function treePanel() {
  if (!state.categories.length) return `<div class="set-panel"><p class="set-intro">Crie uma categoria primeiro, em Categorias.</p></div>`;
  const linkNode = (l) => `<li class="tree-node" data-kind="link" data-sort="${l.id}">
      <div class="tree-row">
        <span class="tree-mono">${esc(initials(l.name))}</span>
        <span class="tree-name">${esc(l.name)}${l.pinned ? icon('star', 'pin') : ''}</span>
        <span class="tree-host mono" title="${esc(hostOf(l.url))}">${esc(hostOf(l.url))}</span>
        <button type="button" class="icon-btn" data-tree-edit="${l.id}" aria-label="Editar ${esc(l.name)}">${icon('edit')}</button>
      </div>
    </li>`;
  const cats = state.categories.map((c) => {
    const links = state.links.filter((l) => l.category_id === c.id);
    const seen = new Map();
    const items = [];
    links.forEach((l) => {
      const k = groupKey(l);
      if (!k) return items.push(linkNode(l));
      if (!seen.has(k)) { seen.set(k, { name: l.group_name.trim(), links: [] }); items.push(seen.get(k)); }
      seen.get(k).links.push(l);
    });
    const html = items.map((it) => (typeof it === 'string' ? it : `<li class="tree-node tree-group" data-kind="group" data-group="${esc(it.name)}" data-sort="g:${it.links.map((l) => l.id).join('-')}">
        <div class="tree-row tree-group-row" data-drop-into>${icon('layers')}<span class="tree-name">${esc(it.name)}</span><span class="tree-count mono">${it.links.length}</span></div>
        <ul class="tree-children" data-sort-list="tgrp:${c.id}" data-sort-family="tree">${it.links.map(linkNode).join('')}</ul>
      </li>`)).join('');
    const closed = settings.treeClosed.has(c.id);
    return `<li class="tree-node tree-cat${closed ? ' closed' : ''}" data-kind="cat" data-sort="cat:${c.id}">
      <div class="tree-row tree-folder" data-tree-toggle="${c.id}" data-drop-into>
        ${icon('chevron', 'tree-chev')}<span class="tree-folder-ico" style="color:${COLORS[c.color] || COLORS.coral}">${icon('folder')}</span>
        <span class="tree-name">${esc(c.name)}</span><span class="tree-count mono">${links.length}</span>
      </div>
      <ul class="tree-children" data-sort-list="tcat:${c.id}" data-sort-family="tree"${closed ? ' hidden' : ''}>${html}</ul>
    </li>`;
  }).join('');
  return `<div class="set-panel">
    <p class="set-intro">Arraste links e grupos entre as categorias, como nos favoritos do navegador. Solte um link sobre um grupo para juntar ao grupo, ou tire de lá para separar. Arraste as pastas para ordenar as categorias. Clique numa pasta para abrir ou fechar.</p>
    <ul class="tree" data-sort-list="tree-root" data-sort-family="root">${cats}</ul>
  </div>`;
}

async function saveTree() {
  const items = [];
  $$('#settings .tree-cat').forEach((catEl) => {
    const cat = Number(catEl.dataset.sort.slice(4));
    catEl.querySelectorAll(':scope > .tree-children > li').forEach((li) => {
      if (li.dataset.kind === 'link') return items.push({ id: Number(li.dataset.sort), category_id: cat, group_name: '' });
      li.querySelectorAll(':scope > .tree-children > li').forEach((x) => items.push({ id: Number(x.dataset.sort), category_id: cat, group_name: li.dataset.group }));
    });
  });
  try {
    await api('/api/links/tree', { method: 'PUT', body: { items } });
    await loadState();
  } catch (e) { toast(e.message, 'err'); }
  settings.sig = '';
  render(false);
}

async function saveCatOrder(list) {
  const ids = [...list.children].map((el) => el.dataset.sort).filter(Boolean).map((k) => Number(String(k).replace(/^cat:/, '')));
  try {
    await api('/api/categories/order', { method: 'PUT', body: { ids } });
    await loadState();
  } catch (e) { toast(e.message, 'err'); }
  settings.sig = '';
  render(false);
}

/* ------------------------------------------------------------------ */
/* Central de notificações (o sino)                                    */
/* ------------------------------------------------------------------ */
// Quem gera os alertas é o servidor (vigia mesmo com o painel fechado). Aqui só mostramos.
state.notifs = { items: [], unread: 0 };

async function loadNotifications() {
  try { state.notifs = await api('/api/notifications'); } catch { return; }
  renderBell();
  if (!$('#notifPanel').hidden) renderNotifList();
}

function renderBell() {
  const n = state.notifs.unread;
  const badge = $('#bellCount');
  badge.hidden = !n;
  badge.textContent = n > 99 ? '99+' : String(n);
  $('#bellBtn').classList.toggle('has-unread', n > 0);
  $('#bellBtn').setAttribute('aria-label', n ? `Notificações: ${n} ${n === 1 ? 'nova' : 'novas'}` : 'Notificações');
}

function timeAgo(iso) {
  const t = new Date(iso);
  const s = (Date.now() - t) / 1000;
  if (Number.isNaN(s)) return '';
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 2 * 86400) return 'ontem';
  return t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

const NOTIF_ICON = { err: 'alert', warn: 'alert', ok: 'checkcircle', info: 'bell' };
function renderNotifList() {
  const items = state.notifs.items;
  $('#notifClear').hidden = !items.length;
  $('#notifList').innerHTML = items.length ? items.map((n) => {
    const plug = n.source !== 'vinco' ? state.plugins.find((x) => x.id === n.source) : null;
    return `<li class="notif ${n.level}${n.read ? '' : ' unread'}">
      <button type="button" class="notif-main" data-notif-go="${n.id}">
        <span class="notif-ico">${icon(NOTIF_ICON[n.level] || 'bell')}</span>
        <span class="notif-text">
          <strong>${esc(n.title)}</strong>
          ${n.text ? `<span>${esc(n.text)}</span>` : ''}
          <small>${esc(timeAgo(n.created_at))}${plug ? ` · ${esc(plug.name)}` : ''}</small>
        </span>
      </button>
      <button type="button" class="icon-btn notif-del" data-notif-del="${n.id}" aria-label="Apagar alerta">${icon('x')}</button>
    </li>`;
  }).join('') : `<li class="notif-empty">${icon('bell')}<span>Nada novo por aqui.</span></li>`;
}

function openNotifs() {
  closeMenu();
  renderNotifList();
  $('#notifPanel').hidden = false;
  $('#bellBtn').setAttribute('aria-expanded', 'true');
  // Abrir o sino conta como "visto": o número some, e os novos continuam destacados nesta abertura
  if (state.notifs.unread) {
    api('/api/notifications/read', { method: 'POST' }).catch(() => {});
    state.notifs.unread = 0;
    renderBell();
  }
}
function closeNotifs() {
  if ($('#notifPanel').hidden) return;
  $('#notifPanel').hidden = true;
  $('#bellBtn').setAttribute('aria-expanded', 'false');
  state.notifs.items = state.notifs.items.map((n) => ({ ...n, read: true }));
}

// Leva para onde o alerta fala
function goToNotif(n) {
  const t = n.target || '';
  closeNotifs();
  if (t === 'docker' || t === 'docs') return setFilter(t);
  if (t.startsWith('link:')) {
    const l = state.links.find((x) => x.id === Number(t.slice(5)));
    return l ? setFilter(`cat:${l.category_id}`) : setFilter('all');
  }
  if (t.startsWith('plugin:')) {
    const p = state.plugins.find((x) => x.id === t.slice(7));
    if (!p) return;
    return p.page && p.enabled ? setFilter(`plugin:${p.id}`) : openPluginModal(p.id);
  }
}

$('#bellBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  if ($('#notifPanel').hidden) openNotifs(); else closeNotifs();
});
$('#notifClose').addEventListener('click', closeNotifs);
$('#notifClear').addEventListener('click', async () => {
  try { await api('/api/notifications', { method: 'DELETE' }); state.notifs = { items: [], unread: 0 }; renderBell(); renderNotifList(); }
  catch (e) { toast(e.message, 'err'); }
});
$('#notifPanel').addEventListener('click', async (e) => {
  e.stopPropagation();
  const del = e.target.closest('[data-notif-del]');
  if (del) {
    const id = Number(del.dataset.notifDel);
    try { await api(`/api/notifications/${id}`, { method: 'DELETE' }); } catch (err) { return toast(err.message, 'err'); }
    state.notifs.items = state.notifs.items.filter((x) => x.id !== id);
    return renderNotifList();
  }
  const go = e.target.closest('[data-notif-go]');
  if (go) { const n = state.notifs.items.find((x) => x.id === Number(go.dataset.notifGo)); if (n) goToNotif(n); }
});
document.addEventListener('click', (e) => { if (!e.target.closest('#notifPanel, #bellBtn')) closeNotifs(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNotifs(); });
setInterval(() => { if (!document.hidden) loadNotifications(); }, 15_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) loadNotifications(); });

/* ------------------------------------------------------------------ */
/* Plugins                                                             */
/* ------------------------------------------------------------------ */
// O que o Vinco oferece aos plugins (window.Vinco). Um plugin chama Vinco.define(id, { render, bind, changed })
// no plugin.js dele. Com todos os plugins desligados, o painel funciona exatamente como sem eles.
state.plugins = [];
const pluginDefs = new Map();
const pluginScripts = new Map(); // id -> Promise do <script> carregado

window.Vinco = Object.freeze({
  version: 1,
  define(id, def) { pluginDefs.set(id, def || {}); },
  icon: (name, cls) => icon(name, cls),
  esc: (v) => esc(v),
});

async function loadPlugins() {
  try { state.plugins = (await api('/api/plugins')).plugins; } catch { state.plugins = []; }
}

function loadPluginScript(p) {
  if (!p.main) return Promise.resolve();
  if (!pluginScripts.has(p.id)) {
    pluginScripts.set(p.id, new Promise((resolve) => {
      const el = document.createElement('script');
      el.src = `/plugins/${encodeURIComponent(p.id)}/${encodeURIComponent(p.main)}?v=${encodeURIComponent(p.version)}`;
      el.onload = resolve;
      el.onerror = () => { toast(`Plugin "${p.name}": não consegui carregar`, 'err'); resolve(); };
      document.head.appendChild(el);
    }));
  }
  return pluginScripts.get(p.id);
}

// Contexto que o plugin recebe: salvar a própria configuração e pedir para o painel se atualizar
function pluginCtx(p) {
  return {
    toast: (msg, kind) => toast(msg, kind),
    save: async (settings) => {
      const r = await api(`/api/plugins/${p.id}`, { method: 'PUT', body: { settings } });
      Object.assign(p, r);
      state.plugins = state.plugins.map((x) => (x.id === p.id ? r : x));
      await pluginDefs.get(p.id)?.changed?.(r, pluginCtx(r));
      return r;
    },
    refreshDocker: async () => { await loadDocker(); render(false); },
    confirm: (opts) => askConfirm(opts),
    notify: async ({ title, text, level } = {}) => { await api(`/api/notifications/plugin/${encodeURIComponent(p.id)}`, { method: 'POST', body: { title, text, level } }); loadNotifications(); },
    // Só para os plugins que vêm com o Vinco: os de outras pessoas não falam direto com o servidor
    ...(p.builtin ? {
      api: (path, opts) => api(path, opts),
      waitForVinco: (title, text) => waitForVinco(title, text),
      closeModal: () => $('#pluginModal').close(),
    } : {}),
  };
}

// Um erro dentro de um plugin não pode derrubar o painel
async function pluginCall(p, fn, ...args) {
  try { return await fn(...args); } catch (e) {
    console.error(`[plugin ${p.id}]`, e);
    toast(`Plugin "${p.name}" falhou: ${e.message}`, 'err');
    return undefined;
  }
}

function pluginsPanel() {

  return `<div class="set-panel">
    <p class="set-intro">Plugins acrescentam ferramentas ao Vinco. Desligados, não mudam nada no painel. Clique num plugin para configurar.</p>
    <div class="plug-install">
      <label class="btn btn-ghost file-btn">${icon('upload')}Instalar plugin (.zip)…<input type="file" id="pluginZip" accept=".zip,application/zip" hidden></label>
      <span class="v-hint">Plugins de outras pessoas rodam isolados: não enxergam o painel nem o seu computador.</span>
    </div>
    <ul class="plug-list">${state.plugins.map((p) => `<li class="plug-item${p.enabled ? ' on' : ''}">
      <button type="button" class="plug-main" data-plugin-open="${esc(p.id)}">
        <span class="mono-tile" style="${tileStyle(p.enabled ? 'sage' : 'fold')}">${icon(p.icon)}</span>
        <span class="row-text">
          <span class="row-name"><span>${esc(p.name)}</span><span class="tag">${p.builtin ? 'vem com o Vinco' : 'instalado'}</span></span>
          <span class="plug-desc">${esc(p.description)}</span>
        </span>
      </button>
      <label class="switch" title="${p.enabled ? 'Desligar' : 'Ligar'}"><input type="checkbox" data-plugin-toggle="${esc(p.id)}"${p.enabled ? ' checked' : ''}><span class="track"></span></label>
    </li>`).join('')}</ul>
  </div>`;
}

async function setPluginEnabled(id, enabled) {
  const p = state.plugins.find((x) => x.id === id);
  if (!p) return;
  try {
    const r = await api(`/api/plugins/${id}`, { method: 'PUT', body: { enabled } });
    state.plugins = state.plugins.map((x) => (x.id === id ? r : x));
    await loadPluginScript(r);
    const def = pluginDefs.get(id);
    if (def?.changed) await pluginCall(r, () => def.changed(r, pluginCtx(r)));
    if (!enabled && state.filter === `plugin:${id}`) setFilter('all');
    toast(`${r.name}: ${enabled ? 'ligado' : 'desligado'}${enabled && r.page ? ` · "${r.page.title}" está no menu, abaixo de Favoritos` : ''}`);
    if ($('#pluginModal').open && $('#pluginModal').dataset.id === id) openPluginModal(id);
    render(false);
  } catch (e) { toast(e.message, 'err'); }
}

async function openPluginModal(id) {
  const p = state.plugins.find((x) => x.id === id);
  if (!p) return;
  await loadPluginScript(p);
  const def = pluginDefs.get(id);
  const dlg = $('#pluginModal');
  dlg.dataset.id = id;
  $('#pluginTile').style.cssText = tileStyle(p.enabled ? 'sage' : 'fold');
  $('#pluginTile').innerHTML = icon(p.icon);
  $('#pluginTitle').textContent = p.name;
  $('#pluginEnabled').checked = p.enabled;
  $('#pluginEnabledLabel').textContent = p.enabled ? 'Ligado' : 'Desligado';
  // O corpo é trocado a cada abertura: os eventos antigos vão embora junto
  const old = $('#pluginBody');
  const bodyEl = old.cloneNode(false);
  old.replaceWith(bodyEl);
  let html = def?.render ? await pluginCall(p, () => def.render(p)) : '';
  // Plugins com página (e todos os instalados por .zip): descrição, abrir e remover
  if (!def?.render) {
    html = `<p class="plug-text">${esc(p.description || 'Sem descrição.')}</p>
      ${p.page ? (p.enabled
        ? `<button type="button" class="btn btn-primary" data-plugin-go="${esc(p.id)}">${icon(p.page.icon)}Abrir ${esc(p.page.title)}</button>`
        : `<p class="plug-text">Ligue o plugin (botão no rodapé) para ver <strong>${esc(p.page.title)}</strong> no menu, logo abaixo de Favoritos.</p>`) : ''}
      ${p.builtin ? '' : `<div class="plug-warn">${icon('shield')}<div>Plugin instalado por arquivo .zip. Ele roda isolado: só guarda os próprios dados no Vinco.</div></div>
        <button type="button" class="btn btn-danger-ghost plug-remove" data-plugin-remove="${esc(p.id)}">${icon('trash')}Remover plugin</button>`}`;
  }
  bodyEl.innerHTML = `${html ?? ''}<p class="plug-meta">Versão ${esc(p.version)}${p.author ? ` · ${esc(p.author)}` : ''}${p.builtin ? ' · vem com o Vinco' : ''}</p>`;
  if (def?.bind) await pluginCall(p, () => def.bind(bodyEl, p, pluginCtx(p)));
  if (!dlg.open) dlg.showModal();
}

$('#pluginModal').addEventListener('click', (e) => {
  const go = e.target.closest('[data-plugin-go]');
  if (go) { $('#pluginModal').close(); return setFilter(`plugin:${go.dataset.pluginGo}`); }
  const rm = e.target.closest('[data-plugin-remove]');
  if (rm) return uninstallPlugin(rm.dataset.pluginRemove);
});

$('#pluginEnabled').addEventListener('change', (e) => setPluginEnabled($('#pluginModal').dataset.id, e.target.checked));

document.addEventListener('change', (e) => {
  const t = e.target.closest?.('[data-plugin-toggle]');
  if (t) setPluginEnabled(t.dataset.pluginToggle, t.checked);
});

/* ---------- Páginas de plugin (isoladas) e a ponte de mensagens ---------- */
// A página do plugin roda num iframe com sandbox: origem própria, sem acesso ao painel, aos cookies ou à API.
// Ela pede as coisas por mensagem (plugin-sdk.js) e o painel decide: cada plugin só mexe nos próprios dados.
function showPluginPage(p) {
  const frame = $('#pluginFrame');
  const src = `/plugins/${encodeURIComponent(p.id)}/${encodeURIComponent(p.page.file)}?v=${encodeURIComponent(p.version)}`;
  if (frame.dataset.plugin !== p.id) {
    frame.dataset.plugin = p.id;
    frame.title = p.page.title;
    frame.src = src;
  }
}

let badgeTimer = null;
function refreshBadges() {
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(async () => { await loadPlugins(); renderNav(); }, 400);
}

window.addEventListener('message', async (e) => {
  const frame = $('#pluginFrame');
  if (!frame || e.source !== frame.contentWindow || e.data?.vinco !== 1) return;
  // Quem fala é sempre o plugin que está carregado no iframe (nunca o que a mensagem diz)
  const p = state.plugins.find((x) => x.id === frame.dataset.plugin && x.enabled && x.page);
  if (!p) return;
  const { id, type, payload = {} } = e.data;
  const reply = (ok, result, error) => e.source.postMessage({ vinco: 1, re: id, ok, result, error }, '*');
  if (type === 'hello') {
    return e.source.postMessage({ vinco: 1, type: 'init', payload: { theme: isDark() ? 'dark' : 'light', plugin: { id: p.id, name: p.name, version: p.version, settings: p.settings } } }, '*');
  }
  const col = String(payload.collection || '');
  const base = `/api/plugin-data/${encodeURIComponent(p.id)}/${encodeURIComponent(col)}`;
  try {
    if (type === 'list') return reply(true, (await api(base)).items);
    if (type === 'put') { const r = await api(`${base}/${encodeURIComponent(String(payload.id))}`, { method: 'PUT', body: { data: payload.data } }); refreshBadges(); return reply(true, r); }
    if (type === 'remove') { await api(`${base}/${encodeURIComponent(String(payload.id))}`, { method: 'DELETE' }); refreshBadges(); return reply(true, true); }
    if (type === 'order') { await api(base, { method: 'PUT', body: { order: Array.isArray(payload.ids) ? payload.ids.map(String) : [] } }); return reply(true, true); }
    if (type === 'notify') {
      await api(`/api/notifications/plugin/${encodeURIComponent(p.id)}`, { method: 'POST', body: { title: payload.title, text: payload.text, level: payload.level } });
      loadNotifications();
      return reply(true, true);
    }
    if (type === 'open') {
      let u;
      try { u = new URL(String(payload.url || '')); } catch { return reply(false, null, 'Endereço inválido'); }
      if (!/^https?:$/.test(u.protocol)) return reply(false, null, 'Só endereços http e https');
      window.open(u.href, '_blank', 'noopener');
      return reply(true, true);
    }
    if (type === 'toast') { toast(`${String(payload.msg || '').slice(0, 200)}`, payload.kind === 'err' ? 'err' : 'ok'); return reply(true, true); }
    if (type === 'confirm') {
      const ok = await askConfirm({ title: String(payload.title || 'Confirmar?').slice(0, 120), text: String(payload.text || '').slice(0, 400), ok: String(payload.ok || 'Confirmar').slice(0, 30), danger: payload.danger !== false });
      return reply(true, ok);
    }
    return reply(false, null, `Pedido desconhecido: ${type}`);
  } catch (err) { return reply(false, null, err.message); }
});

/* ---------- Instalar e remover plugins (.zip) ---------- */
async function installPluginFile(file) {
  if (!/\.zip$/i.test(file.name)) return toast('Escolha um arquivo .zip', 'err');
  if (file.size > 6 * 1024 * 1024) return toast('O .zip passa de 6 MB', 'err');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  try {
    const r = await api('/api/plugins/install', { method: 'POST', body: { zip: btoa(bin) } });
    await loadPlugins();
    settings.sig = '';
    render(false);
    toast(`Plugin "${r.name}" ${r.version ? `${r.version} ` : ''}instalado. Ligue-o para usar.`);
  } catch (e) { toast(e.message, 'err'); }
}

async function uninstallPlugin(id) {
  const p = state.plugins.find((x) => x.id === id);
  if (!p || p.builtin) return;
  if (!(await askConfirm({ title: `Remover o plugin "${p.name}"?`, text: 'Os arquivos do plugin e os dados que ele guardou no Vinco serão apagados.', ok: 'Remover' }))) return;
  try {
    await api(`/api/plugins/${encodeURIComponent(id)}`, { method: 'DELETE' });
    $('#pluginModal').close();
    if (state.filter === `plugin:${id}`) setFilter('all');
    await loadPlugins();
    settings.sig = '';
    render(false);
    toast('Plugin removido');
  } catch (e) { toast(e.message, 'err'); }
}

document.addEventListener('change', (e) => {
  if (e.target.id !== 'pluginZip') return;
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) installPluginFile(file);
});

/* O Vinco reiniciando a si mesmo: espera ele voltar e recarrega a página */
async function waitForVinco(title, text) {
  $('#reconnectTitle').textContent = title;
  $('#reconnectText').textContent = text;
  $('#reconnect').hidden = false;
  await new Promise((r) => setTimeout(r, 4000)); // dá tempo de o container antigo sair
  const t0 = Date.now();
  while (Date.now() - t0 < 5 * 60_000) {
    try {
      const r = await fetch('/api/state', { cache: 'no-store' });
      if (r.ok) { location.reload(); return; }
    } catch { /* ainda fora do ar */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  $('#reconnectTitle').textContent = 'O Vinco não voltou';
  $('#reconnectText').textContent = 'Rode "docker compose up -d" na pasta do Vinco e recarregue esta página.';
}

/* ------------------------------------------------------------------ */
/* Leitor de documentos                                                */
/* ------------------------------------------------------------------ */
// Resolve [[wikilinks]] procurando primeiro na mesma fonte do documento aberto
function findDoc(target, fromPath) {
  const t = target.toLowerCase().replace(/#.*$/, '').replace(/\.(md|markdown)$/, '');
  const base = t.split('/').pop();
  const from = state.docs.find((f) => f.path === fromPath);
  const pool = from ? [...state.docs.filter((f) => f.src.id === from.src.id), ...state.docs.filter((f) => f.src.id !== from.src.id)] : state.docs;
  const noExt = (f) => f.rel.toLowerCase().replace(/\.(md|markdown)$/, '');
  const hit = pool.find((f) => noExt(f) === t) || pool.find((f) => noExt(f).endsWith('/' + t))
    || pool.find((f) => f.name.toLowerCase().replace(/\.(md|markdown)$/, '') === base);
  return hit ? hit.path : null;
}

async function openDoc(abs) {
  const meta = state.docs.find((f) => f.path === abs);
  if (meta) {
    // .md abre direto; os demais formatos abrem na página de visualização da wiki
    wikiSelect(meta.src.id, '/' + (/\.md$/i.test(abs) ? meta.rel.replace(/\.md$/i, '') : `${meta.rel}.view`));
    setFilter('docs');
    return;
  }
  const href = fileHref(abs);
  if (!TEXT_EXT.test(abs)) { window.open(href, '_blank', 'noopener'); return; }
  $('#docTitle').textContent = meta ? `${meta.src.name} / ${meta.rel}` : abs;
  $('#docTitle').title = abs;
  $('#docRaw').href = href;
  $('#docBody').innerHTML = '<div class="card skeleton" style="height:160px"></div>';
  if (!$('#docModal').open) $('#docModal').showModal();
  try {
    const res = await fetch(href);
    if (!res.ok) throw new Error(res.status === 403 ? 'Esse arquivo não está em nenhuma fonte cadastrada' : `Arquivo não encontrado (${res.status})`);
    const text = await res.text();
    const dir = abs.slice(0, abs.lastIndexOf('/'));
    $('#docBody').innerHTML = MD_EXT.test(abs) ? renderMarkdown(text, { dir, findDoc: (t) => findDoc(t, abs) }) : `<div class="raw">${esc(text)}</div>`;
    $('#docBody').scrollTop = 0;
  } catch (e) {
    $('#docBody').innerHTML = `<div class="banner err">${icon('alert')}${esc(e.message)}</div>`;
  }
}

$('#docBody').addEventListener('click', (e) => {
  const a = e.target.closest('[data-doc]');
  if (!a) return;
  e.preventDefault();
  openDoc(a.dataset.doc);
});

/* ------------------------------------------------------------------ */
/* Arrastar e soltar (links da categoria e favoritos)                  */
/* ------------------------------------------------------------------ */
// Itens com [data-sort="ids"] dentro de uma lista [data-sort-list]. Mouse: arrasta ao mover 6px.
// Toque: segura 350 ms e arrasta (sem segurar, a página rola normalmente).
const sortKeys = (list) => [...list.children].filter((el) => el.dataset.sort).map((el) => el.dataset.sort);

document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !e.isPrimary || drag.active) return;
  const item = e.target.closest('[data-sort]');
  const list = item?.parentElement;
  if (!item || !list?.dataset.sortList || e.target.closest('button, input, select, textarea')) return;
  const st = { item, list, x: e.clientX, y: e.clientY, pid: e.pointerId, touch: e.pointerType !== 'mouse', timer: 0 };
  drag.pending = st;
  if (st.touch) st.timer = setTimeout(() => { if (drag.pending === st) startDrag(st); }, 350);
});

document.addEventListener('pointermove', (e) => {
  const st = drag.pending;
  if (!st || e.pointerId !== st.pid) return;
  if (!drag.active) {
    const dist = Math.hypot(e.clientX - st.x, e.clientY - st.y);
    if (st.touch) { if (dist > 10) cancelDrag(); return; } // mexeu antes de segurar: é rolagem
    if (dist < 6) return;
    startDrag(st);
  }
  moveDrag(st, e.clientX, e.clientY);
});
document.addEventListener('pointerup', () => endDrag());
document.addEventListener('pointercancel', () => endDrag());
// Durante o arrasto no celular, a página não rola
document.addEventListener('touchmove', (e) => { if (drag.active) e.preventDefault(); }, { passive: false });
document.addEventListener('contextmenu', (e) => { if (drag.active || drag.pending?.touch) e.preventDefault(); });
// O navegador não arrasta o link como texto/URL
document.addEventListener('dragstart', (e) => { if (e.target.closest?.('[data-sort]')) e.preventDefault(); });
// O clique que acontece ao soltar não abre o link
document.addEventListener('click', (e) => {
  if (Date.now() < drag.suppressUntil) { e.preventDefault(); e.stopPropagation(); }
}, true);

function startDrag(st) {
  clearTimeout(st.timer);
  drag.active = true;
  closeMenu();
  const r = st.item.getBoundingClientRect();
  st.dx = st.x - r.left;
  st.dy = st.y - r.top;
  st.family = st.list.dataset.sortFamily || '';
  st.before = snapshot(st);
  const ghost = st.item.cloneNode(true);
  ghost.classList.add('drag-ghost');
  ghost.style.width = `${r.width}px`;
  ghost.style.height = `${r.height}px`;
  document.body.appendChild(ghost);
  st.ghost = ghost;
  st.item.classList.add('drag-src');
  document.body.classList.add('is-dragging');
  window.getSelection()?.removeAllRanges();
  if (st.touch) navigator.vibrate?.(10);
  moveDrag(st, st.x, st.y);
}

// Estado da lista (ou da árvore inteira) para saber, ao soltar, se algo mudou
function snapshot(st) {
  if (!st.family) return sortKeys(st.list).join('|');
  const root = st.list.closest('.tree') || st.list;
  return [...root.querySelectorAll('[data-sort]')].map((el) => `${el.dataset.sort}@${el.parentElement.dataset.sortList}`).join('|');
}

// Na árvore, um item pode ir para outra lista da mesma "família" (outra categoria, para dentro de um grupo…)
function canDropIn(st, list) {
  if (!list || list.dataset.sortFamily !== st.family || st.item.contains(list)) return false;
  return !(st.item.dataset.kind === 'group' && list.dataset.sortList.startsWith('tgrp')); // grupo não entra em grupo
}

function moveDrag(st, x, y) {
  st.ghost.style.transform = `translate(${x - st.dx}px, ${y - st.dy}px)`;
  const el = document.elementFromPoint(x, y);
  if (!st.family) {
    const over = el?.closest('[data-sort]');
    if (over && over !== st.item && over.parentElement === st.list) {
      const items = [...st.list.children];
      if (items.indexOf(st.item) < items.indexOf(over)) over.after(st.item); else over.before(st.item);
    }
  } else {
    // Sobre a linha de uma pasta (categoria) ou de um grupo: entra nela, no fim
    const into = el?.closest('[data-drop-into]');
    const intoList = into?.parentElement.querySelector(':scope > .tree-children');
    if (into && st.item.dataset.kind !== 'cat' && into.parentElement !== st.item && canDropIn(st, intoList)) {
      if (st.item.parentElement !== intoList) {
        intoList.append(st.item);
        if (intoList.hidden) { intoList.hidden = false; into.parentElement.classList.remove('closed'); }
      }
    } else {
      // Sobre outro item: antes ou depois dele (sobe até achar um item de uma lista compatível)
      let over = el?.closest('[data-sort]');
      while (over && (over === st.item || !canDropIn(st, over.parentElement))) {
        if (st.item.contains(over)) { over = null; break; }
        over = over.parentElement?.closest('[data-sort]');
      }
      if (over) {
        const list = over.parentElement;
        if (list === st.item.parentElement) {
          const items = [...list.children];
          if (items.indexOf(st.item) < items.indexOf(over)) over.after(st.item); else over.before(st.item);
        } else {
          const r = over.getBoundingClientRect();
          if (y < r.top + r.height / 2) over.before(st.item); else over.after(st.item);
        }
      }
    }
  }
  // Rola perto das bordas: o painel que rola por conta própria (ex: Configurações) ou a página
  const box = st.list.closest('.set-body');
  const r = box ? box.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const step = y < r.top + 60 ? -14 : y > r.bottom - 60 ? 14 : 0;
  if (step) { if (box) box.scrollBy(0, step); else window.scrollBy(0, step); }
}

function cancelDrag() {
  clearTimeout(drag.pending?.timer);
  drag.pending = null;
}

function endDrag() {
  const st = drag.pending;
  cancelDrag();
  if (!st || !drag.active) return;
  drag.active = false;
  st.ghost.remove();
  st.item.classList.remove('drag-src');
  document.body.classList.remove('is-dragging');
  drag.suppressUntil = Date.now() + 400;
  if (snapshot(st) === st.before) return;
  if (st.family === 'tree') saveTree();
  else if (st.family === 'root' || st.list.dataset.sortList === 'cats') saveCatOrder(st.list);
  else saveOrder(st.list);
}

async function saveOrder(list) {
  const groups = sortKeys(list).map((k) => k.split(',').map(Number));
  const kind = list.dataset.sortList;
  try {
    if (kind === 'group') {
      // Nova ordem dos botões do grupo: os links do grupo trocam de lugar entre si, o resto da categoria fica igual
      const ids = groups.flat();
      const first = state.links.find((x) => x.id === ids[0]);
      const cat = state.links.filter((x) => x.category_id === first.category_id);
      const slots = new Set(ids);
      let k = 0;
      const order = cat.map((x) => (slots.has(x.id) ? ids[k++] : x.id));
      await api('/api/links/order', { method: 'PUT', body: { ids: order } });
    } else if (kind === 'fav') {
      groups.forEach((ids, i) => ids.forEach((id) => { const l = state.links.find((x) => x.id === id); if (l) l.fav_position = i; }));
      await api('/api/links/fav-order', { method: 'PUT', body: { order: groups } });
    } else {
      const ids = groups.flat();
      await api('/api/links/order', { method: 'PUT', body: { ids } });
    }
    await loadState();
  } catch (e) { toast(e.message, 'err'); }
  render(false);
}

/* ------------------------------------------------------------------ */
/* Busca (paleta de comandos)                                          */
/* ------------------------------------------------------------------ */
let paletteItems = [];
let paletteIndex = 0;

function normalize(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

function searchIndex() {
  const items = [];
  state.links.forEach((l) => {
    const c = catOf(l.category_id);
    items.push({ kind: c?.name || 'link', title: l.name, sub: l.description || hostOf(l.url), color: c?.color, mono: initials(l.name),
      hay: normalize(`${l.name} ${l.url} ${l.description} ${c?.name}`), run: () => openLink(l) });
  });
  (state.docker?.containers || []).forEach((c) => {
    const url = c.state === 'running' ? containerUrl(c) : '';
    const reg = state.projects.find((p) => p.path === c.workdir);
    items.push({ kind: 'docker', title: c.project ? `${reg?.name || projectTitle(c.project, c.workdir)} · ${containerLabel(c)}` : containerLabel(c),
      sub: `${c.state}${c.ports.length ? ' · ' + c.ports.map((p) => ':' + p.public).join(' ') : ''}`, color: 'sky', ico: 'box',
      hay: normalize(`${c.name} ${c.alias} ${reg?.name} ${c.project} ${c.service} ${c.image} ${c.ports.map((p) => p.public).join(' ')} docker`),
      run: () => (url ? window.open(url, '_blank', 'noopener') : toast('Container sem porta aberta', 'err')) });
  });
  state.projects.forEach((p) => {
    const running = (state.docker?.containers || []).some((c) => c.workdir === p.path && c.state === 'running');
    items.push({ kind: 'projeto', title: p.name, sub: `${running ? 'rodando' : 'desligado'} · ${p.path}`, color: running ? 'sky' : 'fold', ico: 'layers',
      hay: normalize(`${p.name} ${p.path} projeto compose docker`),
      run: () => { setFilter('docker'); } });
  });
  state.docs.forEach((f) => items.push({ kind: f.src.name, title: f.name.replace(/\.(md|markdown)$/i, ''), sub: f.dir || '/', color: 'crease', ico: 'filetext',
    doc: true, hay: normalize(`${f.rel} ${f.src.name} docs`), run: () => openDoc(f.path) }));
  return items;
}

function renderPalette() {
  const qv = normalize($('#paletteInput').value.trim());
  const all = searchIndex();
  if (!qv) paletteItems = all.filter((it) => !it.doc).slice(0, 30);
  else {
    const terms = qv.split(/\s+/);
    paletteItems = all
      .filter((it) => terms.every((t) => it.hay.includes(t)))
      .map((it) => ({ it, score: normalize(it.title).startsWith(terms[0]) ? 0 : normalize(it.title).includes(terms[0]) ? 1 : 2 }))
      .sort((a, b) => a.score - b.score)
      .map((x) => x.it)
      .slice(0, 50);
  }
  paletteIndex = 0;
  $('#paletteList').innerHTML = paletteItems.length
    ? paletteItems.map((it, i) => `<li role="option" data-pi="${i}" aria-selected="${i === 0}">
        <span class="mono-tile" style="${tileStyle(it.color)}">${it.ico ? icon(it.ico) : esc(it.mono)}</span>
        <span class="row-text"><span class="row-name"><span>${esc(it.title)}</span></span><span class="row-sub">${esc(it.sub)}</span></span>
        <span class="tag p-kind">${esc(it.kind)}</span></li>`).join('')
    : '<li class="p-empty">Nada encontrado.</li>';
}

function movePalette(delta) {
  if (!paletteItems.length) return;
  paletteIndex = (paletteIndex + delta + paletteItems.length) % paletteItems.length;
  $$('#paletteList [data-pi]').forEach((li, i) => li.setAttribute('aria-selected', i === paletteIndex));
  $(`#paletteList [data-pi="${paletteIndex}"]`)?.scrollIntoView({ block: 'nearest' });
}

function runPalette(i) {
  const it = paletteItems[i];
  if (!it) return;
  $('#palette').close();
  it.run();
}

function openPalette() {
  closeMenu();
  $('#paletteInput').value = '';
  renderPalette();
  $('#palette').showModal();
  $('#paletteInput').focus();
}

$('#paletteInput').addEventListener('input', renderPalette);
$('#paletteInput').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); movePalette(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); movePalette(-1); }
  else if (e.key === 'Enter') { e.preventDefault(); runPalette(paletteIndex); }
});
$('#paletteList').addEventListener('click', (e) => {
  const li = e.target.closest('[data-pi]');
  if (li) runPalette(Number(li.dataset.pi));
});

/* ------------------------------------------------------------------ */
/* Tema, relógio e eventos globais                                     */
/* ------------------------------------------------------------------ */
function isDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
}
function syncThemeIcon() {
  $$('[data-action="theme"]').forEach((b) => { b.innerHTML = icon(isDark() ? 'sun' : 'moon'); });
  $('#pluginFrame')?.contentWindow?.postMessage({ vinco: 1, type: 'theme', payload: isDark() ? 'dark' : 'light' }, '*');
  $$('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', isDark() ? '#1A1A1A' : '#FAFAFA'));
}
function toggleTheme() {
  const next = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('painel.theme', next); } catch { /* sem storage */ }
  syncThemeIcon();
}

function tickClock() {
  $('#statClock').textContent = new Date().toLocaleTimeString('pt-BR');
}

function setFilter(f) {
  if (state.filter === f) return;
  state.filter = f;
  if (f !== 'settings') state.homeFilter = f;
  try { localStorage.setItem('painel.filter', f); } catch { /* sem storage */ }
  render(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function refreshAll(btn) {
  btn?.classList.remove('spin');
  void btn?.offsetWidth;
  btn?.classList.add('spin');
  await Promise.all([loadState(), loadDocker(), loadDocs(true), loadProjects()]);
  if (state.filter === 'docs') wikiForceReload();
  render(false);
  loadHealth();
}

document.addEventListener('click', (e) => {
  // Losango de status: verifica o link de novo (sem abrir o link)
  const rc = e.target.closest('[data-recheck]');
  if (rc) {
    e.preventDefault();
    const l = state.links.find((x) => x.id === Number(rc.dataset.recheck));
    return l && recheck(l);
  }
  // Arquivos de texto abrem no leitor interno
  const docLink = e.target.closest('a[data-doc]');
  if (docLink && !e.ctrlKey && !e.metaKey && !e.shiftKey && TEXT_EXT.test(docLink.dataset.doc) && !docLink.closest('#docBody')) {
    e.preventDefault();
    return openDoc(docLink.dataset.doc);
  }
  const fileLink = e.target.closest('a[data-link]');
  if (fileLink && !e.ctrlKey && !e.metaKey) {
    const l = state.links.find((x) => x.id === Number(fileLink.dataset.link));
    if (l?.type === 'file' && TEXT_EXT.test(l.url)) { e.preventDefault(); return openLink(l); }
  }

  const f = e.target.closest('[data-filter]');
  if (f) { e.preventDefault(); closeMenu(); return setFilter(f.dataset.filter); }

  const cmp = e.target.closest('[data-compose]');
  if (cmp) { e.preventDefault(); return runCompose(cmp.dataset.dir, cmp.dataset.compose); }
  const jb = e.target.closest('[data-job-dir]');
  if (jb) {
    const dir = jb.dataset.jobDir;
    const name = state.projects.find((p) => p.path === dir)?.name || dir.split('/').pop();
    return showJob(runningJobs.get(dir), `${name} · em execução`, dir);
  }

  const uh = e.target.closest('[data-unhide]');
  if (uh) { e.preventDefault(); return unhide(uh.dataset.unhide); }

  const m = e.target.closest('[data-menu]');
  if (m) {
    e.preventDefault();
    if (menuAnchor === m) return closeMenu();
    const id = m.dataset.id;
    if (m.dataset.menu === 'link') return linkMenu(m, Number(id));
    if (m.dataset.menu === 'group') return groupMenu(m, id);
    if (m.dataset.menu === 'container') return containerMenu(m, id);
    if (m.dataset.menu === 'project') return projectMenu(m, id);
    if (m.dataset.menu === 'doc') return docMenu(m, id);
    if (m.dataset.menu === 'cat') return catMenu(m, Number(id));
    if (m.dataset.menu === 'compose') return composeMenu(m, id);
    if (m.dataset.menu === 'source') return sourceMenu(m, Number(id));
  }

  const a = e.target.closest('[data-action]');
  if (a) {
    const act = a.dataset.action;
    if (act === 'search') return openPalette();
    if (act === 'theme') return toggleTheme();
    if (act === 'new-link') return openLinkModal(null, a.dataset.cat ? { category_id: Number(a.dataset.cat) } : {});
    if (act === 'refresh') return refreshAll(a);
    if (act === 'add-project') return openProjectModal();
    if (act === 'add-source') return openSourceModal();
  }

  if (!e.target.closest('#menu')) closeMenu();

  // Fecha diálogos pelo botão [data-close] ou clique no fundo
  if (e.target.closest('[data-close]')) e.target.closest('dialog')?.close();
  else if (e.target instanceof HTMLDialogElement) e.target.close();
});

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); return openPalette(); }
  if (e.key === 'Escape') closeMenu();
  if (typing || document.querySelector('dialog[open]')) return;
  if (e.key === '/') { e.preventDefault(); openPalette(); }
  if (e.key === 'n') { e.preventDefault(); openLinkModal(); }
});

window.addEventListener('resize', closeMenu);
window.addEventListener('scroll', closeMenu, { passive: true });
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeIcon);

/* ------------------------------------------------------------------ */
/* Inicialização                                                       */
/* ------------------------------------------------------------------ */
// Links diretos usados pela extensão do GNOME: #doc=/caminho/arquivo.md e #filter=docs
function handleHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('doc') && !h.has('filter')) return;
  if (h.get('filter')) setFilter(h.get('filter'));
  if (h.get('doc')) openDoc(h.get('doc'));
  history.replaceState(null, '', location.pathname);
}

(async function init() {
  hydrateIcons();
  syncThemeIcon();
  tickClock();
  setInterval(tickClock, 1000);
  try { state.filter = localStorage.getItem('painel.filter') || 'all'; } catch { /* sem storage */ }
  state.homeFilter = state.filter === 'settings' ? 'all' : state.filter;
  try {
    await Promise.all([loadState(), loadDocker(), loadDocs(), loadProjects(), loadPlugins()]);
    loadNotifications();
  } catch (e) {
    $('#board').innerHTML = `<div class="card-wrap" style="opacity:1;animation:none"><div class="card"><div class="banner err">${icon('alert')}Servidor indisponível: ${esc(e.message)}</div></div></div>`;
    return;
  }
  render(true);
  loadHealth();
  handleHash();
  window.addEventListener('hashchange', handleHash);

  // Docker a cada 10s (só com a aba visível), saúde dos links a cada 3 min, arquivos a cada 1 min
  setInterval(async () => {
    if (document.hidden) return;
    await loadDocker();
    render(false);
  }, 10_000);
  setInterval(() => { if (!document.hidden) loadHealth(); }, 180_000);
  setInterval(async () => { if (!document.hidden) { await loadDocs(); render(false); } }, 60_000);
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    await loadDocker();
    render(false);
  });
})();
