'use strict';
// Vinco — servidor HTTP sem dependências externas.
// Usa apenas módulos nativos do Node (http, fs, path, node:sqlite).

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { spawn } = require('node:child_process');
const zlib = require('node:zlib');

const PORT = Number(process.env.PORT || 9081);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const VENDOR_DIR = path.join(__dirname, '..', 'vendor'); // docsify baixado no build da imagem
// Pasta do host onde ficam as documentações. Montada no MESMO caminho, somente leitura.
const DOCS_ROOT = (process.env.DOCS_ROOT || '').replace(/\/+$/, '');
const DOCKER_SOCKET = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
const DOCKER_CONTROL = String(process.env.DOCKER_CONTROL || 'false') === 'true';
const HOST_LABEL = process.env.HOST_LABEL || '';
// Pasta (do host) com os projetos docker compose. Montada no MESMO caminho dentro do container.
const PROJECTS_DIR = (process.env.PROJECTS_DIR || '').replace(/\/+$/, '');

/* ------------------------------------------------------------------ */
/* Banco de dados                                                      */
/* ------------------------------------------------------------------ */
fs.mkdirSync(DATA_DIR, { recursive: true });
// O banco se chamava painel.db: renomeia uma única vez para não perder nada
for (const ext of ['', '-wal', '-shm']) {
  const oldFile = path.join(DATA_DIR, `painel.db${ext}`);
  const newFile = path.join(DATA_DIR, `vinco.db${ext}`);
  if (fs.existsSync(oldFile) && !fs.existsSync(path.join(DATA_DIR, 'vinco.db'))) fs.renameSync(oldFile, newFile);
}
const db = new DatabaseSync(path.join(DATA_DIR, 'vinco.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT 'folder',
    color TEXT NOT NULL DEFAULT 'coral',
    position INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'url',
    description TEXT NOT NULL DEFAULT '',
    pinned INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    file TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

function seed() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
  if (count > 0) return;
  const addCat = db.prepare('INSERT INTO categories (name, icon, color, position) VALUES (?, ?, ?, ?)');
  const addLink = db.prepare(
    'INSERT INTO links (category_id, name, url, type, description, pinned, position) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  // Exemplos do primeiro uso (o banco vazio recebe isto uma única vez; edite ou apague pela interface)
  const data = [
    ['Primeiros passos', 'star', 'coral', [
      ['Documentação do Docker', 'https://docs.docker.com/', 'doc', 'Guias e referência do Docker', 1],
      ['Docker Hub', 'https://hub.docker.com/', 'url', 'Imagens prontas para usar', 0],
    ]],
    ['Ferramentas', 'briefcase', 'sky', [
      ['GitHub', 'https://github.com/', 'url', 'Código e projetos', 1],
      ['Google Agenda', 'https://calendar.google.com/', 'url', 'Agenda e reuniões', 0],
    ]],
  ];
  db.exec('BEGIN');
  data.forEach(([name, icon, color, links], ci) => {
    const catId = addCat.run(name, icon, color, ci).lastInsertRowid;
    links.forEach(([n, u, t, d, p], li) => addLink.run(catId, n, u, t, d, p, li));
  });
  db.exec('COMMIT');
}
seed();

// Migração: grupo do link. Links com o mesmo grupo na mesma categoria aparecem juntos, um botão por ambiente
const linkCols = db.prepare('PRAGMA table_info(links)').all().map((c) => c.name);
if (!linkCols.includes('group_name')) db.exec("ALTER TABLE links ADD COLUMN group_name TEXT NOT NULL DEFAULT ''");
// Nome do botão dentro do grupo (ex: "Prod"). Definido pelo usuário, sem regra escondida
if (!linkCols.includes('group_label')) db.exec("ALTER TABLE links ADD COLUMN group_label TEXT NOT NULL DEFAULT ''");
// Ordem própria dos favoritos (arrastar e soltar). Começa igual à ordem atual
if (!linkCols.includes('fav_position')) {
  db.exec('ALTER TABLE links ADD COLUMN fav_position INTEGER NOT NULL DEFAULT 0');
  db.exec('UPDATE links SET fav_position = position');
}

const q = {
  categories: db.prepare('SELECT * FROM categories ORDER BY position, id'),
  links: db.prepare('SELECT * FROM links ORDER BY position, id'),
  catById: db.prepare('SELECT * FROM categories WHERE id = ?'),
  linkById: db.prepare('SELECT * FROM links WHERE id = ?'),
  insCat: db.prepare('INSERT INTO categories (name, icon, color, position) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position),0)+1 FROM categories))'),
  updCat: db.prepare('UPDATE categories SET name = ?, icon = ?, color = ? WHERE id = ?'),
  delCat: db.prepare('DELETE FROM categories WHERE id = ?'),
  posCat: db.prepare('UPDATE categories SET position = ? WHERE id = ?'),
  insLink: db.prepare(`INSERT INTO links (category_id, name, url, type, description, pinned, group_name, group_label, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position),0)+1 FROM links WHERE category_id = ?))`),
  updLink: db.prepare('UPDATE links SET category_id = ?, name = ?, url = ?, type = ?, description = ?, group_name = ?, group_label = ? WHERE id = ?'),
  groupMembers: db.prepare("SELECT * FROM links WHERE category_id = ? AND group_name <> '' AND lower(group_name) = lower(?)"),
  setPinned: db.prepare('UPDATE links SET pinned = ?, fav_position = ? WHERE id = ?'),
  maxFav: db.prepare('SELECT COALESCE(MAX(fav_position), 0) + 1 AS n FROM links'),
  posFav: db.prepare('UPDATE links SET fav_position = ? WHERE id = ?'),
  delLink: db.prepare('DELETE FROM links WHERE id = ?'),
  posLink: db.prepare('UPDATE links SET position = ? WHERE id = ?'),
};

/* ------------------------------------------------------------------ */
/* Docker (API via socket unix)                                        */
/* ------------------------------------------------------------------ */
function dockerRequest(method, apiPath, timeout = 4000, body = null) {
  const payload = body === null ? null : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const headers = payload === null ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) };
    const req = http.request({ socketPath: DOCKER_SOCKET, path: apiPath, method, timeout, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        if (res.statusCode >= 400) return reject(new Error(`Docker ${res.statusCode}: ${body.slice(0, 200)}`));
        try { resolve(body ? JSON.parse(body) : null); } catch { resolve(body); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Docker timeout')));
    req.on('error', reject);
    req.end(payload);
  });
}

let selfId = '';
try { selfId = fs.readFileSync('/etc/hostname', 'utf8').trim(); } catch { /* ignore */ }

async function dockerOverview() {
  const [version, containers] = await Promise.all([
    dockerRequest('GET', '/version').catch(() => null),
    dockerRequest('GET', '/containers/json?all=1'),
  ]);
  const aliases = new Map(q.serviceNames.all().map((r) => [r.key, r.name]));
  const list = containers
    .map((c) => {
      const labels = c.Labels || {};
      const seen = new Set();
      const ports = (c.Ports || [])
        .filter((p) => p.PublicPort && p.Type === 'tcp')
        .filter((p) => {
          const k = `${p.PublicPort}:${p.PrivatePort}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .map((p) => ({ public: p.PublicPort, private: p.PrivatePort, ip: p.IP }))
        .sort((a, b) => a.public - b.public);
      const status = c.Status || '';
      const health = /\(healthy\)/.test(status) ? 'healthy'
        : /\(unhealthy\)/.test(status) ? 'unhealthy'
        : /\(health: starting\)/.test(status) ? 'starting' : '';
      const rawName = (c.Names?.[0] || '').replace(/^\//, '');
      const project = labels['com.docker.compose.project'] || '';
      const service = labels['com.docker.compose.service'] || '';
      const key = project && service ? `${project}/${service}` : `/${rawName}`;
      return {
        id: c.Id.slice(0, 12),
        key,
        alias: aliases.get(key) || labels['dashboard.name'] || '',
        name: rawName,
        image: c.Image,
        state: c.State,
        status,
        health,
        created: c.Created,
        project: labels['com.docker.compose.project'] || '',
        service: labels['com.docker.compose.service'] || '',
        workdir: labels['com.docker.compose.project.working_dir'] || '',
        url: labels['dashboard.url'] || '',
        hidden: labels['dashboard.hide'] === 'true',
        self: selfId && c.Id.startsWith(selfId),
        // O projeto do próprio Vinco aparece com o nome dele, não com o da pasta onde foi instalado
        projectLabel: selfId && c.Id.startsWith(selfId) && labels['com.docker.compose.project'] ? 'Vinco · Painel de Serviços' : '',
        ports,
        // Pastas e volumes do container, no caminho do host (o painel só mostra e copia, não abre)
        mounts: (c.Mounts || [])
          .filter((mt) => mt.Source && (mt.Type === 'bind' || mt.Type === 'volume'))
          .map((mt) => ({ type: mt.Type, name: mt.Name || '', source: mt.Source, dest: mt.Destination || '', rw: mt.RW !== false })),
      };
    })
    .filter((c) => !c.hidden);
  const mode = selfMode();
  let visible = mode === 'hidden' ? list.filter((c) => !c.self) : list;
  // Tirados da lista pelo usuário: ficam de fora enquanto estiverem parados
  const hiddenKeys = new Set(q.hidden.all().map((r) => r.key));
  const hiddenInfo = [];
  for (const key of hiddenKeys) {
    const mine = visible.filter((c) => (key.startsWith('p:') ? c.project === key.slice(2) : c.name === key.slice(2)));
    // Sumiu do Docker (foi derrubado de vez) ou voltou a rodar: a marca não serve mais
    if (!mine.length || mine.some((c) => c.state === 'running')) { q.unhide.run(key); hiddenKeys.delete(key); continue; }
    hiddenInfo.push({ key, title: key.slice(2), total: mine.length });
  }
  if (hiddenKeys.size) {
    visible = visible.filter((c) => !hiddenKeys.has(c.project ? `p:${c.project}` : `c:${c.name}`));
  }
  return {
    available: true,
    hidden: hiddenInfo.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR')),
    selfMode: mode,
    control: DOCKER_CONTROL,
    compose: composeEnabled(),
    projectsDir: PROJECTS_DIR,
    selfWorkdir: await getSelfWorkdir(),
    version: version ? version.Version : '',
    os: version ? `${version.Os}/${version.Arch}` : '',
    running: visible.filter((c) => c.state === 'running').length,
    total: visible.length,
    containers: visible,
  };
}

/* ------------------------------------------------------------------ */
/* Projetos docker compose                                             */
/* ------------------------------------------------------------------ */
const COMPOSE_NAMES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
const COMPOSE_ACTIONS = {
  up: ['up', '-d', '--remove-orphans'],
  build: ['up', '-d', '--build', '--remove-orphans'],
  restart: ['restart'],
  stop: ['stop'],
  down: ['down'],
  // Derruba e apaga os volumes nomeados do projeto: o banco e os dados criados somem, tudo recomeça do zero
  downv: ['down', '-v', '--remove-orphans'],
  pull: ['pull'],
  logs: ['logs', '--tail', '300', '--no-color', '--timestamps'],
};
const composeEnabled = () => DOCKER_CONTROL && !!PROJECTS_DIR && fs.existsSync(PROJECTS_DIR);

// Migração: descrição amigável do projeto
if (!db.prepare('PRAGMA table_info(projects)').all().some((c) => c.name === 'description')) {
  db.exec("ALTER TABLE projects ADD COLUMN description TEXT NOT NULL DEFAULT ''");
}
// Nomes amigáveis dos containers. Chave: "<projeto compose>/<serviço>" ou "/<nome do container>"
db.exec('CREATE TABLE IF NOT EXISTS service_names (key TEXT PRIMARY KEY, name TEXT NOT NULL)');
// Tirados da lista pelo usuário. Chave: "p:<projeto compose>" ou "c:<nome do container>".
// Vale só enquanto estiver tudo parado: subiu de novo, volta para a lista (nada fica invisível no ar).
db.exec('CREATE TABLE IF NOT EXISTS hidden_items (key TEXT PRIMARY KEY, hidden_at INTEGER NOT NULL)');
q.serviceNames = db.prepare('SELECT key, name FROM service_names');
q.hidden = db.prepare('SELECT key FROM hidden_items');
q.hide = db.prepare('INSERT INTO hidden_items (key, hidden_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING');
q.unhide = db.prepare('DELETE FROM hidden_items WHERE key = ?');
q.setServiceName = db.prepare('INSERT INTO service_names (key, name) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET name = excluded.name');
q.delServiceName = db.prepare('DELETE FROM service_names WHERE key = ?');
q.updProject = db.prepare('UPDATE projects SET name = ?, description = ? WHERE id = ?');

q.projects = db.prepare('SELECT * FROM projects ORDER BY name COLLATE NOCASE');
q.projectById = db.prepare('SELECT * FROM projects WHERE id = ?');
q.projectByPath = db.prepare('SELECT * FROM projects WHERE path = ?');
q.insProject = db.prepare('INSERT INTO projects (name, path, file, description) VALUES (?, ?, ?, ?)');
q.delProject = db.prepare('DELETE FROM projects WHERE id = ?');

let selfWorkdir = null;
async function getSelfWorkdir() {
  if (selfWorkdir !== null) return selfWorkdir;
  try {
    const info = await dockerRequest('GET', `/containers/${selfId}/json`);
    selfWorkdir = info.Config.Labels['com.docker.compose.project.working_dir'] || '';
  } catch { selfWorkdir = ''; }
  return selfWorkdir;
}

function insideProjects(p) {
  const abs = path.resolve(p);
  return !!PROJECTS_DIR && (abs === PROJECTS_DIR || abs.startsWith(PROJECTS_DIR + '/')) ? abs : null;
}

// Aceita uma pasta ou o caminho de um arquivo compose; devolve { dir, file } validados.
function resolveCompose(input, preferredFile) {
  const abs = insideProjects(String(input || '').trim());
  if (!abs) throw new Error(`O caminho precisa estar dentro de ${PROJECTS_DIR || '(PROJECTS_DIR não configurado)'}`);
  let st;
  try { st = fs.statSync(abs); } catch { throw new Error('Caminho não encontrado'); }
  let dir = abs;
  let file = preferredFile;
  if (st.isFile()) { dir = path.dirname(abs); file = path.basename(abs); }
  if (!file) file = COMPOSE_NAMES.find((n) => fs.existsSync(path.join(dir, n)));
  if (!file) throw new Error('Nenhum docker-compose.yml / compose.yaml nessa pasta');
  if (!/^[\w.-]+\.ya?ml$/i.test(file) || !fs.existsSync(path.join(dir, file))) throw new Error('Arquivo compose inválido');
  return { dir, file };
}


// Pastas que nunca interessam na árvore de projetos
const SKIP_DIRS = ['node_modules', 'vendor', 'dist', 'build', 'target', '__pycache__', '.git'];

// Espia uma pasta só para saber se vale abrir: quantos .yml tem e se tem subpastas
function peekDir(dir) {
  try {
    const es = fs.readdirSync(dir, { withFileTypes: true });
    return {
      yamls: es.filter((e) => e.isFile() && /\.ya?ml$/i.test(e.name)).length,
      subs: es.some((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.includes(e.name)),
    };
  } catch { return { yamls: 0, subs: false }; }
}

// Um nível da árvore: subpastas e todos os arquivos .yml/.yaml (o nome do arquivo não importa,
// quem diz se é um compose de verdade é a verificação, no composeCheck)
function browseProjects(input) {
  const abs = insideProjects(String(input || '').trim() || PROJECTS_DIR);
  if (!abs) throw new Error(`O caminho precisa estar dentro de ${PROJECTS_DIR || '(PROJECTS_DIR não configurado)'}`);
  let entries;
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { throw Object.assign(new Error('Pasta não encontrada'), { status: 404 }); }
  const byName = (x, y) => x.name.localeCompare(y.name, 'pt-BR');
  const dirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP_DIRS.includes(e.name))
    .map((e) => { const dp = path.join(abs, e.name); return { name: e.name, path: dp, ...peekDir(dp) }; })
    .sort(byName);
  const files = entries
    .filter((e) => e.isFile() && !e.name.startsWith('.') && /\.ya?ml$/i.test(e.name))
    .map((e) => ({ name: e.name, path: path.join(abs, e.name) }))
    .sort(byName);
  return { root: PROJECTS_DIR, path: abs, parent: abs === PROJECTS_DIR ? null : path.dirname(abs), dirs, files };
}

/* ---------- Verificação de um arquivo compose ---------- */
// Quem decide se o arquivo presta é o próprio docker compose ("config"): ele resolve variáveis,
// lê os env_file e reclama do que falta. Não sobe nada.
const cleanWarn = (line) => {
  const m = line.match(/level=warning msg="(.*?)"\s*$/);
  const text = (m ? m[1] : line).replace(/\\"/g, '"').trim();
  return PROJECTS_DIR ? text.split(PROJECTS_DIR + '/').join('') : text;
};

// Nomes dos serviços na saída normalizada do "config"
function serviceNames(yaml) {
  const out = [];
  const lines = yaml.split('\n');
  const start = lines.findIndex((l) => /^services:\s*$/.test(l));
  if (start < 0) return out;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\S/.test(lines[i])) break;
    const m = lines[i].match(/^ {2}([\w.-]+):\s*$/);
    if (m) out.push(m[1]);
  }
  return out;
}

function composeCheck(file) {
  const dir = path.dirname(file);
  let raw = '';
  try { raw = fs.readFileSync(file, 'utf8'); } catch { /* o compose reclama por mim */ }
  const parece = /^\s*services:/m.test(raw);
  return new Promise((resolve) => {
    const child = spawn('docker', ['compose', '--ansi', 'never', '--project-directory', dir, '-f', file, 'config'], { cwd: dir });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), 25_000);
    child.stdout.on('data', (c) => { out += c; if (out.length > 500_000) child.kill('SIGTERM'); });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, compose: parece, error: `Não consegui rodar o docker compose: ${e.message}` }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const notes = err.split('\n').map((l) => l.trim()).filter(Boolean).map(cleanWarn);
      if (code !== 0) {
        return resolve({
          ok: false,
          compose: parece,
          error: (notes.filter((n) => !/is obsolete/.test(n)).join('\n') || `docker compose terminou com código ${code}`).slice(0, 800),
        });
      }
      const services = serviceNames(out);
      resolve({
        ok: true,
        compose: true,
        name: (out.match(/^name:\s*(\S+)/m) || [])[1] || path.basename(dir),
        services,
        warnings: notes.filter((n) => !/is obsolete/.test(n)).slice(0, 8),
      });
    });
  });
}

/* ------------------------------------------------------------------ */
/* Plugins                                                             */
/* ------------------------------------------------------------------ */
// Um plugin é uma pasta com plugin.json (+ plugin.js na tela). Os que vêm com o Vinco ficam em
// public/plugins/ e atualizam junto com ele. Desligados, não mudam nada no painel.
// Permissões de sistema (ex: "docker-self") só valem para os plugins que vêm com o Vinco.
const BUILTIN_PLUGINS_DIR = path.join(PUBLIC_DIR, 'plugins');
db.exec("CREATE TABLE IF NOT EXISTS plugins (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, settings TEXT NOT NULL DEFAULT '{}')");

// Plugins instalados por .zip ficam nos dados (volume), então sobrevivem às atualizações do Vinco
const INSTALLED_PLUGINS_DIR = path.join(DATA_DIR, 'plugins');

function readManifest(dir, builtin) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(m.id || '')) return null;
    return {
      id: m.id, name: str(m.name, 60) || m.id, version: str(m.version, 20) || '1.0.0',
      description: str(m.description, 300), author: str(m.author, 60), icon: str(m.icon, 30) || 'plug',
      // Script no próprio painel (modal): só para os plugins que vêm com o Vinco. Os instalados rodam isolados na página deles
      main: builtin && /^[\w.-]+\.js$/.test(m.main || '') ? m.main : '',
      page: m.page && typeof m.page === 'object' && /^[\w.-]+\.html$/.test(m.page.file || '') ? {
        file: m.page.file, title: str(m.page.title, 40) || str(m.name, 40) || m.id,
        icon: str(m.page.icon, 30) || str(m.icon, 30) || 'plug',
        badge: /^[\w-]{1,40}$/.test(m.page.badge || '') ? m.page.badge : '',
      } : null,
      defaults: m.defaults && typeof m.defaults === 'object' ? m.defaults : {},
      permissions: builtin && Array.isArray(m.permissions) ? m.permissions.map(String) : [],
      builtin,
    };
  } catch { return null; }
}

function listPlugins() {
  const found = [];
  for (const [root, builtin] of [[BUILTIN_PLUGINS_DIR, true], [INSTALLED_PLUGINS_DIR, false]]) {
    try {
      for (const d of fs.readdirSync(root, { withFileTypes: true })) {
        const m = d.isDirectory() && readManifest(path.join(root, d.name), builtin);
        if (m && m.id === d.name && !found.some((x) => x.id === m.id)) found.push(m);
      }
    } catch { /* pasta ainda não existe */ }
  }
  const saved = new Map(db.prepare('SELECT * FROM plugins').all().map((r) => [r.id, r]));
  return found.sort((a, b) => a.name.localeCompare(b.name)).map((m) => {
    const row = saved.get(m.id);
    let settings = {};
    try { settings = JSON.parse(row?.settings || '{}'); } catch { /* configuração inválida: usa o padrão */ }
    const badge = m.page?.badge && row?.enabled ? q.pdCount.get(m.id, m.page.badge).n : 0;
    return { ...m, enabled: !!row?.enabled, settings: { ...m.defaults, ...settings }, badge };
  });
}

const pluginDir = (p) => path.join(p.builtin ? BUILTIN_PLUGINS_DIR : INSTALLED_PLUGINS_DIR, p.id);

// Cofre dos plugins: cada plugin só lê e grava os próprios dados (o painel repassa os pedidos da página isolada)
db.exec(`CREATE TABLE IF NOT EXISTS plugin_data (
  plugin TEXT NOT NULL, collection TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (plugin, collection, id)
)`);
q.pdList = db.prepare('SELECT id, data, position, updated_at FROM plugin_data WHERE plugin = ? AND collection = ? ORDER BY position, updated_at');
q.pdCount = db.prepare('SELECT COUNT(*) AS n FROM plugin_data WHERE plugin = ? AND collection = ?');
q.pdTotal = db.prepare('SELECT COUNT(*) AS n FROM plugin_data WHERE plugin = ?');
q.pdPut = db.prepare(`INSERT INTO plugin_data (plugin, collection, id, data, position) VALUES (?, ?, ?, ?,
  (SELECT COALESCE(MIN(position), 1) - 1 FROM plugin_data WHERE plugin = ? AND collection = ?))
  ON CONFLICT(plugin, collection, id) DO UPDATE SET data = excluded.data, updated_at = datetime('now')`);
q.pdDel = db.prepare('DELETE FROM plugin_data WHERE plugin = ? AND collection = ? AND id = ?');
q.pdPos = db.prepare('UPDATE plugin_data SET position = ? WHERE plugin = ? AND collection = ? AND id = ?');
const PD_MAX_ITEM = 100_000;   // tamanho máximo de um item (JSON)
const PD_MAX_ITEMS = 5000;     // itens por plugin

/* ---------- .zip sem biblioteca: lê o diretório central e descompacta com zlib ---------- */
const PLUGIN_EXT = /\.(json|js|css|html|svg|png|jpg|jpeg|webp|gif|woff2|md|txt)$/i;
function readZip(buf, maxTotal = 5 * 1024 * 1024) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Não é um arquivo .zip válido');
  const count = buf.readUInt16LE(eocd + 10);
  if (count > 300) throw new Error('O .zip tem arquivos demais (máximo 300)');
  let p = buf.readUInt32LE(eocd + 16);
  const files = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('.zip corrompido');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nlen).replace(/\\/g, '/');
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    if (flags & 0x1) throw new Error('.zip com senha não é aceito');
    total += usize;
    if (total > maxTotal) throw new Error('O plugin passa de 5 MB descompactado');
    if (lho + 30 > buf.length || buf.readUInt32LE(lho) !== 0x04034b50) throw new Error('.zip corrompido');
    const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.max(usize, 1) });
    else throw new Error(`Compressão não suportada em ${name}`);
    if (data.length !== usize) throw new Error(`.zip corrompido (${name})`);
    files.push({ name, data });
  }
  return files;
}

// Valida e instala um plugin a partir dos arquivos do .zip. Devolve o manifesto
function installPluginZip(buf) {
  let files = readZip(buf).filter((f) => !/(^|\/)(__MACOSX|\.DS_Store)/.test(f.name));
  // Aceita o plugin na raiz do .zip ou dentro de uma única pasta
  if (!files.some((f) => f.name === 'plugin.json')) {
    const tops = new Set(files.map((f) => f.name.split('/')[0]));
    if (tops.size === 1 && files.some((f) => f.name.split('/').length === 2 && f.name.endsWith('/plugin.json'))) {
      const top = [...tops][0] + '/';
      files = files.map((f) => ({ ...f, name: f.name.slice(top.length) }));
    }
  }
  const manifest = files.find((f) => f.name === 'plugin.json');
  if (!manifest) throw new Error('O .zip não tem plugin.json');
  for (const f of files) {
    const parts = f.name.split('/');
    if (f.name.startsWith('/') || parts.some((x) => x === '..' || x === '' || x.startsWith('.'))) throw new Error(`Caminho não permitido no .zip: ${f.name}`);
    if (!PLUGIN_EXT.test(f.name)) throw new Error(`Tipo de arquivo não permitido no plugin: ${f.name}`);
  }
  let m;
  try { m = JSON.parse(manifest.data.toString('utf8')); } catch { throw new Error('plugin.json inválido'); }
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(m.id || '')) throw new Error('plugin.json: "id" inválido (letras minúsculas, números e hífen)');
  // "vinco-" é reservado aos plugins que vêm com o Vinco: ninguém se passa por um plugin oficial
  if (m.id.startsWith('vinco-') || fs.existsSync(path.join(BUILTIN_PLUGINS_DIR, m.id))) throw new Error(`"${m.id}": nomes começando com "vinco-" são reservados aos plugins que vêm com o Vinco`);
  if (!m.page?.file || !files.some((f) => f.name === m.page.file)) throw new Error('plugin.json: "page.file" precisa apontar para uma página .html do plugin');
  // Instala numa pasta temporária e troca de uma vez (atualizar um plugin = instalar de novo)
  const final = path.join(INSTALLED_PLUGINS_DIR, m.id);
  const tmp = `${final}.novo-${Date.now()}`;
  fs.mkdirSync(tmp, { recursive: true });
  try {
    for (const f of files) {
      const target = path.join(tmp, f.name);
      if (!target.startsWith(tmp + path.sep)) throw new Error(`Caminho não permitido no .zip: ${f.name}`);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, f.data);
    }
    if (!readManifest(tmp, false)) throw new Error('plugin.json inválido');
    fs.rmSync(final, { recursive: true, force: true });
    fs.renameSync(tmp, final);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw e;
  }
  return readManifest(final, false);
}

const pluginOn = (id) => listPlugins().find((p) => p.id === id && p.enabled) || null;

// Projeto do próprio Vinco no Docker: escondido (padrão), simplificado ou completo (plugin "vinco-docker")
function selfMode() {
  const p = pluginOn('vinco-docker');
  if (!p || !p.permissions.includes('docker-self')) return 'hidden';
  return p.settings.mode === 'full' ? 'full' : 'simple';
}

// Ações no próprio projeto rodam num container auxiliar separado: recriar o Vinco por dentro
// mataria o comando no meio do caminho. O auxiliar usa a mesma imagem (tem docker e compose),
// continua vivo enquanto o painel é recriado e se apaga sozinho no fim (--rm).
async function runHelper(dir, file, action) {
  const info = await dockerRequest('GET', `/containers/${selfId}/json`);
  const name = `vinco-auxiliar-${Date.now()}`;
  const args = ['run', '-d', '--rm', '--name', name, '--label', 'dashboard.hide=true',
    '-v', '/var/run/docker.sock:/var/run/docker.sock', '-v', `${dir}:${dir}`, '-w', dir,
    '--entrypoint', 'docker', info.Image,
    'compose', '--ansi', 'never', '--project-directory', dir, '-f', path.join(dir, file), ...COMPOSE_ACTIONS[action]];
  await new Promise((resolve, reject) => {
    const child = spawn('docker', args);
    let err = '';
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || `docker run terminou com código ${code}`))));
  });
  return name;
}

// Roda um comando num container auxiliar e espera o fim (para comandos curtos, como o git).
// A pasta do projeto é montada com escrita; "user" roda com o dono da pasta para não deixar arquivos de root.
async function helperExec({ dir, user = '', entrypoint, args, mounts = [], timeout = 180_000 }) {
  const info = await dockerRequest('GET', `/containers/${selfId}/json`);
  const a = ['run', '--rm', '--label', 'dashboard.hide=true', '-e', 'HOME=/tmp', '-e', 'GIT_TERMINAL_PROMPT=0', '-v', `${dir}:${dir}`, '-w', dir];
  if (user) a.push('--user', user);
  for (const m of mounts) a.push('-v', `${m}:${m}:ro`);
  a.push('--entrypoint', entrypoint, info.Image, ...args);
  return new Promise((resolve) => {
    const child = spawn('docker', a);
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeout);
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -1, out, err: e.message }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

/* ---------- Atualização do próprio Vinco (plugin "vinco-update") ---------- */
async function selfInfo() {
  const info = await dockerRequest('GET', `/containers/${selfId}/json`);
  const labels = info.Config.Labels || {};
  const dir = labels['com.docker.compose.project.working_dir'] || '';
  const file = path.basename((labels['com.docker.compose.project.config_files'] || '').split(',')[0] || 'docker-compose.yml');
  return { dir, file };
}

// Seções "@@nome" na saída do script viram um objeto
const sections = (text) => {
  const o = {};
  let cur = null;
  for (const line of text.split('\n')) {
    const m = line.match(/^@@(\w+)$/);
    if (m) { cur = m[1]; o[cur] = []; } else if (cur) o[cur].push(line);
  }
  for (const k of Object.keys(o)) o[k] = o[k].join('\n').trim();
  return o;
};

const GIT_FN = `G() { GIT_OPTIONAL_LOCKS=0 git -c safe.directory='*' "$@"; }`;

// O auxiliar não tem as chaves SSH do usuário: endereços git@/ssh:// viram https (repositório público)
const httpsRemote = (url) => url
  .replace(/^git@([^:]+):(.+)$/, 'https://$1/$2')
  .replace(/^ssh:\/\/git@([^/]+)\/(.+)$/, 'https://$1/$2');

async function updateStatus(branch, check) {
  const { dir } = await selfInfo();
  if (!dir) throw new Error('Não sei em que pasta o Vinco está instalado (ele foi iniciado sem docker compose?)');
  const own = await helperExec({ dir, entrypoint: 'stat', args: ['-c', '%u:%g', dir] });
  const user = own.code === 0 ? own.out.trim() : '';
  const info = sections((await helperExec({ dir, user, entrypoint: 'sh', args: ['-c', `${GIT_FN}
echo @@repo; G rev-parse --is-inside-work-tree 2>/dev/null || exit 0
echo @@branch; G rev-parse --abbrev-ref HEAD
echo @@head; G log -1 --format='%h%x09%cI%x09%s'
echo @@remote; G remote get-url origin 2>/dev/null
echo @@dirty; G status --porcelain --untracked-files=no`] })).out);
  const st = { dir, user, branch, repo: info.repo === 'true', current: info.branch || '', dirty: !!info.dirty, remote: '', head: null };
  if (!st.repo) return st;
  const [hash, date, ...subj] = (info.head || '').split('\t');
  st.head = { hash, date, subject: subj.join('\t') };
  st.remote = httpsRemote(info.remote || '');
  if (!check) return st;
  if (!st.remote) { st.error = 'O repositório não tem um endereço "origin" para buscar atualizações'; return st; }
  const local = st.remote.startsWith('/') ? [st.remote] : [];
  const r = await helperExec({ dir, user, mounts: local, entrypoint: 'sh', args: ['-c', `${GIT_FN}
echo @@fetch; G fetch --quiet --no-tags "$1" "$2" 2>&1 || { echo; echo FALHOU; exit 0; }
echo @@behind; G log --format='%h%x09%cI%x09%s' -n 50 HEAD..FETCH_HEAD
echo @@behindcount; G rev-list --count HEAD..FETCH_HEAD
echo @@ahead; G rev-list --count FETCH_HEAD..HEAD
echo @@extras; G diff --name-only HEAD FETCH_HEAD -- gnome-extension desktop-app`, 'sh', st.remote, branch] });
  const c = sections(r.out);
  if (/FALHOU/.test(c.fetch || '') || r.code !== 0) {
    st.error = `Não consegui buscar a versão nova em ${st.remote} (${branch}). Confira a internet e se o repositório está público.`;
    st.detail = (c.fetch || r.err).replace(/FALHOU/, '').trim().slice(0, 500);
    return st;
  }
  st.behind = Number(c.behindcount) || 0;
  st.ahead = Number(c.ahead) || 0;
  st.commits = (c.behind || '').split('\n').filter(Boolean).map((l) => { const [h, d, ...x] = l.split('\t'); return { hash: h, date: d, subject: x.join('\t') }; });
  st.extras = !!c.extras; // a versão nova muda o ícone ao lado do relógio ou o app de janela
  return st;
}

function updatePlugin() {
  const p = pluginOn('vinco-update');
  return p && p.permissions.includes('self-update') ? p : null;
}

const jobs = new Map();
let jobSeq = 0;
function startJob(dir, file, action, label) {
  if (action !== 'logs') quietFor(`dir:${dir}`, 15 * 60_000); // enquanto roda; ao terminar, mais 1 min
  const id = String(++jobSeq);
  const job = { id, label, action, dir, status: 'running', output: '', code: null, started: Date.now(), ended: null };
  jobs.set(id, job);
  if (jobs.size > 40) jobs.delete(jobs.keys().next().value);
  const args = ['compose', '--ansi', 'never', '--project-directory', dir, '-f', path.join(dir, file), ...COMPOSE_ACTIONS[action]];
  job.output = `$ docker ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}\n\n`;
  const child = spawn('docker', args, { cwd: dir, env: { ...process.env, COMPOSE_STATUS_STDOUT: '1' } });
  const append = (chunk) => {
    job.output += chunk.toString().replace(/\r(?!\n)/g, '\n');
    if (job.output.length > 300_000) job.output = '…\n' + job.output.slice(-250_000);
  };
  child.stdout.on('data', append);
  child.stderr.on('data', append);
  const timer = setTimeout(() => child.kill('SIGTERM'), 15 * 60_000);
  child.on('error', (e) => { append(`\nFalha ao executar docker: ${e.message}\n`); });
  child.on('close', (code) => {
    clearTimeout(timer);
    if (action !== 'logs') { quiet.set(`dir:${dir}`, Date.now() + 60_000); }
    job.code = code;
    job.status = code === 0 ? 'ok' : 'error';
    job.ended = Date.now();
    append(`\n${code === 0 ? '✓ concluído' : `✗ terminou com código ${code}`} em ${((job.ended - job.started) / 1000).toFixed(1)} s\n`);
  });
  return job;
}

/* ------------------------------------------------------------------ */
/* Terminal (docker exec com TTY)                                      */
/* ------------------------------------------------------------------ */
// O painel abre um shell dentro do container pelo mesmo socket do Docker. A ligação do Docker é
// "crua" (um cano de bytes nos dois sentidos); o navegador fala com ela por duas rotas simples:
// a saída desce por SSE (/stream) e o que o usuário digita sobe por POST (/input). Sem bibliotecas.
const terms = new Map();
let termSeq = 0;
const TERM_MAX = 8;
const TERM_IDLE = 10 * 60_000;   // sem página ligada: encerra sozinho
const TERM_SCROLLBACK = 120_000; // bytes guardados para a página que abrir depois

// Abre a ligação crua com o Docker (HTTP 101: a partir daí o socket é só bytes)
function dockerHijack(apiPath, body) {
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request({
      socketPath: DOCKER_SOCKET,
      path: apiPath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        Connection: 'Upgrade',
        Upgrade: 'tcp',
      },
    });
    req.on('upgrade', (_res, socket) => { socket.setNoDelay(true); resolve(socket); });
    req.on('response', (res) => {
      let b = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { b += c; });
      res.on('end', () => reject(new Error(`Docker ${res.statusCode}: ${b.slice(0, 200)}`)));
    });
    req.on('error', reject);
    req.end(payload);
  });
}

// Tenta o bash; se a imagem não tiver, cai no sh (alpine, distroless com busybox…)
const TERM_CMD = ['/bin/sh', '-c', 'if command -v bash >/dev/null 2>&1; then exec bash; fi; exec sh'];

async function termOpen(containerId, cols, rows) {
  for (const [id, t] of terms) if (t.closed && !t.res) terms.delete(id);
  if (terms.size >= TERM_MAX) throw new Error('Muitos terminais abertos. Feche um antes de abrir outro.');
  const ex = await dockerRequest('POST', `/containers/${containerId}/exec`, 10_000, {
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    Tty: true,
    Env: ['TERM=xterm-256color', 'COLUMNS=' + cols, 'LINES=' + rows],
    Cmd: TERM_CMD,
  });
  const sock = await dockerHijack(`/exec/${ex.Id}/start`, { Detach: false, Tty: true });
  const id = `t${++termSeq}`;
  const term = { id, exec: ex.Id, container: containerId, sock, res: null, buf: [], size: 0, closed: false, touched: Date.now() };
  terms.set(id, term);
  sock.on('data', (chunk) => {
    term.touched = Date.now();
    term.buf.push(chunk);
    term.size += chunk.length;
    while (term.size > TERM_SCROLLBACK && term.buf.length > 1) term.size -= term.buf.shift().length;
    termSend(term, 'o', chunk.toString('base64'));
  });
  const end = () => {
    if (term.closed) return;
    term.closed = true;
    termSend(term, 'end', '');
    try { term.res?.end(); } catch { /* já fechado */ }
    term.res = null;
    setTimeout(() => terms.delete(id), 60_000);
  };
  sock.on('close', end);
  sock.on('error', end);
  await termResize(term, cols, rows).catch(() => {});
  return term;
}

function termSend(term, event, data) {
  if (!term.res) return;
  try { term.res.write(`event: ${event}\ndata: ${data}\n\n`); } catch { term.res = null; }
}

const termResize = (term, cols, rows) => dockerRequest('POST', `/exec/${term.exec}/resize?h=${rows}&w=${cols}`, 5000);

function termClose(term) {
  try { term.sock.end(); } catch { /* já fechado */ }
  try { term.sock.destroy(); } catch { /* já fechado */ }
  term.closed = true;
}

// Terminal sem página ligada há muito tempo (guia fechada sem avisar) não fica de pé para sempre
setInterval(() => {
  const now = Date.now();
  for (const [id, t] of terms) {
    if (t.closed && !t.res) { terms.delete(id); continue; }
    if (!t.res && now - t.touched > TERM_IDLE) { termClose(t); terms.delete(id); continue; }
    if (t.res) { try { t.res.write(': ping\n\n'); } catch { t.res = null; } } // segura a ligação aberta
  }
}, 30_000).unref();

// O container existe, está no ar e pode receber um shell pelo painel?
async function termTarget(short) {
  if (!DOCKER_CONTROL) throw Object.assign(new Error('Controle de containers desativado (DOCKER_CONTROL=false)'), { status: 403 });
  const list = await dockerRequest('GET', '/containers/json?all=1');
  const target = list.find((c) => c.Id.startsWith(short));
  if (!target) throw Object.assign(new Error('Container não encontrado'), { status: 404 });
  if (target.State !== 'running') throw Object.assign(new Error('O container precisa estar no ar para abrir o terminal'), { status: 400 });
  if (target.Labels?.['dashboard.hide'] === 'true') throw Object.assign(new Error('Container escondido do painel'), { status: 403 });
  if (selfId && target.Id.startsWith(selfId) && selfMode() !== 'full') {
    throw Object.assign(new Error('O painel não abre terminal em si mesmo (ative o modo completo no plugin Vinco Docker)'), { status: 400 });
  }
  return target;
}

/* ------------------------------------------------------------------ */
/* Fontes de documentação (pastas/arquivos cadastrados com regras)     */
/* ------------------------------------------------------------------ */
// Extensões que o painel aceita listar e servir. As regras de cada fonte escolhem dentre estas.
const DOC_ALLOWED = [
  'md', 'markdown', 'txt', 'log', 'pdf', 'html', 'htm',
  'json', 'yml', 'yaml', 'xml', 'csv',
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'webp',
  'mp4', 'webm', 'mov', 'mkv', 'mp3', 'wav', 'ogg', 'm4a',
  'docx', 'xlsx', 'pptx', 'zip',
];
const SCAN_LIMIT = 20000;

db.exec(`CREATE TABLE IF NOT EXISTS doc_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  extensions TEXT NOT NULL DEFAULT 'md',
  recursive INTEGER NOT NULL DEFAULT 1,
  max_depth INTEGER NOT NULL DEFAULT 5,
  exclude TEXT NOT NULL DEFAULT '',
  sort TEXT NOT NULL DEFAULT 'recent',
  show INTEGER NOT NULL DEFAULT 15,
  position INTEGER NOT NULL DEFAULT 0
)`);
q.sources = db.prepare('SELECT * FROM doc_sources ORDER BY position, id');
q.sourceById = db.prepare('SELECT * FROM doc_sources WHERE id = ?');
q.insSource = db.prepare(`INSERT INTO doc_sources (name, path, extensions, recursive, max_depth, exclude, sort, show, position)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position),0)+1 FROM doc_sources))`);
q.updSource = db.prepare('UPDATE doc_sources SET name=?, path=?, extensions=?, recursive=?, max_depth=?, exclude=?, sort=?, show=? WHERE id=?');
q.delSource = db.prepare('DELETE FROM doc_sources WHERE id = ?');

function insideDocsRoot(p) {
  if (!DOCS_ROOT || typeof p !== 'string' || !p.startsWith('/')) return null;
  const abs = path.resolve(p);
  if (!(abs === DOCS_ROOT || abs.startsWith(DOCS_ROOT + '/'))) return null;
  // Nunca entra em itens ocultos (.ssh, .git, .obsidian, .env …)
  if (abs.slice(DOCS_ROOT.length).split('/').some((seg) => seg.startsWith('.'))) return null;
  return abs;
}

const globToRegex = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*') + '$', 'i');

function normalizeRules(b) {
  const exts = String(b.extensions ?? 'md').toLowerCase().split(/[\s,;]+/).map((e) => e.replace(/^\*?\./, '')).filter((e) => DOC_ALLOWED.includes(e));
  return {
    extensions: [...new Set(exts.length ? exts : ['md'])].join(', '),
    recursive: b.recursive === false || b.recursive === 0 || b.recursive === '0' ? 0 : 1,
    max_depth: Math.min(20, Math.max(0, Number.parseInt(b.max_depth ?? 5, 10) || 0)),
    exclude: String(b.exclude ?? '').split(/[\n,]+/).map((x) => x.trim()).filter(Boolean).slice(0, 50).join(', '),
    sort: b.sort === 'name' ? 'name' : 'recent',
    show: Math.min(200, Math.max(3, Number.parseInt(b.show ?? 15, 10) || 15)),
  };
}

function validSource(b) {
  const abs = insideDocsRoot(String(b.path || '').trim().replace(/\/+$/, '') || '/');
  if (!abs) throw new Error(`O caminho precisa estar dentro de ${DOCS_ROOT || '(DOCS_ROOT não configurado)'} e não pode ser oculto`);
  if (!fs.existsSync(abs)) throw new Error('Caminho não encontrado');
  return { name: str(b.name, 80) || path.basename(abs), path: abs, ...normalizeRules(b) };
}

function scanSource(src) {
  const exts = new Set(src.extensions.split(/[\s,]+/).filter(Boolean));
  const excludes = src.exclude.split(',').map((x) => x.trim()).filter(Boolean).map((pat) => ({ re: globToRegex(pat), full: pat.includes('/') }));
  const excluded = (name, rel) => excludes.some((x) => x.re.test(x.full ? rel : name));
  const out = [];
  let truncated = false;
  let st;
  try { st = fs.statSync(src.path); } catch { return { files: [], error: 'Caminho não encontrado', truncated }; }
  const push = (full, rel, name, dirRel) => {
    let fst;
    try { fst = fs.statSync(full); } catch { return; }
    out.push({ path: full, rel, name, dir: dirRel, size: fst.size, mtime: fst.mtimeMs });
  };
  if (st.isFile()) {
    push(src.path, path.basename(src.path), path.basename(src.path), '');
    return { files: out, truncated };
  }
  const walk = (dir, rel, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (out.length >= SCAN_LIMIT) { truncated = true; return; }
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (excluded(e.name, r)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (src.recursive && depth < src.max_depth) walk(full, r, depth + 1);
      } else if (e.isFile() && exts.has(path.extname(e.name).slice(1).toLowerCase())) {
        push(full, r, e.name, rel);
      }
    }
  };
  walk(src.path, '', 0);
  out.sort(src.sort === 'name' ? (a, b) => a.rel.localeCompare(b.rel, 'pt-BR') : (a, b) => b.mtime - a.mtime);
  return { files: out, truncated };
}

const scanCache = new Map(); // id -> { at, key, result }
function scanCached(src, fresh = false) {
  const key = JSON.stringify(src);
  const c = scanCache.get(src.id);
  if (!fresh && c && c.key === key && Date.now() - c.at < 60_000) return c.result;
  const result = scanSource(src);
  scanCache.set(src.id, { at: Date.now(), key, result });
  return result;
}

// Um arquivo só pode ser servido se estiver dentro de alguma fonte cadastrada.
// As mesmas regras da listagem valem para abrir o arquivo (ignorados continuam inacessíveis).
// Imagens são liberadas mesmo fora das extensões escolhidas, para aparecerem dentro dos .md.
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp']);
function matchesRules(src, abs) {
  if (abs === src.path) return true;
  if (!abs.startsWith(src.path + '/')) return false;
  const rel = abs.slice(src.path.length + 1);
  const segs = rel.split('/');
  if (segs.includes('node_modules')) return false;
  if (!src.recursive && segs.length > 1) return false;
  if (segs.length - 1 > src.max_depth) return false;
  const ext = path.extname(abs).slice(1).toLowerCase();
  const exts = new Set(src.extensions.split(/[\s,]+/).filter(Boolean));
  if (!exts.has(ext) && !IMAGE_EXT.has(ext)) return false;
  const excludes = src.exclude.split(',').map((x) => x.trim()).filter(Boolean).map((pat) => ({ re: globToRegex(pat), full: pat.includes('/') }));
  for (let i = 0; i < segs.length; i++) {
    const partial = segs.slice(0, i + 1).join('/');
    if (excludes.some((x) => x.re.test(x.full ? partial : segs[i]))) return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Wiki (Docsify) — cada fonte de documentação vira uma wiki em /wiki/<id>/ */
/* ------------------------------------------------------------------ */
// Parênteses também codificados: nomes como "(parte 3)" não quebram o link Markdown
const mdUrl = (rel) => '/' + rel.split('/').map((p) => encodeURIComponent(p).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');
const mdEsc = (t) => String(t).replace(/([\\[\]*_`<>])/g, '\\$1');
const htmlEsc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isMd = (name) => /\.md$/i.test(name);
const fmtDate = (ms) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });

