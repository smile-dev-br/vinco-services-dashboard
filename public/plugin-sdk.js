// Vinco · SDK para páginas de plugin.
// Inclua na página do plugin:  <script src="/plugin-sdk.js"></script>
//
// A página do plugin roda ISOLADA (iframe com sandbox): não enxerga o painel nem fala direto com o servidor.
// Tudo passa por mensagens para o painel, que só deixa o plugin mexer nos próprios dados.
//
//   Vinco.ready(info => …)          info = { plugin: { id, name, version, settings }, theme: 'light' | 'dark' }
//   const notas = Vinco.store('notas')
//   await notas.list()               → [{ id, data, position, updated_at }]  (na ordem salva)
//   await notas.put(id, data)        → cria ou altera (sem id, cria um novo) e devolve { id, data }
//   await notas.remove(id)
//   await notas.order([ids…])        → salva a ordem
//   await Vinco.toast('Salvo')       aviso no canto da tela ('err' como 2º argumento para erro)
//   await Vinco.confirm({ title, text, ok, danger })  → true | false
//   await Vinco.notify({ title, text, level })  alerta no sino do Vinco (level: info | ok | warn | err; até 30 por hora)
//   await Vinco.open(url)            abre um endereço http/https numa aba nova (a página isolada não consegue sozinha)
//   Vinco.onTheme(tema => …)         o tema do painel mudou (o SDK já aplica sozinho)
//   Vinco.newId()                    id novo para um item
(() => {
  const pending = new Map();
  const readyFns = [];
  const themeFns = [];
  let seq = 0;
  let info = null;

  const send = (msg) => window.parent.postMessage({ vinco: 1, ...msg }, '*');
  const call = (type, payload) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    send({ id, type, payload });
  });
  const applyTheme = (t) => { document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; };

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || e.data.vinco !== 1) return;
    const d = e.data;
    if (d.re) {
      const p = pending.get(d.re);
      if (!p) return;
      pending.delete(d.re);
      if (d.ok) p.resolve(d.result); else p.reject(new Error(d.error || 'erro'));
      return;
    }
    if (d.type === 'init') {
      info = d.payload;
      applyTheme(info.theme);
      readyFns.splice(0).forEach((fn) => fn(info));
    } else if (d.type === 'theme') {
      applyTheme(d.payload);
      if (info) info.theme = d.payload;
      themeFns.forEach((fn) => fn(d.payload));
    }
  });

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  window.Vinco = Object.freeze({
    version: 1,
    ready(fn) { if (info) fn(info); else readyFns.push(fn); },
    store(collection) {
      return Object.freeze({
        list: () => call('list', { collection }),
        put: (id, data) => call('put', { collection, id: id || newId(), data }),
        remove: (id) => call('remove', { collection, id }),
        order: (ids) => call('order', { collection, ids }),
      });
    },
    toast: (msg, kind) => call('toast', { msg: String(msg), kind }),
    confirm: (opts) => call('confirm', opts || {}),
    notify: (opts) => call('notify', opts || {}),
    open: (url) => call('open', { url: String(url) }),
    onTheme(fn) { themeFns.push(fn); },
    newId,
  });

  send({ type: 'hello' });
})();
