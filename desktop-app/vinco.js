#!/usr/bin/env -S gjs -m
// Vinco — janela própria (GTK 4 + Libadwaita + WebKitGTK), sem navegador.
// Mostra o painel que roda no docker compose. Uma única instância: chamar de novo traz a janela para frente.
// Fechar a janela só a esconde (reabre na hora); Ctrl+Q encerra de vez.
//
// Uso: gjs -m vinco.js [URL]   (ex: http://localhost:9081/#doc=/caminho/arquivo.md)
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import WebKit from 'gi://WebKit?version=6.0';
import System from 'system';

const APP_ID = 'io.github.vinco.Vinco';
const BASE = GLib.getenv('VINCO_URL') || 'http://localhost:9081';
// GJS não tem a classe URL do navegador: origem = esquema + host + porta
const originOf = uri => (/^([a-z][a-z0-9+.-]*:\/\/[^/?#]+)/i.exec(uri)?.[1] || '').toLowerCase();
const ORIGIN = originOf(BASE);
const CONFIG_DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'vinco']);
const STATE_FILE = GLib.build_filenamev([CONFIG_DIR, 'janela.json']);
const DATA_DIR = GLib.build_filenamev([GLib.get_user_data_dir(), 'vinco', 'webkit']);
const CACHE_DIR = GLib.build_filenamev([GLib.get_user_cache_dir(), 'vinco']);

function readState() {
    try {
        const [, bytes] = GLib.file_get_contents(STATE_FILE);
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        return {width: 1400, height: 900, maximized: false};
    }
}

function writeState(state) {
    try {
        GLib.mkdir_with_parents(CONFIG_DIR, 0o755);
        GLib.file_set_contents(STATE_FILE, JSON.stringify(state));
    } catch (e) {
        logError(e, 'não consegui salvar o tamanho da janela');
    }
}

function openExternal(uri) {
    try {
        Gio.AppInfo.launch_default_for_uri(uri, null);
    } catch (e) {
        logError(e, `não consegui abrir ${uri}`);
    }
}

const sameOrigin = uri => originOf(uri) === ORIGIN;

// Traz o ícone de volta para o lado do relógio: a extensão pode ter sido fechada pelo menu dela.
// Se ela já estiver ativa ou não estiver instalada, não muda nada.
const EXTENSION_UUID = 'vinco@vinco';
function showPanelIcon() {
    Gio.DBus.session.call('org.gnome.Shell.Extensions', '/org/gnome/Shell/Extensions', 'org.gnome.Shell.Extensions',
        'EnableExtension', new GLib.Variant('(s)', [EXTENSION_UUID]), null, Gio.DBusCallFlags.NONE, -1, null,
        (conn, res) => {
            try { conn.call_finish(res); } catch { /* fora do GNOME Shell */ }
        });
}

const OFFLINE_HTML = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif;
         background: #EEEDE9; color: #1A1A1A; }
  @media (prefers-color-scheme: dark) { body { background: #141414; color: #FAFAFA; } }
  .box { text-align: center; max-width: 420px; padding: 24px; }
  .mark { width: 56px; height: 56px; margin: 0 auto 16px; display: block; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  p { opacity: .75; line-height: 1.5; }
  code { font-family: monospace; }
  button { margin-top: 12px; padding: 10px 18px; border: 0; background: #FF6B6B; color: #1A1A1A; font-weight: 600; cursor: pointer; }
</style>
<div class="box"><svg class="mark" viewBox="0 0 64 64"><path d="M0 0h46l18 18v46H0Z" fill="#FF6B6B"/><path d="M46 0v18h18Z" fill="#FFB0A8"/><path d="M12 17h10l10 22v14Z" fill="#1A1A1A"/><path d="M52 17H42L32 39v14Z" fill="#4A4A4A"/></svg><h1>Vinco fora do ar</h1>
<p>Não encontrei o Vinco em <code>${BASE}</code>.<br>Suba com <code>docker compose up -d</code> na pasta do projeto.</p>
<button onclick="location.href='${BASE}'">Tentar de novo</button></div></html>`;

const PainelApp = GObject.registerClass(class PainelApp extends Adw.Application {
    constructor() {
        super({application_id: APP_ID, flags: Gio.ApplicationFlags.HANDLES_COMMAND_LINE});
        this._window = null;
        this._webview = null;

        this.connect('command-line', (_app, cmdline) => {
            // Aceita uma URL do painel como argumento (a extensão usa para abrir um documento)
            const url = cmdline.get_arguments().slice(1).find(a => /^https?:\/\//i.test(a));
            showPanelIcon();
            this.activate();
            if (url && sameOrigin(url))
                this._webview.load_uri(url);
            // Libera na hora o processo que pediu para abrir. Sem isso, no GJS ele só recebe a resposta quando
            // o coletor de lixo do JavaScript limpa o "cmdline", e cada clique no ícone deixava um processo preso.
            cmdline.set_exit_status(0);
            cmdline.done?.();
            return 0;
        });

        this.connect('activate', () => {
            if (!this._window)
                this._build();
            this._window.present();
        });

        const quit = new Gio.SimpleAction({name: 'quit'});
        quit.connect('activate', () => this.quit());
        this.add_action(quit);
        this.set_accels_for_action('app.quit', ['<Control>q']);
    }

    _build() {
        GLib.mkdir_with_parents(DATA_DIR, 0o755);
        GLib.mkdir_with_parents(CACHE_DIR, 0o755);
        // Sessão persistente: tema, pasta aberta na wiki e afins ficam salvos entre aberturas
        const session = new WebKit.NetworkSession({data_directory: DATA_DIR, cache_directory: CACHE_DIR});
        // Downloads (ex: "Baixar cópia" das Configurações): vão para a pasta Downloads, sem sobrescrever nada
        session.connect('download-started', (_s, download) => {
            download.connect('decide-destination', (d, suggested) => {
                const dir = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) || GLib.get_home_dir();
                const name = (suggested || 'vinco-download').replace(/[/\\]/g, '_');
                const dot = name.lastIndexOf('.');
                const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
                let target = GLib.build_filenamev([dir, name]);
                for (let i = 1; GLib.file_test(target, GLib.FileTest.EXISTS); i++)
                    target = GLib.build_filenamev([dir, `${base} (${i})${ext}`]);
                d.set_destination(target);
                return true;
            });
            download.connect('finished', d => {
                const dest = d.get_destination();
                if (!dest)
                    return;
                const n = new Gio.Notification();
                n.set_title('Arquivo salvo');
                n.set_body(dest.replace(GLib.get_home_dir(), '~'));
                this.send_notification('download', n);
            });
            download.connect('failed', (_d, error) => {
                const n = new Gio.Notification();
                n.set_title('Não consegui baixar o arquivo');
                n.set_body(error.message);
                this.send_notification('download', n);
            });
        });
        const webview = new WebKit.WebView({network_session: session, vexpand: true, hexpand: true});
        const settings = webview.get_settings();
        settings.javascript_can_access_clipboard = true;
        settings.enable_developer_extras = false;
        this._webview = webview;

        // Links para fora do painel abrem no navegador padrão; o painel fica na janela
        webview.connect('decide-policy', (_wv, decision, type) => {
            if (type !== WebKit.PolicyDecisionType.NAVIGATION_ACTION && type !== WebKit.PolicyDecisionType.NEW_WINDOW_ACTION)
                return false;
            const action = decision.get_navigation_action();
            const uri = action.get_request().get_uri();
            if (uri.startsWith('about:') || uri.startsWith('data:'))
                return false;
            // Links "_blank" (sites, arquivos, nova aba da wiki) e endereços de fora do painel: navegador do sistema
            if (type === WebKit.PolicyDecisionType.NEW_WINDOW_ACTION || !sameOrigin(uri)) {
                decision.ignore();
                openExternal(uri);
                return true;
            }
            return false;
        });

        // window.open() (busca Ctrl+K, portas dos containers…) pede uma janela nova pelo sinal "create",
        // que não passa pelo decide-policy. Sem tratar, o pedido some e nada abre.
        settings.javascript_can_open_windows_automatically = true;
        webview.connect('create', (_wv, action) => {
            const uri = action.get_request()?.get_uri() || '';
            if (uri && !uri.startsWith('about:'))
                openExternal(uri);
            return null;
        });

        webview.connect('load-failed', (_wv, _event, failingUri, error) => {
            try {
                if (error.matches(WebKit.NetworkError, WebKit.NetworkError.CANCELLED))
                    return false;
            } catch { /* domínio de erro diferente */ }
            if (sameOrigin(failingUri)) {
                webview.load_alternate_html(OFFLINE_HTML, failingUri, null);
                return true;
            }
            return false;
        });

        // Barra de título fina com voltar, recarregar e abrir no navegador
        const header = new Adw.HeaderBar();
        const title = new Adw.WindowTitle({title: 'Vinco', subtitle: BASE.replace(/^https?:\/\//, '')});
        header.set_title_widget(title);

        const back = new Gtk.Button({icon_name: 'go-previous-symbolic', tooltip_text: 'Voltar (Alt+←)'});
        back.connect('clicked', () => webview.go_back());
        webview.connect('notify::uri', () => back.set_sensitive(webview.can_go_back()));
        back.set_sensitive(false);
        header.pack_start(back);

        const reload = new Gtk.Button({icon_name: 'view-refresh-symbolic', tooltip_text: 'Recarregar (Ctrl+R)'});
        reload.connect('clicked', () => webview.reload());
        header.pack_start(reload);

        const external = new Gtk.Button({icon_name: 'web-browser-symbolic', tooltip_text: 'Abrir no navegador'});
        external.connect('clicked', () => openExternal(webview.get_uri() || BASE));
        header.pack_end(external);

        const view = new Adw.ToolbarView();
        view.add_top_bar(header);
        view.set_content(webview);

        const state = readState();
        const win = new Adw.ApplicationWindow({
            application: this,
            title: 'Vinco',
            default_width: state.width,
            default_height: state.height,
            content: view,
            hide_on_close: true, // fechar esconde: reabrir é instantâneo
        });
        if (state.maximized)
            win.maximize();
        win.connect('close-request', () => {
            const [width, height] = win.get_default_size();
            writeState({width, height, maximized: win.is_maximized()});
            return false;
        });

        // Atalhos
        const keys = new Gtk.ShortcutController({scope: Gtk.ShortcutScope.GLOBAL});
        const add = (trigger, fn) => keys.add_shortcut(new Gtk.Shortcut({
            trigger: Gtk.ShortcutTrigger.parse_string(trigger),
            action: Gtk.CallbackAction.new(() => { fn(); return true; }),
        }));
        add('<Control>r', () => webview.reload());
        add('F5', () => webview.reload());
        add('<Control>w', () => win.close());
        add('<Alt>Left', () => webview.go_back());
        add('<Alt>Right', () => webview.go_forward());
        add('F11', () => (win.is_fullscreen() ? win.unfullscreen() : win.fullscreen()));
        win.add_controller(keys);

        this._window = win;
        webview.load_uri(BASE);
        // Mantém o app vivo mesmo com a janela escondida
        this.hold();
    }
});

const app = new PainelApp();
app.run([System.programInvocationName, ...ARGV]);