function buildTree(files) {
  const root = { dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.rel.split('/');
    parts.pop();
    let node = root;
    for (const part of parts) {
      if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: [] });
      node = node.dirs.get(part);
    }
    node.files.push(f);
  }
  return root;
}

function treeNode(tree, relDir) {
  let node = tree;
  for (const part of relDir.split('/').filter(Boolean)) {
    node = node.dirs.get(part);
    if (!node) return null;
  }
  return node;
}

// .md abre direto; os demais formatos abrem numa página de visualização "<arquivo>.view.md"
const fileLink = (f) => (isMd(f.name)
  ? `[${mdEsc(f.name.replace(/\.md$/i, ''))}](${mdUrl(f.rel)})`
  : `[${mdEsc(f.name)}](${mdUrl(f.rel + '.view.md')})`);
const filesUrl = (abs) => '/files' + abs.split('/').map(encodeURIComponent).join('/');
const fmtSize = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

const VIEW_KIND = {
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', svg: 'image', webp: 'image',
  mp4: 'video', webm: 'video', mov: 'video', mkv: 'video',
  mp3: 'audio', wav: 'audio', ogg: 'audio', m4a: 'audio',
  pdf: 'pdf', html: 'web', htm: 'web',
  json: 'code', yml: 'code', yaml: 'code', xml: 'code', csv: 'code', txt: 'code', log: 'code', markdown: 'code',
};
const CODE_LANG = { json: 'json', yml: 'yaml', yaml: 'yaml', xml: 'xml', csv: 'csv', markdown: 'markdown' };

