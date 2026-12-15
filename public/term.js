'use strict';
/* ==========================================================================
   Terminal do Vinco — emulador pequeno, escrito à mão (sem bibliotecas).

   O servidor abre um "docker exec" com TTY dentro do container (ver /api/term
   no server.js). A saída desce por SSE e o que você digita sobe por POST.
   Esta página roda dentro do diálogo do painel (?embed=1) ou numa janela só dela.
   ========================================================================== */

const params = new URLSearchParams(location.search);
const cid = params.get('c') || '';
const embed = params.get('embed') === '1';
try {
  const t = localStorage.getItem('painel.theme');
  if (t) document.documentElement.dataset.theme = t;
} catch { /* sem storage */ }

const screenEl = document.getElementById('screen');
const gridEl = document.getElementById('grid');
const sbEl = document.getElementById('sb');
const noteEl = document.getElementById('termNote');
const barEl = document.getElementById('termBar');
const dotEl = document.getElementById('termDot');
const nameEl = document.getElementById('termName');
const sizeEl = document.getElementById('termSize');
barEl.hidden = embed;

/* ---------- Cores (paleta xterm de 256) ---------- */
const BASE16 = ['#1A1A1A', '#C93C3C', '#2F8A55', '#A87414', '#4A7FB5', '#9A5FB0', '#2E8B8B', '#D6D3CC',
  '#7C7A76', '#FF6B6B', '#A8D5BA', '#F0C987', '#87CEEB', '#D39BE8', '#7FD6D6', '#FAFAFA'];
const LEVELS = [0, 95, 135, 175, 215, 255];
function color256(n) {
  if (n < 16) return BASE16[n] || null;
  if (n < 232) {
    const i = n - 16;
    return `rgb(${LEVELS[Math.floor(i / 36) % 6]},${LEVELS[Math.floor(i / 6) % 6]},${LEVELS[i % 6]})`;
  }
  const g = 8 + (n - 232) * 10;
  return `rgb(${g},${g},${g})`;
}

/* ---------- A tela ---------- */
const SCROLLBACK = 2000;
const S = {
  cols: 80, rows: 24, x: 0, y: 0, top: 0, bottom: 23,
  fg: null, bg: null, o: 0,           // o: 1 negrito, 2 sublinhado, 4 invertido
  grid: [], alt: false, altGrid: null, altCur: null, saved: null,
  appCursor: false, bracketed: false, cursorOn: true,
};
const blank = () => ({ c: ' ', f: null, b: S.bg, o: 0 });
const emptyCell = () => ({ c: ' ', f: null, b: null, o: 0 });
const makeRow = (cols = S.cols) => Array.from({ length: cols }, emptyCell);
const makeGrid = (rows = S.rows, cols = S.cols) => Array.from({ length: rows }, () => makeRow(cols));
S.grid = makeGrid();

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function styleOf(cell) {
  let fg = cell.f;
  let bg = cell.b;
  if (cell.o & 4) { const t = fg || 'var(--term-bg)'; fg = bg || 'var(--term-fg)'; bg = t; }
  let css = '';
  if (fg) css += `color:${fg};`;
  if (bg) css += `background:${bg};`;
  if (cell.o & 1) css += 'font-weight:700;';
  if (cell.o & 2) css += 'text-decoration:underline;';
  return css;
}

function rowHtml(row, cursorX = -1) {
  let end = row.length;
  while (end > 0 && end - 1 !== cursorX && row[end - 1].c === ' ' && !row[end - 1].b) end--;
  let html = '';
  let run = '';
  let css = null;
  const flush = () => {
    if (!run) return;
    html += css ? `<span style="${css}">${esc(run)}</span>` : esc(run);
    run = '';
  };
  for (let i = 0; i < end; i++) {
    if (i === cursorX) {
      flush();
      const c = styleOf(row[i]);
      html += `<span class="term-cur"${c ? ` style="${c}"` : ''}>${esc(row[i].c)}</span>`;
      css = null;
      continue;
    }
    const s = styleOf(row[i]);
    if (s !== css) { flush(); css = s; }
    run += row[i].c;
  }
  flush();
  return `<div class="term-row">${html || '&nbsp;'}</div>`;
}

