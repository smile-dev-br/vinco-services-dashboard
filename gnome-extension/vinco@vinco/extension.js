// Vinco — indicador nativo na barra do GNOME (ao lado do relógio).
// Lê os dados do painel que roda em docker compose (localhost:9081) e mostra:
// busca, favoritos, categorias de links, projetos Docker (com ações) e documentação.
// Não usa navegador para o menu: tudo é widget nativo do GNOME Shell.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Soup from 'gi://Soup?version=3.0';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const BASE = 'http://localhost:9081';
const APP_DESKTOP = 'io.github.vinco.Vinco.desktop'; // janela própria (desktop-app/)
const REFRESH_SECONDS = 30;
const DOCS_PER_SOURCE = 12;
const SEARCH_LIMIT = 20;
const TEXT_EXT = /\.(md|markdown|txt)$/i;

const encPath = p => p.split('/').map(encodeURIComponent).join('/');
const prettify = v => String(v || '').replace(/[-_.]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
const containerLabel = c => c.alias || (c.project && c.service ? prettify(c.service) : c.name);
const normalize = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/* ------------------------------------------------------------------ */
/* Cliente HTTP (libsoup 3)                                            */
/* ------------------------------------------------------------------ */
class Api {
    constructor() {
        this._session = new Soup.Session({timeout: 8});
    }

    request(method, path, body) {
        return new Promise((resolve, reject) => {
            const msg = Soup.Message.new(method, BASE + path);
            if (body !== undefined) {
                const bytes = new GLib.Bytes(new TextEncoder().encode(JSON.stringify(body)));
                msg.set_request_body_from_bytes('application/json', bytes);
            }
            this._session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, null, (session, res) => {
                try {
                    const bytes = session.send_and_read_finish(res);
                    const raw = bytes.get_data();
                    const text = raw ? new TextDecoder().decode(raw) : '';
                    let data = {};
                    try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
                    if (msg.get_status() >= 400)
                        reject(new Error(data.error || `HTTP ${msg.get_status()}`));
                    else
                        resolve(data);
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    get(path) { return this.request('GET', path); }
    post(path, body) { return this.request('POST', path, body ?? {}); }
    destroy() { this._session.abort(); }
}

/* ------------------------------------------------------------------ */
/* Indicador                                                           */
/* ------------------------------------------------------------------ */
const Indicator = GObject.registerClass(
class Indicator extends PanelMenu.Button {
    _init(ext) {
        super._init(0.0, 'Vinco');

        // Clique esquerdo abre a janela do painel; clique direito (ou do meio) mostra o menu rápido
        this._clickGesture.set_enabled(false);
        const click = new Clutter.ClickGesture();
        click.set_recognize_on_press(true);
        try { click.required_button = 0; } catch { /* qualquer botão */ }
        click.connect('recognize', gesture => {
            const button = gesture.get_button?.() ?? 1;
            if (button === 1 || button === 0)
                this._openApp();
            else
                this.menu.toggle();
        });
        this.add_action(click);
        this._ext = ext;
        this._api = new Api();
        this._data = null;
        this._sig = '';
        this._sources = new Set();
        this._destroyed = false;

        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        box.add_child(new St.Icon({
            gicon: Gio.icon_new_for_string(`${ext.path}/icons/vinco-symbolic.svg`),
            style_class: 'system-status-icon',
        }));
        this._badge = new St.Label({text: '', y_align: Clutter.ActorAlign.CENTER, style_class: 'painel-badge'});
        box.add_child(this._badge);
        this.add_child(box);

        this.menu.actor.add_style_class_name('painel-menu');
        this._buildSkeleton();

        this.menu.connect('open-state-changed', (_m, open) => {
            if (open) {
                this._focusSearch();
                this._refresh();
            } else {
                this._entry.set_text('');
            }
        });

        this._refresh();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, REFRESH_SECONDS, () => {
            if (!this.menu.isOpen)
                this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    /* ---------- estrutura fixa do menu ---------- */
    _buildSkeleton() {
        const searchItem = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        this._entry = new St.Entry({
            hint_text: 'Buscar links, containers, documentos…',
            can_focus: true,
            x_expand: true,
            style_class: 'painel-search',
        });
        this._entry.clutter_text.connect('text-changed', () => this._onSearch());
        this._entry.clutter_text.connect('activate', () => {
            const first = this._results._getMenuItems()[0];
            if (first && first.reactive)
                first.activate(Clutter.get_current_event());
        });
        searchItem.add_child(this._entry);
        this.menu.addMenuItem(searchItem);

        this._results = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._results);
        this._results.actor.hide();

        this._main = new PopupMenu.PopupMenuSection();
        this.menu.addMenuItem(this._main);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this._item(this.menu, {text: 'Abrir o painel', icon: 'view-grid-symbolic', onActivate: () => this._openApp()});
        this._item(this.menu, {text: 'Atualizar', icon: 'view-refresh-symbolic', onActivate: () => this._refresh(true)});
    }

    _focusSearch() {
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._sources.delete(id);
            if (this.menu.isOpen)
                global.stage.set_key_focus(this._entry);
            return GLib.SOURCE_REMOVE;
        });
        this._sources.add(id);
    }

    /* ---------- utilidades de item ---------- */
    _item(menu, {text, sub, dot, icon, onActivate, styleClass}) {
        const item = new PopupMenu.PopupBaseMenuItem();
        if (dot)
            item.add_child(new St.Widget({style_class: `painel-dot painel-dot-${dot}`, y_align: Clutter.ActorAlign.CENTER}));
        if (icon)
            item.add_child(new St.Icon({icon_name: icon, style_class: 'popup-menu-icon'}));
        const label = new St.Label({text, x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        if (styleClass)
            label.add_style_class_name(styleClass);
        label.clutter_text.ellipsize = 3; // Pango.EllipsizeMode.END
        item.add_child(label);
        item.label_actor = label;
        if (sub) {
            const s = new St.Label({text: sub, style_class: 'painel-sub', y_align: Clutter.ActorAlign.CENTER});
            s.clutter_text.ellipsize = 3;
            item.add_child(s);
        }
        if (onActivate) {
            item.connect('activate', () => onActivate());
        } else {
            item.reactive = false;
            item.can_focus = false;
        }
        menu.addMenuItem(item);
        return item;
    }

    _note(menu, text) {
        return this._item(menu, {text, styleClass: 'painel-empty'});
    }

    _submenu(menu, text, {icon, dot} = {}) {
        const sm = new PopupMenu.PopupSubMenuMenuItem(text, !!icon);
        if (icon)
            sm.icon.icon_name = icon;
        if (dot)
            sm.insert_child_at_index(new St.Widget({style_class: `painel-dot painel-dot-${dot}`, y_align: Clutter.ActorAlign.CENTER}), 1);
        menu.addMenuItem(sm);
        return sm;
    }

    // Abre a janela própria do painel (app GTK). Sem o app instalado, cai para o navegador.
    _openApp(uri) {
        const app = Gio.DesktopAppInfo.new(APP_DESKTOP);
        if (app) {
            try {
                app.launch_uris(uri ? [uri] : [], global.create_app_launch_context(0, -1));
                return;
            } catch (e) {
                logError(e, 'Vinco: falha ao abrir a janela');
            }
        }
        this._openBrowser(uri || BASE);
    }

    _open(uri) {
        // Endereços do próprio painel vão para a janela; o resto, para o navegador
        if (uri === BASE || uri.startsWith(`${BASE}/`))
            this._openApp(uri);
        else
            this._openBrowser(uri);
    }

    _openBrowser(uri) {
        try {
            Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
        } catch (e) {
            Main.notifyError('Vinco', `Não consegui abrir ${uri}: ${e.message}`);
        }
    }

    _linkUri(l) {
        const u = l.url.trim();
        if (l.type === 'file') {
            const abs = u.startsWith('/') ? u : `/${u}`;
            return TEXT_EXT.test(abs) ? `${BASE}/#doc=${encodeURIComponent(abs)}` : `${BASE}/files${encPath(abs)}`;
        }
        if (/^:\d+/.test(u))
            return `http://localhost${u}`;
        return u;
    }

    _docUri(abs) {
        // O painel abre qualquer formato na wiki (texto, vídeo, PDF, JSON…)
        return `${BASE}/#doc=${encodeURIComponent(abs)}`;
    }

    /* ---------- dados ---------- */
    async _load() {
        const opt = (p, fallback) => this._api.get(p).catch(() => fallback);
        const [state, docker, projects, sources, files] = await Promise.all([
            this._api.get('/api/state'),
            opt('/api/docker', {available: false, containers: []}),
            opt('/api/projects', {projects: []}),
            opt('/api/docsources', {sources: []}),
            opt('/api/docsources/files', {}),
        ]);
        return {state, docker, projects: projects.projects || [], sources: sources.sources || [], files};
    }

    async _refresh(force = false) {
        let data;
        try {
            data = await this._load();
        } catch (e) {
            data = {error: e.message};
        }
        if (this._destroyed)
            return;
        this._data = data;
        this._updateBadge();
        // Assinatura sem textos que mudam sozinhos ("Up 5 minutes"), para não fechar submenus à toa
        const sig = JSON.stringify(data.error ? data : [
            data.state.categories, data.state.links, data.projects, data.sources,
            (data.docker.containers || []).map(c => [c.id, c.state, c.health, c.ports]),
            Object.values(data.files).map(f => f.files?.length),
        ]);
        if (force || sig !== this._sig) {
            this._sig = sig;
            this._rebuild();
            if (this._entry.get_text())
                this._onSearch();
        }
    }

    _updateBadge() {
        const d = this._data;
        if (!d || d.error || !d.docker.available) {
            this._badge.text = d?.error ? '!' : '';
            this._badge.add_style_class_name('painel-badge-off');
            return;
        }
        this._badge.remove_style_class_name('painel-badge-off');
        this._badge.text = String(d.docker.running ?? 0);
    }

    /* ---------- conteúdo principal ---------- */
    _rebuild() {
        this._main.removeAll();
        const d = this._data;
        if (!d) {
            this._note(this._main, 'Carregando…');
            return;
        }
        if (d.error) {
            this._note(this._main, 'Painel indisponível em localhost:9081');
            this._item(this._main, {text: d.error, styleClass: 'painel-empty'});
            return;
        }
        const {categories, links} = d.state;
        const catById = new Map(categories.map(c => [c.id, c]));

        // Favoritos
        const favs = links.filter(l => l.pinned);
        if (favs.length) {
            this._main.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Favoritos'));
            for (const l of favs)
                this._item(this._main, {text: l.name, sub: catById.get(l.category_id)?.name, icon: 'starred-symbolic', onActivate: () => this._open(this._linkUri(l))});
        }

        // Categorias
        this._main.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Links'));
        for (const c of categories) {
            const list = links.filter(l => l.category_id === c.id);
            const sm = this._submenu(this._main, `${c.name}  (${list.length})`, {icon: 'folder-symbolic'});
            if (!list.length)
                this._note(sm.menu, 'Nenhum link');
            for (const l of list)
                this._item(sm.menu, {text: l.name, sub: l.description || '', onActivate: () => this._open(this._linkUri(l))});
        }

        this._buildDocker();
        this._buildDocs();
    }

    _containerDot(c) {
        if (c.state !== 'running')
            return c.state === 'restarting' || c.state === 'created' ? 'warn' : 'idle';
        if (c.health === 'unhealthy')
            return 'err';
        if (c.health === 'starting')
            return 'warn';
        return 'ok';
    }

    _buildDocker() {
        const d = this._data.docker;
        this._main.addMenuItem(new PopupMenu.PopupSeparatorMenuItem(d.available ? `Docker  ·  ${d.running}/${d.total} rodando` : 'Docker'));
        if (!d.available) {
            this._note(this._main, 'Docker indisponível');
            return;
        }
        const root = d.projectsDir || '';
        const underRoot = dir => !!(root && dir && (dir === root || dir.startsWith(`${root}/`)));

        // Agrupa por projeto e junta com os projetos cadastrados
        const groups = new Map();
        for (const c of d.containers) {
            const key = c.project ? `p:${c.project}` : '';
            if (!groups.has(key))
                groups.set(key, {name: c.project ? prettify(c.project) : 'Containers avulsos', dir: c.workdir, list: []});
            groups.get(key).list.push(c);
        }
        for (const p of this._data.projects) {
            const g = [...groups.values()].find(x => x.dir === p.path);
            if (g)
                g.name = p.name;
            else
                groups.set(`r:${p.id}`, {name: p.name, dir: p.path, list: []});
        }
        const keys = [...groups.keys()].sort((a, b) => (!a ? 1 : !b ? -1 : groups.get(a).name.localeCompare(groups.get(b).name)));
        if (!keys.length)
            this._note(this._main, 'Nenhum container');

        for (const key of keys) {
            const g = groups.get(key);
            const running = g.list.filter(c => c.state === 'running').length;
            const bad = g.list.some(c => c.health === 'unhealthy');
            const dot = bad ? 'err' : !g.list.length || !running ? 'idle' : running < g.list.length ? 'warn' : 'ok';
            const sm = this._submenu(this._main, `${g.name}  (${running}/${g.list.length})`, {dot});

            const list = g.list.sort((a, b) => (a.state === 'running' ? 0 : 1) - (b.state === 'running' ? 0 : 1) || a.name.localeCompare(b.name));
            for (const c of list) {
                const port = c.ports[0]?.public;
                const url = c.url || (port ? `http://localhost:${port}` : '');
                this._item(sm.menu, {
                    text: containerLabel(c),
                    sub: c.ports.length ? c.ports.map(p => `:${p.public}`).join(' ') : c.state,
                    dot: this._containerDot(c),
                    onActivate: c.state === 'running' && url ? () => this._open(url) : null,
                });
            }
            if (!list.length)
                this._note(sm.menu, 'Projeto desligado');

            const canCompose = key && d.compose && underRoot(g.dir) && g.dir !== d.selfWorkdir;
            if (canCompose) {
                sm.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
                if (!running) {
                    this._item(sm.menu, {text: 'Subir', icon: 'media-playback-start-symbolic', styleClass: 'painel-action-label', onActivate: () => this._compose(g.dir, 'up', g.name)});
                } else {
                    this._item(sm.menu, {text: 'Reiniciar', icon: 'view-refresh-symbolic', onActivate: () => this._compose(g.dir, 'restart', g.name)});
                    this._item(sm.menu, {text: 'Parar', icon: 'media-playback-stop-symbolic', onActivate: () => this._compose(g.dir, 'stop', g.name)});
                }
                this._item(sm.menu, {text: 'Subir com build', icon: 'system-run-symbolic', onActivate: () => this._compose(g.dir, 'build', g.name)});
            }
        }
    }

    _buildDocs() {
        const {sources, files} = this._data;
        this._main.addMenuItem(new PopupMenu.PopupSeparatorMenuItem('Documentação'));
        if (!sources.length) {
            this._item(this._main, {text: 'Cadastrar pasta de documentação…', icon: 'list-add-symbolic', onActivate: () => this._open(`${BASE}/#filter=docs`)});
            return;
        }
        for (const src of sources) {
            const list = files[src.id]?.files || [];
            const sm = this._submenu(this._main, `${src.name}  (${list.length})`, {icon: 'accessories-text-editor-symbolic'});
            for (const f of list.slice(0, DOCS_PER_SOURCE))
                this._item(sm.menu, {text: f.name.replace(/\.(md|markdown)$/i, ''), sub: f.dir || '', onActivate: () => this._open(this._docUri(f.path))});
            if (!list.length)
                this._note(sm.menu, 'Nenhum arquivo passa nas regras');
            if (list.length > DOCS_PER_SOURCE)
                this._item(sm.menu, {text: `Ver todos os ${list.length} no painel…`, icon: 'view-more-symbolic', onActivate: () => this._open(`${BASE}/#filter=docs`)});
        }
    }

    /* ---------- busca ---------- */
    _searchIndex() {
        const d = this._data;
        if (!d || d.error)
            return [];
        const items = [];
        const catById = new Map(d.state.categories.map(c => [c.id, c]));
        for (const l of d.state.links) {
            items.push({text: l.name, sub: catById.get(l.category_id)?.name || 'link', icon: 'starred-symbolic',
                hay: normalize(`${l.name} ${l.url} ${l.description} ${catById.get(l.category_id)?.name}`), run: () => this._open(this._linkUri(l))});
        }
        for (const c of d.docker.containers || []) {
            const port = c.ports[0]?.public;
            const url = c.url || (port ? `http://localhost:${port}` : '');
            const reg = d.projects.find(p => p.path === c.workdir);
            items.push({text: c.project ? `${reg?.name || prettify(c.project)} · ${containerLabel(c)}` : containerLabel(c), sub: c.ports.map(p => `:${p.public}`).join(' ') || c.state,
                dot: this._containerDot(c), hay: normalize(`${c.name} ${c.alias} ${reg?.name} ${c.project} ${c.service} ${c.image} ${c.ports.map(p => p.public).join(' ')} docker`),
                run: c.state === 'running' && url ? () => this._open(url) : null});
        }
        for (const src of d.sources) {
            for (const f of d.files[src.id]?.files || []) {
                items.push({text: f.name.replace(/\.(md|markdown)$/i, ''), sub: src.name, icon: 'accessories-text-editor-symbolic',
                    hay: normalize(`${f.rel} ${src.name}`), run: () => this._open(this._docUri(f.path))});
            }
        }
        return items;
    }

    _onSearch() {
        const q = normalize(this._entry.get_text().trim());
        this._results.removeAll();
        if (!q) {
            this._results.actor.hide();
            this._main.actor.show();
            return;
        }
        const terms = q.split(/\s+/);
        const hits = this._searchIndex()
            .filter(it => terms.every(t => it.hay.includes(t)))
            .map(it => ({it, score: normalize(it.text).startsWith(terms[0]) ? 0 : normalize(it.text).includes(terms[0]) ? 1 : 2}))
            .sort((a, b) => a.score - b.score)
            .slice(0, SEARCH_LIMIT)
            .map(x => x.it);
        if (!hits.length)
            this._note(this._results, 'Nada encontrado');
        for (const it of hits)
            this._item(this._results, {text: it.text, sub: it.sub, icon: it.icon, dot: it.dot, onActivate: it.run});
        this._main.actor.hide();
        this._results.actor.show();
    }

    /* ---------- ações docker compose ---------- */
    async _compose(dir, action, name) {
        const labels = {up: 'Subindo', build: 'Subindo com build', restart: 'Reiniciando', stop: 'Parando'};
        try {
            const {job} = await this._api.post('/api/compose/run', {path: dir, action});
            Main.notify('Vinco', `${labels[action]} ${name}…`);
            this._watchJob(job, name);
        } catch (e) {
            Main.notifyError('Vinco', `${name}: ${e.message}`);
        }
    }

    _watchJob(id, name) {
        let done = false;
        let busy = false;
        const stop = () => {
            if (done)
                return;
            done = true;
            GLib.source_remove(sid);
            this._sources.delete(sid);
        };
        const sid = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 2, () => {
            if (busy)
                return GLib.SOURCE_CONTINUE;
            busy = true;
            this._api.get(`/api/jobs/${id}`).then(job => {
                busy = false;
                if (done || this._destroyed || job.status === 'running')
                    return;
                stop();
                if (job.status === 'ok') {
                    Main.notify('Vinco', `${name}: concluído`);
                } else {
                    const last = job.output.trim().split('\n').slice(-3).join('\n');
                    Main.notifyError('Vinco', `${name}: falhou (código ${job.code})\n${last}`);
                }
                this._refresh(true);
            }).catch(() => stop());
            return GLib.SOURCE_CONTINUE;
        });
        this._sources.add(sid);
    }

    destroy() {
        this._destroyed = true;
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = null;
        for (const id of this._sources)
            GLib.source_remove(id);
        this._sources.clear();
        this._api.destroy();
        super.destroy();
    }
});

export default class PainelServicosExtension extends Extension {
    enable() {
        this._indicator = new Indicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator, 0, 'right');
    }

    disable() {
        this._indicator?.destroy();
        this._indicator = null;
    }
}