function wikiViewer(src, abs) {
  let st;
  try { st = fs.statSync(abs); } catch { return null; }
  const name = path.basename(abs);
  const ext = path.extname(name).slice(1).toLowerCase();
  const url = filesUrl(abs);
  const relDir = path.dirname(path.relative(src.path, abs));
  const out = [
    `# ${mdEsc(name)}`,
    '',
    `<p class="file-meta">${htmlEsc(relDir === '.' ? '/' : relDir)} · ${fmtSize(st.size)} · ${fmtDate(st.mtimeMs)} · <a href="${url}" target="_blank" rel="noopener">abrir o arquivo</a></p>`,
    '',
  ];
  const kind = VIEW_KIND[ext];
  if (kind === 'image') out.push(`![${mdEsc(name)}](${url})`);
  else if (kind === 'video') out.push(`<video class="file-video" controls preload="metadata" src="${url}"></video>`);
  else if (kind === 'audio') out.push(`<audio class="file-audio" controls preload="metadata" src="${url}"></audio>`);
  else if (kind === 'pdf') out.push(`<iframe class="file-frame" src="${url}" title="${htmlEsc(name)}"></iframe>`);
  else if (kind === 'web') out.push(`<iframe class="file-frame" src="${url}" sandbox="allow-popups" title="${htmlEsc(name)}"></iframe>`);
  else if (kind === 'code') {
    if (st.size > 1024 * 1024) out.push('> Arquivo grande demais para mostrar aqui. Use "abrir o arquivo".');
    else {
      let text;
      try { text = fs.readFileSync(abs, 'utf8'); } catch { return null; }
      if (ext === 'json') { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* mostra como está */ } }
      const longest = Math.max(2, ...(text.match(/`+/g) || []).map((m) => m.length));
      const fence = '`'.repeat(longest + 1);
      out.push(`${fence}${CODE_LANG[ext] || 'text'}`, text.replace(/\s+$/, ''), fence);
    }
  } else {
    out.push(`> Este formato (.${htmlEsc(ext)}) não tem visualização no navegador.`, '', `<a class="file-download" href="${url}" download>Baixar ${htmlEsc(name)}</a>`);
  }
  return out.join('\n') + '\n';
}

function wikiSidebar(src) {
  const tree = buildTree(scanCached(src).files);
  const lines = [];
  const walk = (node, depth) => {
    const pad = '  '.repeat(depth);
    for (const name of [...node.dirs.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR'))) {
      lines.push(`${pad}- ${mdEsc(name)}`);
      walk(node.dirs.get(name), depth + 1);
    }
    for (const f of node.files) lines.push(`${pad}- ${fileLink(f)}`);
  };
  walk(tree, 0);
  return lines.join('\n') + '\n';
}

// Converte sintaxe do Obsidian para Markdown que o Docsify entende
function wikiTransform(text, src) {
  const files = scanCached(src).files.filter((f) => isMd(f.name));
  const byKey = new Map();
  for (const f of files) {
    const base = f.name.replace(/\.md$/i, '').toLowerCase();
    if (!byKey.has(base)) byKey.set(base, f);
    byKey.set(f.rel.replace(/\.md$/i, '').toLowerCase(), f);
  }
  return text
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
    .replace(/!\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, target, opt) => {
      const t = target.trim();
      if (!/\.(png|jpe?g|gif|svg|webp)$/i.test(t)) return m;
      return `![${t}](${encodeURI(t)}${/^\d+$/.test(opt || '') ? ` ':size=${opt}'` : ''})`;
    })
    .replace(/\[\[([^\]|#]+)(#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (m, target, _hash, label) => {
      const f = byKey.get(target.trim().toLowerCase());
      const textLabel = label || target.trim();
      return f ? `[${textLabel}](${mdUrl(f.rel)})` : `*${textLabel}*`;
    });
}

function wikiIndexHtml(src) {
  const config = {
    name: src.name,
    nameLink: '#/',
    loadSidebar: true,
    alias: { '/.*/_sidebar.md': '/_sidebar.md' },
    relativePath: false,
    auto2top: true,
    maxLevel: 4,
    subMaxLevel: 0, // títulos do documento ficam no índice "Nesta página" (wiki-plugin.js), não na árvore
    executeScript: false,
    themeColor: '#E25555',
    notFoundPage: false,
    ext: '.md',
    search: {
      paths: 'auto',
      placeholder: 'Buscar nesta documentação…',
      noData: 'Nada encontrado',
      depth: 4,
      namespace: `painel-src-${src.id}`,
      maxAge: 3600000,
    },
  };
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlEsc(src.name)}</title>
<link rel="stylesheet" id="themeLight" href="/vendor/docsify/themes/vue.css">
<link rel="stylesheet" id="themeDark" href="/vendor/docsify/themes/dark.css" disabled>
<link rel="stylesheet" href="/fonts/fonts.css">
<link rel="stylesheet" href="/wiki-theme.css">
<script>
  // Segue o tema do painel (claro/escuro), inclusive a escolha manual salva nele
  (function () {
    var t = null;
    try { t = localStorage.getItem('painel.theme'); } catch (e) {}
    var dark = t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.getElementById('themeLight').disabled = dark;
    document.getElementById('themeDark').disabled = !dark;
  })();
</script>
</head>
<body>
<div id="app">Carregando…</div>
<script>
  window.$docsify = ${JSON.stringify(config).replace(/</g, '\\u003c')};
</script>
<script src="/wiki-plugin.js"></script>
<script>window.$docsify.plugins = [window.painelWikiPlugin];</script>
<script src="/vendor/docsify/docsify.min.js"></script>
<script src="/vendor/docsify/plugins/search.min.js"></script>
<script src="/vendor/docsify/plugins/zoom-image.min.js"></script>
</body>
</html>`;
}

function sendText(res, status, body, type) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

function handleWiki(req, res, url) {
  const m = url.pathname.match(/^\/wiki\/(\d+)(\/.*)?$/);
  if (!m) return send(res, 404, 'não encontrado');
  const src = q.sourceById.get(Number(m[1]));
  if (!src) return send(res, 404, 'fonte de documentação não encontrada');
  if (!m[2]) { res.writeHead(302, { Location: `/wiki/${src.id}/` }); return res.end(); }
  let rest;
  try { rest = decodeURIComponent(m[2]).replace(/^\/+/, ''); } catch { return send(res, 400, 'caminho inválido'); }

  if (rest === '' || rest === 'index.html') return sendText(res, 200, wikiIndexHtml(src), 'text/html; charset=utf-8');
  if (rest === '_sidebar.md' || rest.endsWith('/_sidebar.md')) return sendText(res, 200, wikiSidebar(src), 'text/markdown; charset=utf-8');

  const abs = path.resolve(src.path, rest);
  if (!(abs === src.path || abs.startsWith(src.path + '/')) || !insideDocsRoot(abs)) return send(res, 403, 'fora da fonte');

  // Visualização de arquivos que não são .md (vídeo, PDF, JSON, imagem…)
  if (/\.view\.md$/i.test(rest)) {
    const base = abs.replace(/\.view\.md$/i, '');
    if (isMd(base) || !matchesRules(src, base)) return send(res, 404, 'não encontrado');
    const page = wikiViewer(src, base);
    return page ? sendText(res, 200, page, 'text/markdown; charset=utf-8') : send(res, 404, 'não encontrado');
  }
  // Sem página inicial gerada: usa o README.md real da pasta, se houver; senão só um aviso discreto
  if (rest.toLowerCase() === 'readme.md' && !(fs.existsSync(abs) && matchesRules(src, abs))) {
    return sendText(res, 200, '<p class="wiki-hint">Escolha um documento na lateral.</p>\n', 'text/markdown; charset=utf-8');
  }
  if (!matchesRules(src, abs)) return send(res, 404, 'não encontrado');
  if (isMd(abs)) {
    let text;
    try { text = fs.readFileSync(abs, 'utf8'); } catch { return send(res, 404, 'não encontrado'); }
    return sendText(res, 200, wikiTransform(text, src), 'text/markdown; charset=utf-8');
  }
  return serveFile(res, '/', abs, 'no-cache', true);
}

function fileAllowed(abs) {
  if (!insideDocsRoot(abs)) return false;
  if (!DOC_ALLOWED.includes(path.extname(abs).slice(1).toLowerCase())) return false;
  return q.sources.all().some((src) => matchesRules(src, abs));
}

/* ------------------------------------------------------------------ */
/* Verificação de disponibilidade dos links                            */
/* ------------------------------------------------------------------ */
const healthCache = new Map(); // url -> { ok, code, ms, at }
// Dentro do container, "localhost" é o próprio container: esses endereços são verificados pela página, no PC do usuário
const isLocalUrl = (u) => /^https?:\/\/(localhost|127(\.\d+){3}|\[::1\]|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(u);
async function checkUrl(url, fresh = false) {
  const cached = healthCache.get(url);
  if (!fresh && cached && Date.now() - cached.at < 60_000) return cached;
  const started = Date.now();
  let result;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(url, { method: 'GET', redirect: 'follow', signal: ctrl.signal, headers: { 'User-Agent': 'vinco/1.0' } });
    clearTimeout(t);
    res.body?.cancel?.().catch(() => {});
    result = { ok: res.status < 500, code: res.status, ms: Date.now() - started };
  } catch (e) {
    result = { ok: false, code: 0, ms: Date.now() - started, error: e.name === 'AbortError' ? 'timeout' : 'offline' };
  }
  result.at = Date.now();
  healthCache.set(url, result);
  return result;
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.map': 'application/json', '.gif': 'image/gif', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8', '.markdown': 'text/plain; charset=utf-8',
  '.yml': 'text/plain; charset=utf-8', '.yaml': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.log': 'text/plain; charset=utf-8', '.xml': 'text/plain; charset=utf-8',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.zip': 'application/zip',
  '.woff2': 'font/woff2',
};

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  const payload = isObj ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

function readJson(req, max = 1e6) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > max) { req.destroy(); reject(new Error('payload grande demais')); }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('JSON inválido')); }
    });
    req.on('error', reject);
  });
}

function serveFile(res, root, relPath, cache = 'no-cache', sandbox = false, csp = '') {
  const target = path.resolve(root, '.' + path.posix.normalize('/' + relPath));
  if (!target.startsWith(path.resolve(root))) return send(res, 403, 'proibido');
  fs.stat(target, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'não encontrado');
    const headers = {
      'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': cache,
      'Accept-Ranges': 'bytes',
      'X-Content-Type-Options': 'nosniff',
      // Arquivos do usuário em HTML/SVG rodam isolados, sem acesso à API do painel
      ...(sandbox && /\.(html?|svg)$/i.test(target) ? { 'Content-Security-Policy': 'sandbox allow-popups' } : {}),
      ...(csp && /\.(html?|svg)$/i.test(target) ? { 'Content-Security-Policy': csp } : {}),
      // Fontes: as páginas de plugin rodam isoladas (origem própria) e precisam desta permissão para usar as fontes do Vinco
      ...(/\.woff2$/i.test(target) ? { 'Access-Control-Allow-Origin': '*' } : {}),
    };
    // Pedido parcial (o player de vídeo/áudio usa para avançar e voltar)
    const range = /^bytes=(\d*)-(\d*)$/.exec(res.req?.headers.range || '');
    if (range && st.size > 0) {
      let start = range[1] === '' ? st.size - Number(range[2]) : Number(range[1]);
      let end = range[1] !== '' && range[2] !== '' ? Number(range[2]) : st.size - 1;
      start = Math.max(0, start);
      end = Math.min(end, st.size - 1);
      if (start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      return fs.createReadStream(target, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    fs.createReadStream(target).pipe(res);
  });
}

const str = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const LINK_TYPES = new Set(['url', 'doc', 'docker', 'file']);

function validLink(b) {
  const name = str(b.name, 120);
  const url = str(b.url, 2000);
  const category_id = Number(b.category_id);
  if (!name || !url || !category_id) throw new Error('Nome, URL e categoria são obrigatórios');
  if (/^\s*javascript:/i.test(url)) throw new Error('URL inválida');
  if (!q.catById.get(category_id)) throw new Error('Categoria não existe');
  return {
    category_id, name, url,
    type: LINK_TYPES.has(b.type) ? b.type : 'url',
    description: str(b.description, 300),
    pinned: b.pinned ? 1 : 0,
    group_name: str(b.group_name, 60),
    group_label: str(b.group_label, 40),
  };
}

// Links que andam juntos: o próprio link ou, se ele estiver num grupo, todos do grupo na mesma categoria
function linkUnit(l) {
  return l.group_name ? q.groupMembers.all(l.category_id, l.group_name) : [l];
}

// Favorito vale para o grupo inteiro. Quem entra nos favoritos vai para o fim da lista
function setPinned(l, pinned) {
  const unit = linkUnit(l);
  const already = unit.find((x) => x.pinned && x.id !== l.id);
  const pos = pinned ? (already?.fav_position ?? (l.pinned ? l.fav_position : q.maxFav.get().n)) : 0;
  unit.forEach((x) => q.setPinned.run(pinned ? 1 : 0, pos, x.id));
}

function validCat(b) {
  const name = str(b.name, 60);
  if (!name) throw new Error('Nome é obrigatório');
  return { name, icon: str(b.icon, 30) || 'folder', color: str(b.color, 20) || 'coral' };
}

/* ------------------------------------------------------------------ */
/* Cópia da configuração (.vinco = YAML)                               */
/* ------------------------------------------------------------------ */
// YAML escrito e lido aqui mesmo, sem biblioteca. O Vinco grava um subconjunto simples (mapas, listas e
// textos entre aspas) e a leitura aceita também o que alguém editar à mão: textos sem aspas, comentários, [].
const yamlScalar = (v) => (typeof v === 'boolean' || typeof v === 'number' ? String(v) : JSON.stringify(v == null ? '' : String(v)));

function yamlLines(obj, indent = 0) {
  const pad = ' '.repeat(indent);
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    if (Array.isArray(v)) {
      if (!v.length) { out.push(`${pad}${k}: []`); continue; }
      out.push(`${pad}${k}:`);
      for (const item of v) {
        if (item && typeof item === 'object') {
          const sub = yamlLines(item, indent + 4);
          sub[0] = `${pad}  - ${sub[0].trimStart()}`;
          out.push(...sub);
        } else out.push(`${pad}  - ${yamlScalar(item)}`);
      }
    } else if (v && typeof v === 'object') {
      out.push(`${pad}${k}:`, ...yamlLines(v, indent + 2));
    } else out.push(`${pad}${k}: ${yamlScalar(v)}`);
  }
  return out;
}

function parseYaml(text) {
  const L = [];
  String(text).replace(/^﻿/, '').split(/\r?\n/).forEach((raw, n) => {
    const t = raw.replace(/\t/g, '  ');
    if (!t.trim() || t.trim().startsWith('#')) return;
    L.push({ ind: t.match(/^ */)[0].length, text: t.trim(), n: n + 1 });
  });
  let i = 0;
  const isItem = (t) => t === '-' || t.startsWith('- ');
  const keyRe = /^("(?:[^"\\]|\\.)*"|[^\s"'#-][^:#]*?|-[^\s][^:#]*?)\s*:(?:\s+(.*))?$/;
  const scalar = (raw) => {
    let v = raw.trim();
    const dq = v.match(/^"((?:[^"\\]|\\.)*)"/);
    if (dq) return JSON.parse(dq[0]);
    const sq = v.match(/^'((?:[^']|'')*)'/);
    if (sq) return sq[1].replace(/''/g, "'");
    v = v.replace(/\s+#.*$/, '');
    if (v === '[]') return [];
    if (v === '{}') return {};
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (v === '' || v === 'null' || v === '~') return '';
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v;
  };
  const node = (ind) => {
    const ln = L[i];
    if (!ln || ln.ind < ind) return '';
    return isItem(ln.text) ? list(ln.ind) : map(ln.ind);
  };
  const list = (ind) => {
    const arr = [];
    while (i < L.length && L[i].ind === ind && isItem(L[i].text)) {
      const rest = L[i].text.slice(1).trim();
      if (!rest) { i++; arr.push(node(ind + 1)); continue; }
      if (keyRe.test(rest)) {
        // "- chave: valor": o item é um mapa que começa na mesma linha do traço
        L[i] = { ...L[i], ind: ind + (L[i].text.length - rest.length), text: rest };
        arr.push(map(L[i].ind));
      } else { arr.push(scalar(rest)); i++; }
    }
    return arr;
  };
  const map = (ind) => {
    const obj = {};
    while (i < L.length && L[i].ind === ind && !isItem(L[i].text)) {
      const m = L[i].text.match(keyRe);
      if (!m) throw new Error(`linha ${L[i].n}: esperava "chave: valor"`);
      const key = m[1].startsWith('"') ? JSON.parse(m[1]) : m[1].trim();
      i++;
      if (m[2] === undefined || m[2].trim() === '' || m[2].trim().startsWith('#')) {
        const nx = L[i];
        obj[key] = nx && (nx.ind > ind || (nx.ind === ind && isItem(nx.text))) ? node(nx.ind) : '';
      } else obj[key] = scalar(m[2]);
    }
    if (i < L.length && L[i].ind > ind) throw new Error(`linha ${L[i].n}: recuo inesperado`);
    return obj;
  };
  if (!L.length) return {};
  return map(L[0].ind);
}

function buildBackup(prefs = {}) {
  const links = q.links.all();
  return {
    vinco: 1,
    exported_at: new Date().toISOString(),
    preferences: { theme: prefs.theme || '', filter: prefs.filter || '' },
    categories: q.categories.all().map((c) => ({
      name: c.name, icon: c.icon, color: c.color,
      links: links.filter((l) => l.category_id === c.id).map((l) => ({
        name: l.name, url: l.url, type: l.type, description: l.description,
        favorite: !!l.pinned, favorite_order: l.pinned ? l.fav_position : 0, group: l.group_name, group_label: l.group_label,
      })),
    })),
    projects: q.projects.all().map((p) => ({ name: p.name, path: p.path, file: p.file, description: p.description })),
    service_names: q.serviceNames.all().map((x) => ({ key: x.key, name: x.name })),
    doc_sources: q.sources.all().map((x) => ({
      name: x.name, path: x.path, extensions: x.extensions, recursive: !!x.recursive,
      max_depth: x.max_depth, exclude: x.exclude, sort: x.sort, show: x.show,
    })),
    plugins: listPlugins().map((x) => (Object.keys(x.settings).length ? { id: x.id, enabled: x.enabled, settings: x.settings } : { id: x.id, enabled: x.enabled })),
    // Dados dos plugins (notas, tarefas…). Cada item vai como texto JSON
    plugin_data: db.prepare('SELECT * FROM plugin_data ORDER BY plugin, collection, position').all()
      .map((r) => ({ plugin: r.plugin, collection: r.collection, id: r.id, position: r.position, data: r.data })),
  };
}

const backupText = (prefs) => `# Vinco · cópia da configuração
# Restaure em Configurações > Salvar e restaurar. Projetos e pastas de documentação
# guardam o caminho completo: em outra máquina, só funcionam se o caminho existir lá.
${yamlLines(buildBackup(prefs)).join('\n')}
`;

// Lê e valida um .vinco. Nada é gravado aqui
function readBackup(text) {
  let data;
  try { data = parseYaml(text); } catch (e) { throw new Error(`Arquivo inválido (${e.message})`); }
  if (!data || typeof data !== 'object' || data.vinco === undefined) throw new Error('Este arquivo não é uma cópia do Vinco (.vinco)');
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const categories = arr(data.categories).filter((c) => str(c.name, 60)).map((c) => ({
    name: str(c.name, 60), icon: str(c.icon, 30) || 'folder', color: str(c.color, 20) || 'coral',
    links: arr(c.links).filter((l) => str(l.name, 120) && str(l.url, 2000) && !/^\s*javascript:/i.test(String(l.url))).map((l) => ({
      name: str(l.name, 120), url: str(l.url, 2000), type: LINK_TYPES.has(l.type) ? l.type : 'url',
      description: str(l.description, 300), pinned: l.favorite === true ? 1 : 0,
      fav: Number.isFinite(Number(l.favorite_order)) ? Number(l.favorite_order) : 0,
      group: str(l.group, 60), label: str(l.group_label, 40),
    })),
  }));
  const projects = arr(data.projects).filter((p) => str(p.path, 1000).startsWith('/')).map((p) => {
    const dir = str(p.path, 1000).replace(/\/+$/, '');
    return { name: str(p.name, 80) || path.basename(dir), path: dir, file: str(p.file, 1000) || 'docker-compose.yml', description: str(p.description, 200), exists: fs.existsSync(dir) };
  });
  const services = arr(data.service_names).filter((x) => str(x.key, 200) && str(x.name, 80)).map((x) => ({ key: str(x.key, 200), name: str(x.name, 80) }));
  const sources = arr(data.doc_sources).filter((x) => str(x.path, 1000)).map((x) => {
    const raw = str(x.path, 1000).replace(/\/+$/, '');
    const abs = insideDocsRoot(raw);
    return { name: str(x.name, 80) || path.basename(raw), path: abs || raw, allowed: !!abs, exists: !!abs && fs.existsSync(abs), ...normalizeRules(x) };
  });
  const theme = ['light', 'dark'].includes(data.preferences?.theme) ? data.preferences.theme : '';
  // Plugins: só os que existem nesta instalação; configurações só com valores simples
  const known = new Set(listPlugins().map((x) => x.id));
  const plugins = arr(data.plugins).filter((x) => known.has(x.id)).map((x) => ({
    id: x.id, enabled: x.enabled === true,
    settings: Object.fromEntries(Object.entries(x.settings && typeof x.settings === 'object' ? x.settings : {})
      .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, typeof v === 'string' ? str(v, 500) : v])),
  }));
  const pluginData = arr(data.plugin_data).filter((x) => /^[a-z0-9-]+$/.test(x.plugin || '') && /^[\w-]{1,40}$/.test(x.collection || '') && /^[\w-]{1,64}$/.test(String(x.id ?? ''))
    && typeof x.data === 'string' && x.data.length <= PD_MAX_ITEM && (() => { try { JSON.parse(x.data); return true; } catch { return false; } })())
    .map((x) => ({ plugin: x.plugin, collection: x.collection, id: String(x.id), position: Number(x.position) || 0, data: x.data }));
  return { categories, projects, services, sources, plugins, pluginData, prefs: { theme, filter: str(data.preferences?.filter, 40) }, exported_at: str(data.exported_at, 40) };
}

function backupSummary(b) {
  return {
    exported_at: b.exported_at,
    categories: b.categories.length,
    links: b.categories.reduce((n, c) => n + c.links.length, 0),
    projects: b.projects.length,
    service_names: b.services.length,
    doc_sources: b.sources.filter((x) => x.allowed).length,
    plugins: b.plugins.filter((x) => x.enabled).map((x) => x.id),
    plugin_data: b.pluginData.length,
    prefs: b.prefs,
    // Caminhos que não existem nesta máquina: são importados, mas não vão funcionar aqui
    missing: [...b.projects.filter((p) => !p.exists).map((p) => p.path), ...b.sources.filter((x) => x.allowed && !x.exists).map((x) => x.path)],
    // Pastas de documentação fora do DOCS_ROOT desta máquina: não são importadas (o painel só serve arquivos de dentro dele)
    ignored: b.sources.filter((x) => !x.allowed).map((x) => x.path),
  };
}

function restoreBackup(b, mode) {
  const replace = mode === 'replace';
  const insLink = db.prepare(`INSERT INTO links (category_id, name, url, type, description, pinned, fav_position, group_name, group_label, position)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const added = { categories: 0, links: 0, projects: 0, service_names: 0, doc_sources: 0 };
  db.exec('BEGIN');
  try {
    if (replace) {
      db.exec('DELETE FROM links; DELETE FROM categories; DELETE FROM projects; DELETE FROM service_names; DELETE FROM doc_sources;');
      scanCache.clear();
    }
    const cats = new Map(q.categories.all().map((c) => [c.name.toLowerCase(), c]));
    const favBase = replace ? 0 : q.maxFav.get().n;
    for (const c of b.categories) {
      let cat = cats.get(c.name.toLowerCase());
      if (!cat) {
        cat = q.catById.get(q.insCat.run(c.name, c.icon, c.color).lastInsertRowid);
        cats.set(c.name.toLowerCase(), cat);
        added.categories++;
      }
      const existing = q.links.all().filter((l) => l.category_id === cat.id);
      const urls = new Set(existing.map((l) => l.url));
      let pos = existing.reduce((n, l) => Math.max(n, l.position + 1), 0);
      for (const l of c.links) {
        if (urls.has(l.url)) continue; // mesclando: o link já está nesta categoria
        urls.add(l.url);
        insLink.run(cat.id, l.name, l.url, l.type, l.description, l.pinned, l.pinned ? favBase + l.fav : 0, l.group, l.label, pos++);
        added.links++;
      }
    }
    for (const p of b.projects) {
      if (q.projectByPath.get(p.path)) continue;
      q.insProject.run(p.name, p.path, p.file, p.description);
      added.projects++;
    }
    const insName = db.prepare('INSERT OR IGNORE INTO service_names (key, name) VALUES (?, ?)');
    for (const x of b.services) added.service_names += Number(insName.run(x.key, x.name).changes);
    for (const x of b.sources) {
      if (!x.allowed || db.prepare('SELECT 1 FROM doc_sources WHERE path = ?').get(x.path)) continue;
      q.insSource.run(x.name, x.path, x.extensions, x.recursive, x.max_depth, x.exclude, x.sort, x.show);
      added.doc_sources++;
    }
    // Substituindo: os plugins ficam como no arquivo. Mesclando: só os que ainda não foram configurados aqui
    const setPlugin = db.prepare(`INSERT INTO plugins (id, enabled, settings) VALUES (?, ?, ?)
      ON CONFLICT(id) DO ${replace ? 'UPDATE SET enabled = excluded.enabled, settings = excluded.settings' : 'NOTHING'}`);
    for (const x of b.plugins) setPlugin.run(x.id, x.enabled ? 1 : 0, JSON.stringify(x.settings));
    if (replace) db.exec('DELETE FROM plugin_data');
    const insPd = db.prepare('INSERT OR IGNORE INTO plugin_data (plugin, collection, id, data, position) VALUES (?, ?, ?, ?, ?)');
    for (const x of b.pluginData) insPd.run(x.plugin, x.collection, x.id, x.data, x.position);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return added;
}

// Pedidos de alteração só valem quando vêm do próprio painel. Bloqueia sites abertos no navegador
// (e páginas de plugin isoladas) que tentem mandar pedidos "escondidos" para o Vinco.
// Programas que não são navegador (como a extensão do GNOME) não mandam esses cabeçalhos e continuam funcionando.
function crossSite(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host !== req.headers.host; } catch { return true; }
}

async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  let mm;
  if (m !== 'GET' && m !== 'HEAD' && crossSite(req)) return send(res, 403, { error: 'Pedido de outro site bloqueado' });

  if (p === '/api/state' && m === 'GET') {
    return send(res, 200, {
      categories: q.categories.all(),
      links: q.links.all(),
      host: HOST_LABEL,
      docsRoot: DOCS_ROOT,
    });
  }

  if (p === '/api/categories' && m === 'POST') {
    const c = validCat(await readJson(req));
    const id = q.insCat.run(c.name, c.icon, c.color).lastInsertRowid;
    return send(res, 201, q.catById.get(id));
  }
  if (p === '/api/categories/order' && m === 'PUT') {
    const { ids } = await readJson(req);
    db.exec('BEGIN');
    (ids || []).forEach((id, i) => q.posCat.run(i, Number(id)));
    db.exec('COMMIT');
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/categories\/(\d+)$/))) {
    const id = Number(mm[1]);
    if (m === 'PUT') {
      const c = validCat(await readJson(req));
      q.updCat.run(c.name, c.icon, c.color, id);
      return send(res, 200, q.catById.get(id));
    }
    if (m === 'DELETE') { q.delCat.run(id); return send(res, 200, { ok: true }); }
  }

  if (p === '/api/links' && m === 'POST') {
    const l = validLink(await readJson(req));
    const id = q.insLink.run(l.category_id, l.name, l.url, l.type, l.description, 0, l.group_name, l.group_label, l.category_id).lastInsertRowid;
    const link = q.linkById.get(id);
    // Entrando num grupo que já é favorito, vira favorito junto
    const groupPinned = l.group_name && q.groupMembers.all(l.category_id, l.group_name).some((x) => x.pinned);
    setPinned(link, l.pinned || groupPinned);
    return send(res, 201, q.linkById.get(id));
  }
  if (p === '/api/links/order' && m === 'PUT') {
    const { ids } = await readJson(req);
    db.exec('BEGIN');
    (ids || []).forEach((id, i) => q.posLink.run(i, Number(id)));
    db.exec('COMMIT');
    return send(res, 200, { ok: true });
  }
  if (p === '/api/plugins' && m === 'GET') return send(res, 200, { plugins: listPlugins() });
  if (p === '/api/plugins/install' && m === 'POST') {
    const { zip } = await readJson(req, 8e6);
    const buf = Buffer.from(String(zip || ''), 'base64');
    if (buf.length < 22) return send(res, 400, { error: 'Arquivo vazio ou inválido' });
    const m2 = installPluginZip(buf);
    return send(res, 201, listPlugins().find((x) => x.id === m2.id));
  }
  if ((mm = p.match(/^\/api\/plugins\/([a-z0-9-]+)$/)) && m === 'DELETE') {
    const plugin = listPlugins().find((x) => x.id === mm[1]);
    if (!plugin) return send(res, 404, { error: 'Plugin não encontrado' });
    if (plugin.builtin) return send(res, 400, { error: 'Plugins que vêm com o Vinco não podem ser removidos: desligue-o' });
    fs.rmSync(path.join(INSTALLED_PLUGINS_DIR, plugin.id), { recursive: true, force: true });
    db.prepare('DELETE FROM plugin_data WHERE plugin = ?').run(plugin.id);
    db.prepare('DELETE FROM plugins WHERE id = ?').run(plugin.id);
    return send(res, 200, { ok: true });
  }

  // Cofre: dados de cada plugin, por coleção. Só para plugins ligados que têm página
  if ((mm = p.match(/^\/api\/plugin-data\/([a-z0-9-]+)\/([\w-]{1,40})(?:\/([\w-]{1,64}))?$/))) {
    const plugin = pluginOn(mm[1]);
    if (!plugin?.page) return send(res, 403, { error: 'Plugin desligado' });
    const [, pid, col, id] = mm;
    if (!id && m === 'GET') {
      return send(res, 200, { items: q.pdList.all(pid, col).map((r) => { let data = null; try { data = JSON.parse(r.data); } catch { /* item corrompido */ } return { id: r.id, data, position: r.position, updated_at: r.updated_at }; }) });
    }
    if (!id && m === 'PUT') {
      const { order } = await readJson(req);
      db.exec('BEGIN');
      (Array.isArray(order) ? order : []).slice(0, PD_MAX_ITEMS).forEach((x, i) => q.pdPos.run(i, pid, col, String(x)));
      db.exec('COMMIT');
      return send(res, 200, { ok: true });
    }
    if (id && m === 'PUT') {
      const { data } = await readJson(req, PD_MAX_ITEM + 1000);
      const json = JSON.stringify(data ?? null);
      if (json.length > PD_MAX_ITEM) return send(res, 413, { error: 'Item grande demais (máximo 100 KB)' });
      const exists = q.pdList.all(pid, col).some((r) => r.id === id);
      if (!exists && q.pdTotal.get(pid).n >= PD_MAX_ITEMS) return send(res, 413, { error: 'O plugin chegou ao limite de itens' });
      q.pdPut.run(pid, col, id, json, pid, col);
      return send(res, 200, { id, data });
    }
    if (id && m === 'DELETE') { q.pdDel.run(pid, col, id); return send(res, 200, { ok: true }); }
  }
  if ((mm = p.match(/^\/api\/plugins\/([a-z0-9-]+)$/)) && m === 'PUT') {
    const plugin = listPlugins().find((x) => x.id === mm[1]);
    if (!plugin) return send(res, 404, { error: 'Plugin não encontrado' });
    const b = await readJson(req);
    const enabled = 'enabled' in b ? (b.enabled ? 1 : 0) : (plugin.enabled ? 1 : 0);
    // Só guarda as chaves que o plugin declara (com valores simples)
    const settings = { ...plugin.settings };
    if (b.settings && typeof b.settings === 'object') {
      for (const k of Object.keys(plugin.defaults)) {
        const v = b.settings[k];
        if (v !== undefined && ['string', 'number', 'boolean'].includes(typeof v)) settings[k] = typeof v === 'string' ? str(v, 500) : v;
      }
    }
    db.prepare('INSERT INTO plugins (id, enabled, settings) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, settings = excluded.settings')
      .run(plugin.id, enabled, JSON.stringify(settings));
    return send(res, 200, listPlugins().find((x) => x.id === plugin.id));
  }

  if (p === '/api/update/status' && m === 'GET') {
    const plug = updatePlugin();
    if (!plug) return send(res, 403, { error: 'Ligue o plugin Vinco Atualização' });
    return send(res, 200, await updateStatus(str(plug.settings.branch, 100) || 'main', url.searchParams.has('check')));
  }
  if (p === '/api/update/run' && m === 'POST') {
    const plug = updatePlugin();
    if (!plug) return send(res, 403, { error: 'Ligue o plugin Vinco Atualização' });
    if (!DOCKER_CONTROL) return send(res, 403, { error: 'O controle do Docker está desligado (DOCKER_CONTROL=false)' });
    const branch = str(plug.settings.branch, 100) || 'main';
    const st = await updateStatus(branch, true);
    if (!st.repo) return send(res, 409, { error: 'O Vinco não foi instalado com git: atualize rodando o instalador de novo' });
    if (st.error) return send(res, 409, { error: st.error });
    if (st.dirty) return send(res, 409, { error: 'Há alterações nos arquivos do Vinco: não vou atualizar para não perdê-las' });
    if (st.ahead) return send(res, 409, { error: 'Esta pasta tem versões que não estão no GitHub: atualize pelo git' });
    if (!st.behind) return send(res, 409, { error: 'O Vinco já está na versão mais nova' });
    const local = st.remote.startsWith('/') ? [st.remote] : [];
    const r = await helperExec({ dir: st.dir, user: st.user, mounts: local, entrypoint: 'sh', args: ['-c', `${GIT_FN}
G fetch --quiet --no-tags "$1" "$2" && G merge --ff-only --quiet FETCH_HEAD`, 'sh', st.remote, branch] });
    if (r.code !== 0) return send(res, 500, { error: `O git pull falhou: ${(r.err || r.out).trim().slice(0, 400)}` });
    // Código novo no disco: reconstrói o Vinco pelo container auxiliar (sobrevive à recriação do painel)
    const { file } = await selfInfo();
    return send(res, 202, { detached: await runHelper(st.dir, file, 'build'), from: st.head?.hash, updated: st.behind, extras: st.extras });
  }

  if (p === '/api/notifications' && m === 'GET') {
    const items = db.prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 100').all().map((n) => ({ ...n, read: !!n.read }));
    return send(res, 200, { items, unread: db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE read = 0').get().n });
  }
  if (p === '/api/notifications/read' && m === 'POST') {
    db.exec('UPDATE notifications SET read = 1 WHERE read = 0');
    return send(res, 200, { ok: true });
  }
  if (p === '/api/notifications' && m === 'DELETE') {
    db.exec('DELETE FROM notifications');
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/notifications\/(\d+)$/)) && m === 'DELETE') {
    db.prepare('DELETE FROM notifications WHERE id = ?').run(Number(mm[1]));
    return send(res, 200, { ok: true });
  }
  // Alerta de um plugin ligado (o painel repassa os pedidos das páginas de plugin)
  if ((mm = p.match(/^\/api\/notifications\/plugin\/([a-z0-9-]+)$/)) && m === 'POST') {
    if (!pluginOn(mm[1])) return send(res, 403, { error: 'Plugin desligado' });
    pluginNotify(mm[1], await readJson(req));
    return send(res, 201, { ok: true });
  }

  if (p === '/api/backup' && m === 'GET') {
    const prefs = { theme: str(url.searchParams.get('theme'), 10), filter: str(url.searchParams.get('filter'), 40) };
    const day = new Date().toISOString().slice(0, 10);
    res.writeHead(200, {
      'Content-Type': 'application/x-yaml; charset=utf-8',
      'Content-Disposition': `attachment; filename="vinco-${day}.vinco"`,
      'Cache-Control': 'no-store',
    });
    return res.end(backupText(prefs));
  }
  if (p === '/api/backup/preview' && m === 'POST') {
    const { text } = await readJson(req);
    return send(res, 200, backupSummary(readBackup(text)));
  }
  if (p === '/api/backup/restore' && m === 'POST') {
    const { text, mode } = await readJson(req);
    if (!['replace', 'merge'].includes(mode)) return send(res, 400, { error: 'Escolha substituir ou mesclar' });
    const b = readBackup(text);
    return send(res, 200, { added: restoreBackup(b, mode), prefs: b.prefs });
  }

  // Organizador: categoria, grupo e ordem de vários links de uma vez (arrastar na árvore)
  if (p === '/api/links/tree' && m === 'PUT') {
    const { items } = await readJson(req);
    const upd = db.prepare('UPDATE links SET category_id = ?, group_name = ?, position = ? WHERE id = ?');
    db.exec('BEGIN');
    try {
      (items || []).forEach((it, i) => {
        const cat = Number(it.category_id);
        if (!q.catById.get(cat)) throw new Error('Categoria não existe');
        upd.run(cat, str(it.group_name, 60), i, Number(it.id));
      });
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return send(res, 200, { ok: true });
  }

  if (p === '/api/links/fav-order' && m === 'PUT') {
    // order: [[ids do item 1], [ids do item 2], …] — um grupo é um item com vários ids
    const { order } = await readJson(req);
    db.exec('BEGIN');
    (order || []).forEach((ids, i) => [].concat(ids).forEach((id) => q.posFav.run(i, Number(id))));
    db.exec('COMMIT');
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/links\/(\d+)$/))) {
    const id = Number(mm[1]);
    if (m === 'PUT') {
      const before = q.linkById.get(id);
      if (!before) return send(res, 404, { error: 'Link não encontrado' });
      const l = validLink(await readJson(req));
      q.updLink.run(l.category_id, l.name, l.url, l.type, l.description, l.group_name, l.group_label, id);
      const after = q.linkById.get(id);
      // Mudou de grupo para um que já existe: segue o favorito do grupo. Senão, o grupo segue o que foi marcado
      const others = after.group_name ? linkUnit(after).filter((x) => x.id !== id) : [];
      const moved = after.group_name.toLowerCase() !== before.group_name.toLowerCase() || after.category_id !== before.category_id;
      setPinned(after, moved && others.length ? others.some((x) => x.pinned) : l.pinned);
      return send(res, 200, q.linkById.get(id));
    }
    if (m === 'PATCH') {
      const b = await readJson(req);
      const l = q.linkById.get(id);
      if (!l) return send(res, 404, { error: 'Link não encontrado' });
      if ('pinned' in b) setPinned(l, !!b.pinned);
      return send(res, 200, q.linkById.get(id));
    }
    if (m === 'DELETE') { q.delLink.run(id); return send(res, 200, { ok: true }); }
  }

  if (p === '/api/docker' && m === 'GET') {
    try { return send(res, 200, await dockerOverview()); }
    catch (e) { return send(res, 200, { available: false, error: e.message, containers: [] }); }
  }
  if ((mm = p.match(/^\/api\/docker\/([a-f0-9]{12,64})\/(start|stop|restart)$/)) && m === 'POST') {
    if (!DOCKER_CONTROL) return send(res, 403, { error: 'Controle de containers desativado (DOCKER_CONTROL=false)' });
    const list = await dockerRequest('GET', '/containers/json?all=1');
    const target = list.find((c) => c.Id.startsWith(mm[1]));
    if (!target) return send(res, 404, { error: 'Container não encontrado' });
    if (selfId && target.Id.startsWith(selfId) && selfMode() !== 'full') return send(res, 400, { error: 'O painel não pode controlar a si mesmo (ative o modo completo no plugin Vinco Docker)' });
    // Ação pedida pelo painel: o sino não avisa dessa mudança
    quietFor(`id:${target.Id.slice(0, 12)}`, 120_000);
    if (target.Labels?.['com.docker.compose.project.working_dir']) quietFor(`dir:${target.Labels['com.docker.compose.project.working_dir']}`, 120_000);
    await dockerRequest('POST', `/containers/${target.Id}/${mm[2]}`, 30000);
    return send(res, 200, { ok: true });
  }

  // Terminal: abre um shell dentro do container e devolve o número da sessão
  if ((mm = p.match(/^\/api\/docker\/([a-f0-9]{12,64})\/terminal$/)) && m === 'POST') {
    const target = await termTarget(mm[1]);
    const b = await readJson(req);
    const cols = Math.min(400, Math.max(20, Number(b.cols) || 80));
    const rows = Math.min(200, Math.max(5, Number(b.rows) || 24));
    const term = await termOpen(target.Id, cols, rows);
    return send(res, 201, { term: term.id, container: target.Id.slice(0, 12), name: (target.Names?.[0] || '').replace(/^\//, '') });
  }
  if ((mm = p.match(/^\/api\/term\/(t\d+)\/stream$/)) && m === 'GET') {
    const term = terms.get(mm[1]);
    if (!term) return send(res, 404, { error: 'Terminal não encontrado' });
    if (term.res) { try { term.res.end(); } catch { /* troca de página */ } }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    term.res = res;
    term.touched = Date.now();
    // Quem chega depois (nova janela) recebe o que já tinha passado na tela
    if (term.buf.length) termSend(term, 'o', Buffer.concat(term.buf).toString('base64'));
    if (term.closed) { termSend(term, 'end', ''); return res.end(); }
    req.on('close', () => { if (term.res === res) term.res = null; term.touched = Date.now(); });
    return undefined;
  }
  if ((mm = p.match(/^\/api\/term\/(t\d+)\/input$/)) && m === 'POST') {
    const term = terms.get(mm[1]);
    if (!term || term.closed) return send(res, 404, { error: 'Terminal encerrado' });
    const b = await readJson(req, 200_000);
    term.touched = Date.now();
    try { term.sock.write(Buffer.from(String(b.data || ''), 'base64')); } catch { return send(res, 400, { error: 'Terminal encerrado' }); }
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/term\/(t\d+)\/resize$/)) && m === 'POST') {
    const term = terms.get(mm[1]);
    if (!term || term.closed) return send(res, 404, { error: 'Terminal encerrado' });
    const b = await readJson(req);
    const cols = Math.min(400, Math.max(20, Number(b.cols) || 80));
    const rows = Math.min(200, Math.max(5, Number(b.rows) || 24));
    await termResize(term, cols, rows).catch(() => {});
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/term\/(t\d+)$/)) && m === 'DELETE') {
    const term = terms.get(mm[1]);
    if (term) { termClose(term); terms.delete(term.id); }
    return send(res, 200, { ok: true });
  }

  // Tirar da lista / trazer de volta (só o painel: não mexe em nada no Docker)
  if (p === '/api/docker/hidden' && m === 'POST') {
    const b = await readJson(req);
    const key = str(b.key, 300);
    if (!/^[pc]:.+/.test(key)) return send(res, 400, { error: 'Item inválido' });
    const list = await dockerRequest('GET', '/containers/json?all=1');
    const mine = list.filter((c) => (key.startsWith('p:')
      ? (c.Labels || {})['com.docker.compose.project'] === key.slice(2)
      : (c.Names?.[0] || '').replace(/^\//, '') === key.slice(2)));
    if (!mine.length) return send(res, 404, { error: 'Não encontrei esse projeto ou container' });
    if (mine.some((c) => c.State === 'running')) return send(res, 400, { error: 'Só dá para tirar da lista o que está parado' });
    q.hide.run(key, Date.now());
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/docker\/hidden\/(.+)$/)) && m === 'DELETE') {
    q.unhide.run(decodeURIComponent(mm[1]));
    return send(res, 200, { ok: true });
  }

  if (p === '/api/projects' && m === 'GET') {
    return send(res, 200, { enabled: composeEnabled(), root: PROJECTS_DIR, projects: q.projects.all() });
  }
  // Árvore da pasta de projetos: o usuário navega e escolhe o arquivo (qualquer .yml/.yaml)
  if (p === '/api/compose/browse' && m === 'GET') {
    if (!composeEnabled()) return send(res, 403, { error: 'Projetos compose desativados (configure PROJECTS_DIR e DOCKER_CONTROL)' });
    return send(res, 200, browseProjects(url.searchParams.get('path')));
  }
  // "Esse arquivo é um compose que presta?" — pergunta para o próprio docker compose, sem subir nada
  if (p === '/api/compose/check' && m === 'POST') {
    if (!composeEnabled()) return send(res, 403, { error: 'Projetos compose desativados (configure PROJECTS_DIR e DOCKER_CONTROL)' });
    const b = await readJson(req);
    const abs = insideProjects(String(b.path || '').trim());
    if (!abs) return send(res, 400, { error: `O caminho precisa estar dentro de ${PROJECTS_DIR}` });
    if (!/\.ya?ml$/i.test(abs)) return send(res, 400, { error: 'Escolha um arquivo .yml ou .yaml' });
    let st;
    try { st = fs.statSync(abs); } catch { return send(res, 404, { error: 'Arquivo não encontrado' }); }
    if (!st.isFile()) return send(res, 400, { error: 'Escolha um arquivo, não uma pasta' });
    const r = await composeCheck(abs);
    const reg = q.projectByPath.get(path.dirname(abs));
    return send(res, 200, { ...r, path: abs, registered: reg ? reg.file : '' });
  }
  if (p === '/api/projects' && m === 'POST') {
    if (!composeEnabled()) return send(res, 403, { error: 'Projetos compose desativados (configure PROJECTS_DIR e DOCKER_CONTROL)' });
    const b = await readJson(req);
    const { dir, file } = resolveCompose(b.path, b.file);
    const jaTem = q.projectByPath.get(dir);
    if (jaTem) {
      return send(res, 409, {
        error: jaTem.file === file ? 'Esse projeto já está cadastrado'
          : `Esta pasta já está no painel com o arquivo "${jaTem.file}". Remova o projeto antes de cadastrar outro arquivo dela.`,
      });
    }
    const name = str(b.name, 80) || path.basename(dir);
    const id = q.insProject.run(name, dir, file, str(b.description, 200)).lastInsertRowid;
    return send(res, 201, q.projectById.get(id));
  }
  if ((mm = p.match(/^\/api\/projects\/(\d+)$/)) && m === 'PUT') {
    const b = await readJson(req);
    const name = str(b.name, 80);
    if (!name) throw new Error('Dê um nome ao projeto');
    q.updProject.run(name, str(b.description, 200), Number(mm[1]));
    return send(res, 200, q.projectById.get(Number(mm[1])));
  }
  // Nomes amigáveis dos containers (nome vazio = volta ao original)
  if (p === '/api/service-names' && m === 'PUT') {
    const { items } = await readJson(req);
    db.exec('BEGIN');
    for (const it of (items || []).slice(0, 200)) {
      const key = str(it.key, 300);
      const name = str(it.name, 80);
      if (!key) continue;
      if (name) q.setServiceName.run(key, name); else q.delServiceName.run(key);
    }
    db.exec('COMMIT');
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/projects\/(\d+)$/)) && m === 'DELETE') {
    q.delProject.run(Number(mm[1]));
    return send(res, 200, { ok: true });
  }
  // Executa uma ação do compose numa pasta (cadastrada ou detectada pelos labels dos containers)
  if (p === '/api/compose/run' && m === 'POST') {
    if (!composeEnabled()) return send(res, 403, { error: 'Projetos compose desativados (configure PROJECTS_DIR e DOCKER_CONTROL)' });
    const b = await readJson(req);
    if (!COMPOSE_ACTIONS[b.action]) return send(res, 400, { error: 'Ação inválida' });
    const reg = q.projectByPath.get(path.resolve(String(b.path || '')));
    const { dir, file } = resolveCompose(b.path, reg?.file || b.file);
    if (dir === (await getSelfWorkdir()) && b.action !== 'logs') {
      if (selfMode() !== 'full') return send(res, 400, { error: 'O painel não pode controlar o próprio projeto (ative o modo completo no plugin Vinco Docker)' });
      return send(res, 202, { detached: await runHelper(dir, file, b.action) });
    }
    const running = [...jobs.values()].find((j) => j.dir === dir && j.status === 'running' && j.action !== 'logs');
    if (running && b.action !== 'logs') return send(res, 409, { error: 'Já existe uma ação rodando nesse projeto', job: running.id });
    const job = startJob(dir, file, b.action, reg?.name || path.basename(dir));
    return send(res, 202, { job: job.id });
  }
  if ((mm = p.match(/^\/api\/jobs\/(\d+)$/)) && m === 'GET') {
    const job = jobs.get(mm[1]);
    if (!job) return send(res, 404, { error: 'Tarefa não encontrada' });
    return send(res, 200, job);
  }

  if (p === '/api/docsources' && m === 'GET') {
    return send(res, 200, { root: DOCS_ROOT, allowed: DOC_ALLOWED, sources: q.sources.all() });
  }
  if (p === '/api/docsources/files' && m === 'GET') {
    const fresh = url.searchParams.has('fresh');
    const result = {};
    for (const src of q.sources.all()) result[src.id] = scanCached(src, fresh);
    return send(res, 200, result);
  }
  if (p === '/api/docsources/preview' && m === 'POST') {
    const src = { id: 0, ...validSource(await readJson(req)) };
    const r = scanSource(src);
    return send(res, 200, { count: r.files.length, truncated: r.truncated, sample: r.files.slice(0, 12).map((f) => f.rel) });
  }
  if (p === '/api/docsources' && m === 'POST') {
    const v = validSource(await readJson(req));
    if (db.prepare('SELECT 1 FROM doc_sources WHERE path = ?').get(v.path)) return send(res, 409, { error: 'Esse caminho já está cadastrado' });
    const id = q.insSource.run(v.name, v.path, v.extensions, v.recursive, v.max_depth, v.exclude, v.sort, v.show).lastInsertRowid;
    return send(res, 201, q.sourceById.get(id));
  }
  if ((mm = p.match(/^\/api\/docsources\/(\d+)$/))) {
    const id = Number(mm[1]);
    if (m === 'PUT') {
      const v = validSource(await readJson(req));
      q.updSource.run(v.name, v.path, v.extensions, v.recursive, v.max_depth, v.exclude, v.sort, v.show, id);
      scanCache.delete(id);
      return send(res, 200, q.sourceById.get(id));
    }
    if (m === 'DELETE') { q.delSource.run(id); scanCache.delete(id); return send(res, 200, { ok: true }); }
  }
  // Navegador de pastas (só dentro de DOCS_ROOT, sem itens ocultos)
  if (p === '/api/fs/dirs' && m === 'GET') {
    const abs = insideDocsRoot(url.searchParams.get('path') || DOCS_ROOT);
    if (!abs) return send(res, 400, { error: `Fora de ${DOCS_ROOT}` });
    let entries;
    try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return send(res, 404, { error: 'Pasta não encontrada' }); }
    const dirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => ({ name: e.name, path: path.join(abs, e.name) }))
      .sort((x, y) => x.name.localeCompare(y.name, 'pt-BR'));
    const files = entries.filter((e) => e.isFile() && !e.name.startsWith('.') && DOC_ALLOWED.includes(path.extname(e.name).slice(1).toLowerCase())).length;
    return send(res, 200, { root: DOCS_ROOT, path: abs, parent: abs === DOCS_ROOT ? null : path.dirname(abs), dirs, files });
  }

  // Checa só as URLs cadastradas (evita usar o servidor como proxy arbitrário)
  if (p === '/api/health' && m === 'GET') {
    // Verificar de novo um link só, sem cache
    const one = url.searchParams.get('url');
    if (one) {
      if (!/^https?:\/\//i.test(one) || isLocalUrl(one) || !q.links.all().some((l) => l.url === one)) return send(res, 400, { error: 'Endereço não verificável' });
      return send(res, 200, { [one]: await checkUrl(one, true) });
    }
    const unique = [...new Set(q.links.all().map((l) => l.url).filter((u) => /^https?:\/\//i.test(u) && !isLocalUrl(u)))].slice(0, 150);
    const results = await Promise.all(unique.map(async (u) => [u, await checkUrl(u)]));
    return send(res, 200, Object.fromEntries(results));
  }

  return send(res, 404, { error: 'rota não encontrada' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/files/')) {
      const abs = path.resolve(decodeURIComponent(url.pathname.slice(6)));
      if (!fileAllowed(abs)) return send(res, 403, 'arquivo fora das fontes cadastradas');
      return serveFile(res, '/', abs, 'no-cache', true);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'método não permitido');
    if (url.pathname.startsWith('/wiki/')) return handleWiki(req, res, url);
    const pm = url.pathname.match(/^\/plugins\/([a-z0-9-]+)\/(.+)$/);
    if (pm) {
      const plugin = listPlugins().find((x) => x.id === pm[1]);
      if (!plugin) return send(res, 404, 'plugin não encontrado');
      return serveFile(res, pluginDir(plugin), decodeURIComponent(pm[2]), 'no-cache', false, 'sandbox allow-scripts allow-forms');
    }
    if (url.pathname.startsWith('/vendor/')) return serveFile(res, VENDOR_DIR, decodeURIComponent(url.pathname.slice(8)), 'public, max-age=86400');
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    return serveFile(res, PUBLIC_DIR, rel);
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* sem transação aberta */ }
    return send(res, e.status || 400, { error: e.message });
  }
});

/* ------------------------------------------------------------------ */
/* Central de notificações (o sino)                                    */
/* ------------------------------------------------------------------ */
// O servidor vigia sozinho, mesmo com o painel fechado, e guarda os alertas no banco.
// Só mudanças que o usuário não pediu viram alerta: o que ele faz pelo painel fica em silêncio.
db.exec(`CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL,                       -- err | warn | ok | info
  title TEXT NOT NULL,
  text TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',           -- para onde o clique leva: docker | docs | link:ID | plugin:ID
  source TEXT NOT NULL DEFAULT 'vinco',      -- vinco ou o id do plugin
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
)`);
db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
const kvGet = (k, fallback) => {
  try { const r = db.prepare('SELECT value FROM kv WHERE key = ?').get(k); return r ? JSON.parse(r.value) : fallback; } catch { return fallback; }
};
const kvSet = (k, v) => db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));