let frame = null;
function paint() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = null;
    const cur = S.cursorOn && document.activeElement === kb ? S.x : -1;
    gridEl.innerHTML = S.grid.map((row, i) => rowHtml(row, i === S.y ? Math.min(cur, S.cols - 1) : -1)).join('');
    if (stick) screenEl.scrollTop = screenEl.scrollHeight;
  });
}

// Fica colado embaixo, a não ser que o usuário tenha subido para reler alguma coisa
let stick = true;
screenEl.addEventListener('scroll', () => {
  stick = screenEl.scrollHeight - screenEl.scrollTop - screenEl.clientHeight < 24;
});

function pushScrollback(row) {
  sbEl.insertAdjacentHTML('beforeend', rowHtml(row));
  while (sbEl.childElementCount > SCROLLBACK) sbEl.firstElementChild.remove();
}

function scrollUp(n = 1) {
  for (let i = 0; i < n; i++) {
    const row = S.grid.splice(S.top, 1)[0];
    if (S.top === 0 && !S.alt) pushScrollback(row);
    S.grid.splice(S.bottom, 0, makeRow());
  }
}
function scrollDown(n = 1) {
  for (let i = 0; i < n; i++) {
    S.grid.splice(S.bottom, 1);
    S.grid.splice(S.top, 0, makeRow());
  }
}
function lineFeed() {
  if (S.y >= S.bottom) scrollUp(1);
  else S.y = Math.min(S.rows - 1, S.y + 1);
}

function resizeGrid(cols, rows) {
  if (cols === S.cols && rows === S.rows) return;
  for (const row of S.grid) {
    while (row.length < cols) row.push(emptyCell());
    row.length = cols;
  }
  while (S.grid.length > rows) {
    if (S.y >= rows && !S.alt) { pushScrollback(S.grid.shift()); S.y--; } else S.grid.pop();
  }
  while (S.grid.length < rows) S.grid.push(makeRow(cols));
  S.cols = cols;
  S.rows = rows;
  S.top = 0;
  S.bottom = rows - 1;
  S.x = Math.min(S.x, cols - 1);
  S.y = Math.max(0, Math.min(S.y, rows - 1));
  paint();
}

/* ---------- Leitor das sequências do terminal ---------- */
let state = 0; // 0 texto, 1 ESC, 2 CSI, 3 OSC, 4 conjunto de caracteres
let csi = '';

function putChar(ch) {
  if (S.x >= S.cols) { S.x = 0; lineFeed(); }
  const cell = S.grid[S.y][S.x];
  cell.c = ch;
  cell.f = S.fg;
  cell.b = S.bg;
  cell.o = S.o;
  S.x++;
}

function eraseLine(mode) {
  const row = S.grid[S.y];
  const from = mode === 1 ? 0 : mode === 2 ? 0 : S.x;
  const to = mode === 1 ? S.x : S.cols - 1;
  for (let i = from; i <= to && i < S.cols; i++) row[i] = blank();
}
function eraseDisplay(mode) {
  if (mode === 2 || mode === 3) {
    for (let y = 0; y < S.rows; y++) S.grid[y] = makeRow();
    return;
  }
  if (mode === 1) {
    for (let y = 0; y < S.y; y++) S.grid[y] = makeRow();
    for (let i = 0; i <= S.x && i < S.cols; i++) S.grid[S.y][i] = blank();
    return;
  }
  for (let i = S.x; i < S.cols; i++) S.grid[S.y][i] = blank();
  for (let y = S.y + 1; y < S.rows; y++) S.grid[y] = makeRow();
}

function sgr(ps) {
  if (!ps.length) ps = [0];
  for (let i = 0; i < ps.length; i++) {
    const n = ps[i];
    if (n === 0) { S.fg = null; S.bg = null; S.o = 0; } else if (n === 1) S.o |= 1;
    else if (n === 4) S.o |= 2;
    else if (n === 7) S.o |= 4;
    else if (n === 22) S.o &= ~1;
    else if (n === 24) S.o &= ~2;
    else if (n === 27) S.o &= ~4;
    else if (n === 39) S.fg = null;
    else if (n === 49) S.bg = null;
    else if (n >= 30 && n <= 37) S.fg = BASE16[n - 30];
    else if (n >= 90 && n <= 97) S.fg = BASE16[n - 82];
    else if (n >= 40 && n <= 47) S.bg = BASE16[n - 40];
    else if (n >= 100 && n <= 107) S.bg = BASE16[n - 92];
    else if (n === 38 || n === 48) {
      let v = null;
      if (ps[i + 1] === 5) { v = color256(ps[i + 2] || 0); i += 2; } else if (ps[i + 1] === 2) { v = `rgb(${ps[i + 2] || 0},${ps[i + 3] || 0},${ps[i + 4] || 0})`; i += 4; }
      if (n === 38) S.fg = v; else S.bg = v;
    }
  }
}