const LEVELS = new Set(['err', 'warn', 'ok', 'info']);
function notify({ level = 'info', title, text = '', target = '', source = 'vinco' }) {
  db.prepare('INSERT INTO notifications (level, title, text, target, source) VALUES (?, ?, ?, ?, ?)')
    .run(LEVELS.has(level) ? level : 'info', str(title, 160), str(text, 400), str(target, 300), str(source, 60));
  db.exec('DELETE FROM notifications WHERE id NOT IN (SELECT id FROM notifications ORDER BY id DESC LIMIT 300)');
}

// Silêncio depois das ações feitas pelo painel (chaves: "id:<container>" e "dir:<pasta do projeto>")
const quiet = new Map();
function quietFor(key, ms) { quiet.set(key, Math.max(quiet.get(key) || 0, Date.now() + ms)); }
const isQuiet = (...keys) => keys.some((k) => k && (quiet.get(k) || 0) > Date.now());

// Nos primeiros minutos o Vinco só observa: ao ligar o PC, os containers sobem aos poucos
const STARTED = Date.now();
const GRACE_MS = Number(process.env.VINCO_NOTIFY_GRACE_MS || 120_000);
const warm = () => Date.now() - STARTED > GRACE_MS;
const mon = { docker: null, links: new Map(), sources: new Map(), busyLinks: false, busyUpdate: false, lastUpdate: 0 };

const cLabel = (c) => c.alias || (c.project && c.service ? c.service : c.name);
const pLabel = (c) => c.projectLabel || q.projects.all().find((p) => p.path === c.workdir)?.name || c.project;

async function watchDocker() {
  if (!warm()) return;
  let d;
  try { d = await dockerOverview(); } catch { return; }
  if (!d.available) return;
  const now = new Map(d.containers.filter((c) => !c.self).map((c) => [c.id, c]));
  const running = new Set([...now.values()].filter((c) => c.project && c.state === 'running').map((c) => c.project));

  // Projetos novos: o primeiro uso do Vinco só aprende quais já existem
  const stored = kvGet('known_projects', null);
  const known = new Set(stored || []);
  for (const proj of running) {
    if (known.has(proj)) continue;
    known.add(proj);
    if (stored === null) continue;
    const sample = [...now.values()].find((c) => c.project === proj);
    if (isQuiet(sample && `dir:${sample.workdir}`)) continue;
    const n = [...now.values()].filter((c) => c.project === proj && c.state === 'running').length;
    notify({ level: 'info', title: `Novo projeto Docker: ${pLabel(sample)}`, text: `${n} ${n === 1 ? 'container rodando' : 'containers rodando'}`, target: 'docker' });
  }
  if (stored === null || known.size !== (stored || []).length) kvSet('known_projects', [...known]);

  const prev = mon.docker;
  mon.docker = now;
  if (!prev) return;

  // Mudanças de cada container, agrupadas por projeto quando vários mudam juntos
  const events = new Map(); // "projeto|tipo" -> [containers]
  const add = (kind, c) => {
    if (isQuiet(`id:${c.id}`, c.workdir && `dir:${c.workdir}`)) return;
    const k = `${c.project || c.id}|${kind}`;
    if (!events.has(k)) events.set(k, []);
    events.get(k).push(c);
  };
  for (const [id, p] of prev) {
    const c = now.get(id);
    if (!c) { if (p.state === 'running') add('removed', p); continue; }
    if (p.state === 'running' && c.state !== 'running') add('stopped', c);
    else if (p.state !== 'running' && c.state === 'running') add('started', c);
    if (c.health === 'unhealthy' && p.health !== 'unhealthy') add('unhealthy', c);
    else if (p.health === 'unhealthy' && c.health === 'healthy') add('healthy', c);
  }
  const words = {
    stopped: ['err', 'parou', 'pararam'], removed: ['warn', 'foi removido', 'foram removidos'],
    started: ['ok', 'voltou a rodar', 'voltaram a rodar'], unhealthy: ['err', 'está com problema (unhealthy)', 'estão com problema (unhealthy)'],
    healthy: ['ok', 'se recuperou', 'se recuperaram'],
  };
  for (const [k, list] of events) {
    const [level, one, many] = words[k.split('|').pop()];
    const c = list[0];
    if (list.length > 1 && c.project) {
      notify({ level, title: `${pLabel(c)}: ${list.length} containers ${many}`, text: list.map(cLabel).join(', '), target: 'docker' });
    } else {
      for (const x of list) notify({ level, title: `${cLabel(x)} ${one}`, text: [x.project && pLabel(x), x.status].filter(Boolean).join(' · '), target: 'docker' });
    }
  }
}