function altScreen(on) {
  if (on === S.alt) return;
  if (on) {
    S.altGrid = S.grid;
    S.altCur = { x: S.x, y: S.y };
    S.grid = makeGrid();
    S.x = 0; S.y = 0; S.alt = true;
  } else {
    S.grid = S.altGrid || makeGrid();
    S.x = S.altCur?.x || 0;
    S.y = Math.min(S.altCur?.y || 0, S.rows - 1);
    S.alt = false;
  }
  S.top = 0;
  S.bottom = S.rows - 1;
}

function runCsi(final, raw) {
  const priv = raw.startsWith('?');
  const body = raw.replace(/^[?>!<]/, '').replace(/[ !"$]$/, '');
  const ps = body === '' ? [] : body.split(';').map((v) => (v === '' ? 0 : parseInt(v, 10) || 0));
  const n = Math.max(1, ps[0] || 1);
  const row = S.grid[S.y];
  switch (final) {
    case 'A': S.y = Math.max(S.top, S.y - n); break;
    case 'B': S.y = Math.min(S.bottom, S.y + n); break;
    case 'C': S.x = Math.min(S.cols - 1, S.x + n); break;
    case 'D': S.x = Math.max(0, S.x - n); break;
    case 'E': S.x = 0; S.y = Math.min(S.bottom, S.y + n); break;
    case 'F': S.x = 0; S.y = Math.max(S.top, S.y - n); break;
    case 'G': case '`': S.x = Math.min(S.cols - 1, n - 1); break;
    case 'd': S.y = Math.max(0, Math.min(S.rows - 1, n - 1)); break;
    case 'H': case 'f':
      S.y = Math.max(0, Math.min(S.rows - 1, (ps[0] || 1) - 1));
      S.x = Math.max(0, Math.min(S.cols - 1, (ps[1] || 1) - 1));
      break;
    case 'J': eraseDisplay(ps[0] || 0); break;
    case 'K': eraseLine(ps[0] || 0); break;
    case 'L': for (let i = 0; i < n && S.y <= S.bottom; i++) { S.grid.splice(S.bottom, 1); S.grid.splice(S.y, 0, makeRow()); } break;
    case 'M': for (let i = 0; i < n && S.y <= S.bottom; i++) { S.grid.splice(S.y, 1); S.grid.splice(S.bottom, 0, makeRow()); } break;
    case 'P': for (let i = 0; i < n; i++) { row.splice(S.x, 1); row.push(emptyCell()); } break;
    case '@': for (let i = 0; i < n; i++) { row.splice(S.x, 0, blank()); row.length = S.cols; } break;
    case 'X': for (let i = S.x; i < Math.min(S.cols, S.x + n); i++) row[i] = blank(); break;
    case 'S': scrollUp(n); break;
    case 'T': scrollDown(n); break;
    case 'r':
      S.top = Math.max(0, (ps[0] || 1) - 1);
      S.bottom = Math.min(S.rows - 1, (ps[1] || S.rows) - 1);
      S.x = 0; S.y = S.top;
      break;
    case 's': S.saved = { x: S.x, y: S.y }; break;
    case 'u': if (S.saved) { S.x = S.saved.x; S.y = S.saved.y; } break;
    case 'm': sgr(ps); break;
    case 'n': if (ps[0] === 6) send(`\x1b[${S.y + 1};${S.x + 1}R`); break; // "onde está o cursor?"
    case 'c': if (!priv) send('\x1b[?1;2c'); break;                       // "que terminal é você?"
    case 'h': case 'l': {
      const on = final === 'h';
      if (!priv) break;
      for (const v of ps) {
        if (v === 1) S.appCursor = on;
        else if (v === 25) S.cursorOn = on;
        else if (v === 2004) S.bracketed = on;
        else if (v === 47 || v === 1047 || v === 1049) altScreen(on);
      }
      break;
    }
    default: break; // o resto (mouse, consultas…) o painel ignora
  }
}

const decoder = new TextDecoder('utf-8');
function write(bytes) {
  const text = decoder.decode(bytes, { stream: true });
  for (const ch of text) {
    if (state === 2) {
      csi += ch;
      const code = ch.codePointAt(0);
      if (code >= 0x40 && code <= 0x7e) { runCsi(ch, csi.slice(0, -1)); state = 0; }
      else if (csi.length > 64) state = 0;
      continue;
    }
    if (state === 3) { // título da janela e afins: joga fora até o fim da sequência
      if (ch === '\x07' || ch === '\x1b' || ch === '\u009c') state = 0;
      continue;
    }
    if (state === 4) { state = 0; continue; }
    if (state === 1) {
      state = 0;
      if (ch === '[') { state = 2; csi = ''; } else if (ch === ']') state = 3;
      else if ('()*+'.includes(ch)) state = 4;
      else if (ch === 'M') { if (S.y <= S.top) scrollDown(1); else S.y--; } else if (ch === 'D') lineFeed();
      else if (ch === 'E') { S.x = 0; lineFeed(); } else if (ch === '7') S.saved = { x: S.x, y: S.y };
      else if (ch === '8' && S.saved) { S.x = S.saved.x; S.y = S.saved.y; } else if (ch === 'c') { S.grid = makeGrid(); S.x = 0; S.y = 0; sgr([0]); }
      continue;
    }
    if (ch === '\x1b') { state = 1; continue; }
    if (ch === '\r') { S.x = 0; continue; }
    if (ch === '\n' || ch === '\v' || ch === '\f') { lineFeed(); continue; }
    if (ch === '\b') { S.x = Math.max(0, S.x - 1); continue; }
    if (ch === '\t') { S.x = Math.min(S.cols - 1, (S.x + 8) & ~7); continue; }
    if (ch < ' ' || ch === '\x7f') continue;
    putChar(ch);
  }
  paint();
}

/* ---------- Teclado ---------- */
const kb = document.createElement('textarea');
kb.className = 'term-kb';
kb.setAttribute('autocomplete', 'off');
kb.setAttribute('autocapitalize', 'off');
kb.setAttribute('autocorrect', 'off');
kb.setAttribute('spellcheck', 'false');
kb.setAttribute('aria-label', 'Digite os comandos do terminal');
document.body.appendChild(kb);

const KEYS = {
  Backspace: '\x7f', Tab: '\t', Enter: '\r', Escape: '\x1b',
  Insert: '\x1b[2~', Delete: '\x1b[3~', PageUp: '\x1b[5~', PageDown: '\x1b[6~',
  F1: '\x1bOP', F2: '\x1bOQ', F3: '\x1bOR', F4: '\x1bOS', F5: '\x1b[15~', F6: '\x1b[17~',
  F7: '\x1b[18~', F8: '\x1b[19~', F9: '\x1b[20~', F10: '\x1b[21~', F11: '\x1b[23~', F12: '\x1b[24~',
};
const MOVES = { ArrowUp: 'A', ArrowDown: 'B', ArrowRight: 'C', ArrowLeft: 'D', Home: 'H', End: 'F' };

function ctrlCode(key) {
  const k = key.toLowerCase();
  if (k >= 'a' && k <= 'z') return String.fromCharCode(k.charCodeAt(0) - 96);
  const extra = { ' ': 0, '@': 0, '[': 27, '\\': 28, ']': 29, '^': 30, 6: 30, _: 31, '-': 31, '/': 31, '?': 127 };
  return k in extra ? String.fromCharCode(extra[k]) : null;
}

kb.addEventListener('keydown', (e) => {
  if (e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
  // Ctrl+Shift+C/V: copiar e colar, como em qualquer terminal
  if (e.ctrlKey && e.shiftKey && 'cCvV'.includes(e.key)) return;
  if (e.ctrlKey && !e.altKey && !e.metaKey && e.key.length === 1) {
    if (e.key.toLowerCase() === 'c' && String(getSelection() || '')) return; // há seleção: deixa copiar
    const code = ctrlCode(e.key);
    if (code !== null) { send(code); e.preventDefault(); return; }
  }
  if (e.metaKey) return;
  if (MOVES[e.key]) { send(`\x1b${S.appCursor ? 'O' : '['}${MOVES[e.key]}`); e.preventDefault(); return; }
  if (KEYS[e.key]) { send(KEYS[e.key]); e.preventDefault(); return; }
  if (e.key.length === 1) { send(e.altKey ? `\x1b${e.key}` : e.key); e.preventDefault(); }
});
// Teclado do celular e teclados com composição (acentos): o que sobrar na caixa vai como texto
kb.addEventListener('input', () => {
  if (kb.value) { send(kb.value); kb.value = ''; }
});
kb.addEventListener('paste', (e) => {
  const text = e.clipboardData?.getData('text') || '';
  e.preventDefault();
  if (text) send(S.bracketed ? `\x1b[200~${text}\x1b[201~` : text.replace(/\r?\n/g, '\r'));
});
kb.addEventListener('focus', paint);
kb.addEventListener('blur', paint);
screenEl.addEventListener('mouseup', () => { if (!String(getSelection() || '')) kb.focus(); });
screenEl.addEventListener('touchend', () => kb.focus());
window.addEventListener('focus', () => kb.focus());

/* ---------- Ligação com o servidor ---------- */
const b64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return btoa(s);
};
const unb64 = (text) => {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

let termId = '';
let pending = '';
let flushTimer = null;
function send(text) {
  if (!termId) return;
  pending += text;
  if (!flushTimer) flushTimer = setTimeout(flush, 10);
}
async function flush() {
  flushTimer = null;
  const data = pending;
  pending = '';
  if (!data) return;
  try {
    await fetch(`/api/term/${termId}/input`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: b64(new TextEncoder().encode(data)) }),
    });
  } catch { note('Conexão com o terminal perdida.'); }
}