async function watchLinks() {
  if (mon.busyLinks) return;
  mon.busyLinks = true;
  try {
    const links = q.links.all().filter((l) => /^https?:\/\//i.test(l.url) && !isLocalUrl(l.url));
    const byUrl = new Map();
    links.forEach((l) => { if (!byUrl.has(l.url)) byUrl.set(l.url, l); });
    for (const [u, l] of byUrl) {
      const r = await checkUrl(u, true);
      const st = mon.links.get(u) || { ok: null, bad: 0 };
      if (r.ok) {
        if (st.ok === false && warm()) notify({ level: 'ok', title: `${l.name} voltou ao ar`, text: hostOnly(u), target: `link:${l.id}` });
        st.ok = true;
        st.bad = 0;
      } else if (++st.bad === 2 && st.ok !== false) {
        // Duas verificações seguidas falhando: não alarma por uma oscilação
        if (st.ok === true && warm()) notify({ level: 'err', title: `${l.name} está fora do ar`, text: `${hostOnly(u)} · ${r.code ? `HTTP ${r.code}` : (r.error || 'sem resposta')}`, target: `link:${l.id}` });
        st.ok = false;
      }
      mon.links.set(u, st);
    }
    for (const u of mon.links.keys()) if (!byUrl.has(u)) mon.links.delete(u);
  } finally { mon.busyLinks = false; }
}
const hostOnly = (u) => { try { return new URL(u).host; } catch { return u; } };

function watchSources() {
  for (const src of q.sources.all()) {
    const ok = fs.existsSync(src.path);
    const was = mon.sources.get(src.id);
    if (was !== undefined && was !== ok && warm()) {
      notify(ok
        ? { level: 'ok', title: `Pasta de documentação "${src.name}" encontrada de novo`, text: src.path, target: 'docs' }
        : { level: 'warn', title: `Pasta de documentação "${src.name}" não encontrada`, text: src.path, target: 'docs' });
    }
    mon.sources.set(src.id, ok);
  }
}

// Plugin Vinco Atualização: procura versão nova a cada 6 horas e avisa uma vez por versão
async function watchUpdate() {
  const plug = updatePlugin();
  if (!plug || mon.busyUpdate || !warm() || Date.now() - mon.lastUpdate < 6 * 3600_000) return;
  mon.busyUpdate = true;
  mon.lastUpdate = Date.now();
  try {
    const st = await updateStatus(str(plug.settings.branch, 100) || 'main', true);
    const newest = st.commits?.[0];
    if (st.behind > 0 && newest && kvGet('update_notified', '') !== newest.hash) {
      kvSet('update_notified', newest.hash);
      notify({ level: 'info', title: 'Nova versão do Vinco pronta para instalar', text: `${st.behind} ${st.behind === 1 ? 'novidade' : 'novidades'}: ${newest.subject}`, target: 'plugin:vinco-update', source: 'vinco-update' });
    }
  } catch { /* sem internet, repositório privado…: tenta de novo depois */ } finally { mon.busyUpdate = false; }
}

let tick = 0;
setInterval(() => {
  tick++;
  watchDocker().catch(() => {});
  if (tick % 4 === 0) { try { watchSources(); } catch { /* ignore */ } }
  if (tick % 12 === 1) watchLinks().catch(() => {});
  watchUpdate().catch(() => {});
}, Number(process.env.VINCO_NOTIFY_TICK_MS || 15_000));
setTimeout(() => { try { watchSources(); } catch { /* ignore */ } }, 5_000);

// Alertas mandados por plugins: até 30 por hora cada um
const pluginNotes = new Map();
function pluginNotify(pluginId, b) {
  const hour = Math.floor(Date.now() / 3600_000);
  const k = `${pluginId}|${hour}`;
  const n = (pluginNotes.get(k) || 0) + 1;
  if (n > 30) throw new Error('Limite de 30 alertas por hora para este plugin');
  pluginNotes.set(k, n);
  if (!str(b.title, 160)) throw new Error('O alerta precisa de um título');
  notify({ level: LEVELS.has(b.level) ? b.level : 'info', title: b.title, text: b.text, target: `plugin:${pluginId}`, source: pluginId });
}

server.listen(PORT, () => {
  console.log(`Vinco em http://0.0.0.0:${PORT}  (docker control: ${DOCKER_CONTROL ? 'on' : 'off'})`);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); db.close(); process.exit(0); });