function note(text, kind = 'err') {
  noteEl.textContent = text;
  noteEl.className = `term-note ${kind}`;
  noteEl.hidden = !text;
}
function status(kind) {
  dotEl.className = `dot ${kind}`;
  if (embed) parent.postMessage({ vincoTerm: kind }, location.origin);
}

/* ---------- Tamanho: conta quantas letras cabem e avisa o shell ---------- */
function measure() {
  const probe = document.createElement('div');
  probe.className = 'term-row';
  probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
  probe.textContent = 'M'.repeat(40);
  gridEl.appendChild(probe);
  const w = probe.getBoundingClientRect().width / 40;
  const h = probe.getBoundingClientRect().height;
  probe.remove();
  return { w: w || 8, h: h || 17 };
}

let sizeTimer = null;
function fit() {
  const { w, h } = measure();
  const cols = Math.max(20, Math.floor((screenEl.clientWidth - 24) / w));
  const rows = Math.max(5, Math.floor((screenEl.clientHeight - 16) / h));
  if (cols === S.cols && rows === S.rows) return;
  resizeGrid(cols, rows);
  sizeEl.textContent = `${cols}×${rows}`;
  clearTimeout(sizeTimer);
  sizeTimer = setTimeout(() => {
    if (!termId) return;
    fetch(`/api/term/${termId}/resize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cols: S.cols, rows: S.rows }),
    }).catch(() => {});
  }, 150);
}
new ResizeObserver(fit).observe(screenEl);

async function start() {
  if (!cid) return note('Falta dizer qual container abrir.');
  fit();
  status('warn');
  let r;
  try {
    r = await fetch(`/api/docker/${cid}/terminal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cols: S.cols, rows: S.rows }),
    });
  } catch { return note('O painel não respondeu.'); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) return note(body.error || `Não consegui abrir o terminal (${r.status}).`);
  termId = body.term;
  nameEl.textContent = body.name || cid;
  document.title = `${body.name || cid} · terminal`;
  status('ok');
  note('');
  const es = new EventSource(`/api/term/${termId}/stream`);
  es.addEventListener('o', (e) => write(unb64(e.data)));
  es.addEventListener('end', () => {
    es.close();
    termId = '';
    status('err');
    note('Sessão encerrada. Feche e abra de novo para voltar.', 'warn');
  });
  es.onerror = () => { if (termId) status('warn'); };
  kb.focus();
  return undefined;
}

// Fechou a guia ou o diálogo: o shell lá dentro cai junto
function bye() {
  if (!termId) return;
  const id = termId;
  termId = '';
  fetch(`/api/term/${id}`, { method: 'DELETE', keepalive: true }).catch(() => {});
}
window.addEventListener('pagehide', bye);
window.addEventListener('beforeunload', bye);
window.addEventListener('message', (e) => { if (e.origin === location.origin && e.data?.vincoTerm === 'close') bye(); });

start();
