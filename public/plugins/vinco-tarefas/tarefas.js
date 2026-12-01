// Vinco Tarefas: quadro Kanban. Usa só o SDK público do Vinco (plugin-sdk.js).
// Coleções:
//   "colunas" = colunas criadas pelo usuário { nome }, na ordem do quadro
//   "abertas" = tarefas não concluídas { texto, coluna? } (contada no menu). Sem coluna (ou coluna apagada) = TO-DO
//   "feitas"  = tarefas concluídas { texto, coluna?, concluida_em } (a coluna é lembrada para reabrir no mesmo lugar)
// TO-DO e Concluído não são guardadas: TO-DO sempre existe e Concluído só aparece quando tem tarefas.
// O texto é guardado exatamente como foi escrito (Markdown puro) e mostrado formatado pelo /markdown.js do Vinco,
// que escapa todo HTML. Links abrem pelo Vinco.open (a página isolada não abre abas sozinha).
(() => {
  const storeColunas = Vinco.store('colunas');
  const storeAbertas = Vinco.store('abertas');
  const storeFeitas = Vinco.store('feitas');
  const ui = (id) => document.getElementById(id);
  const TODO = 'todo';
  const FEITO = 'feito';
  const LONGO = 100; // a partir daqui (ou com quebra de linha) o campo vira textarea
  const NOME_MAX = 40;

  let colunas = [];
  let abertas = [];
  let feitas = [];
  const abertosPorCompleto = new Set(); // cartões longos que a pessoa abriu ("Ver tudo")

  const SVG = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  const CHECK = SVG('m5 12 5 5 9-10');
  const LIXO = SVG('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13');
  const ESQ = SVG('m15 6-6 6 6 6');
  const DIR = SVG('m9 6 6 6-6 6');
  const MAIS = SVG('M12 5v14M5 12h14');

  const quando = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(+d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };
  const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const RESERVADOS = ['todo', 'concluido', 'concluida', 'concluidos', 'concluidas'];
  const erro = (e) => Vinco.toast(e.message || e, 'err');
  const colDe = (t) => (colunas.some((c) => c.id === t.data?.coluna) ? t.data.coluna : TODO);
  const semColuna = ({ coluna, ...resto }) => resto;
  const dados = (texto, coluna) => (coluna && coluna !== TODO ? { texto, coluna } : { texto });

  /* ---------- Campo que vira textarea com texto longo ---------- */

  // Troca um <input> por um <textarea> com o mesmo valor e cursor (opcionalmente inserindo um texto no cursor)
  function virarTextarea(input, inserir = '') {
    const ta = document.createElement('textarea');
    ta.className = input.className;
    ta.maxLength = input.maxLength;
    ta.placeholder = input.placeholder;
    ta.id = input.id;
    if (input.getAttribute('aria-label')) ta.setAttribute('aria-label', input.getAttribute('aria-label'));
    const ini = input.selectionStart ?? input.value.length;
    const fim = input.selectionEnd ?? input.value.length;
    ta.value = input.value.slice(0, ini) + inserir + input.value.slice(fim);
    input.replaceWith(ta);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = ini + inserir.length;
    ajustarAltura(ta);
    return ta;
  }
  function ajustarAltura(ta) {
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight + 2}px`;
  }

  // Liga o comportamento: input → Enter salva; textarea → Enter quebra linha, Ctrl+Enter salva; Esc cancela
  function ligarCampo(el, { salvar, cancelar, aoTrocar, aoEsvaziar }) {
    const trocar = (inserir) => {
      const ta = virarTextarea(el, inserir);
      ligarCampo(ta, { salvar, cancelar, aoTrocar, aoEsvaziar });
      aoTrocar?.(ta);
    };
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && cancelar) { e.preventDefault(); cancelar(); return; }
      if (e.key !== 'Enter' || e.isComposing) return;
      if (el.tagName === 'TEXTAREA') {
        if (e.ctrlKey || e.metaKey) { e.preventDefault(); salvar(); }
        return;
      }
      e.preventDefault();
      if (e.shiftKey) trocar('\n'); else salvar();
    });
    if (el.tagName === 'TEXTAREA') {
      el.addEventListener('input', () => { if (!el.value && aoEsvaziar) aoEsvaziar(el); else ajustarAltura(el); });
      return;
    }
    // Colar texto com quebra de linha num input apagaria as quebras: vira textarea antes
    el.addEventListener('paste', (e) => {
      const t = e.clipboardData?.getData('text/plain') ?? '';
      if (!/\r|\n/.test(t)) return;
      e.preventDefault();
      trocar(t.replace(/\r\n?/g, '\n'));
    });
    el.addEventListener('input', () => { if (el.value.length > LONGO) trocar(''); });
  }

  /* ---------- Desenho ---------- */

  function cartao(t, feita) {
    const li = document.createElement('li');
    li.className = `cartao${feita ? ' feita' : ''}`;
    li.dataset.id = t.id;
    li.innerHTML = `
      <span class="alca" title="Arraste para mover"></span>
      <button type="button" class="marcar" aria-label="${feita ? 'Reabrir' : 'Concluir'}">${CHECK}</button>
      <div class="corpo">
        <div class="texto" title="Clique para editar"></div>
        <button type="button" class="ver" hidden>Ver tudo</button>
        ${feita && t.data?.concluida_em ? `<span class="quando">${quando(t.data.concluida_em)}</span>` : ''}
      </div>
      <button type="button" class="apagar" aria-label="Apagar tarefa">${LIXO}</button>`;
    const tx = li.querySelector('.texto');
    if (window.renderMarkdown) tx.innerHTML = window.renderMarkdown(t.data?.texto || '');
    else { tx.textContent = t.data?.texto || ''; tx.classList.add('puro'); }
    if (abertosPorCompleto.has(t.id)) li.classList.add('completo');
    return li;
  }

  function coluna(id, nome, itens, tipo) {
    const sec = document.createElement('section');
    sec.className = `coluna v-card coluna-${tipo}`;
    sec.dataset.col = id;
    const i = colunas.findIndex((c) => c.id === id);
    const acoes = tipo === 'usuario' ? `
        <button type="button" class="v-icon-btn mover-esq" aria-label="Mover coluna para a esquerda" title="Mover para a esquerda"${i === 0 ? ' disabled' : ''}>${ESQ}</button>
        <button type="button" class="v-icon-btn mover-dir" aria-label="Mover coluna para a direita" title="Mover para a direita"${i === colunas.length - 1 ? ' disabled' : ''}>${DIR}</button>
        <button type="button" class="v-icon-btn apagar-coluna" aria-label="Apagar coluna" title="Apagar coluna">${LIXO}</button>`
      : tipo === 'feito' ? `
        <button type="button" class="v-icon-btn limpar" aria-label="Limpar concluídas" title="Limpar concluídas">${LIXO}</button>` : '';
    sec.innerHTML = `
      <header class="cabeca">
        <h2 class="nome"${tipo === 'usuario' ? ' title="Clique para renomear"' : ''}></h2>
        <span class="conta">${itens.length}</span>
        <span class="acoes">${acoes}</span>
      </header>
      <ul class="cartoes" data-col="${id}"></ul>`;
    sec.querySelector('.nome').textContent = nome;
    sec.querySelector('.cartoes').append(...itens.map((t) => cartao(t, tipo === 'feito')));
    return sec;
  }

  function desenhar() {
    const quadro = ui('quadro');
    const secoes = [coluna(TODO, 'TO-DO', abertas.filter((t) => colDe(t) === TODO), 'todo')];
    for (const c of colunas) secoes.push(coluna(c.id, c.data?.nome || 'Sem nome', abertas.filter((t) => colDe(t) === c.id), 'usuario'));
    const nova = document.createElement('section');
    nova.className = 'nova-coluna';
    nova.innerHTML = `<button type="button" class="criar-coluna">${MAIS}Nova coluna</button>`;
    if (feitas.length) secoes.push(coluna(FEITO, 'Concluído', feitas, 'feito'));
    secoes.push(nova);
    quadro.replaceChildren(...secoes);
    // Cartões com texto maior que a altura máxima ganham o "Ver tudo"
    for (const li of quadro.querySelectorAll('.cartao')) {
      const tx = li.querySelector('.texto');
      const corta = li.classList.contains('completo') || tx.scrollHeight > tx.clientHeight + 2;
      const ver = li.querySelector('.ver');
      ver.hidden = !corta;
      ver.textContent = li.classList.contains('completo') ? 'Ver menos' : 'Ver tudo';
    }
  }

  /* ---------- Adicionar ---------- */

  const formulario = () => ui('texto');
  function campoNovo(el) {
    ligarCampo(el, {
      salvar: () => ui('nova').requestSubmit(),
      cancelar: null,
      aoTrocar: () => { ui('dica').hidden = false; },
      aoEsvaziar: (ta) => umaLinha(ta).focus(),
    });
  }
  // O campo de adicionar volta a ser uma linha (depois de adicionar ou quando fica vazio)
  function umaLinha(el) {
    if (el.tagName !== 'TEXTAREA') return el;
    const input = document.createElement('input');
    input.className = el.className;
    input.id = el.id;
    input.maxLength = el.maxLength;
    input.placeholder = el.placeholder;
    input.setAttribute('aria-label', 'Nova tarefa');
    el.replaceWith(input);
    campoNovo(input);
    ui('dica').hidden = true;
    return input;
  }
  campoNovo(formulario());

  ui('nova').addEventListener('submit', async (e) => {
    e.preventDefault();
    const el = formulario();
    const texto = el.value.replace(/\s+$/, '').replace(/^\s*\n/, '');
    if (!texto.trim()) return;
    try {
      const r = await storeAbertas.put(null, { texto });
      abertas.unshift({ id: r.id, data: r.data });
      umaLinha(el);
      formulario().value = '';
      formulario().focus();
      desenhar();
    } catch (err) { erro(err); }
  });

  /* ---------- Concluir / reabrir / editar / apagar ---------- */

  async function concluir(id) {
    const t = abertas.find((x) => x.id === id);
    if (!t) return;
    const data = { ...t.data, concluida_em: new Date().toISOString() };
    await storeFeitas.put(id, data);
    await storeAbertas.remove(id);
    abertas = abertas.filter((x) => x.id !== id);
    feitas.unshift({ id, data });
  }

  async function reabrir(id, destino) {
    const t = feitas.find((x) => x.id === id);
    if (!t) return;
    const alvo = destino ?? (colunas.some((c) => c.id === t.data.coluna) ? t.data.coluna : TODO);
    const data = dados(t.data.texto, alvo);
    await storeAbertas.put(id, data);
    await storeFeitas.remove(id);
    feitas = feitas.filter((x) => x.id !== id);
    abertas.unshift({ id, data });
  }

  const salvarOrdem = () => Promise.all([storeAbertas.order(abertas.map((t) => t.id)), storeFeitas.order(feitas.map((t) => t.id))]);

  function editar(li) {
    const feita = li.classList.contains('feita');
    const lista = feita ? feitas : abertas;
    const t = lista.find((x) => x.id === li.dataset.id);
    if (!t) return;
    const corpo = li.querySelector('.corpo');
    const original = t.data.texto || '';
    let el;
    if (/\n/.test(original) || original.length > LONGO) {
      el = document.createElement('textarea');
    } else {
      el = document.createElement('input');
    }
    el.className = 'v-input editar';
    el.maxLength = 20000;
    el.value = original;
    corpo.replaceChildren(el);
    li.classList.add('editando');
    el.focus();
    if (el.tagName === 'TEXTAREA') ajustarAltura(el); else el.select();
    let feito = false;
    const fim = async (salvar) => {
      if (feito) return;
      feito = true;
      const atual = li.querySelector('.editar');
      const novo = (atual?.value ?? original).replace(/\s+$/, '');
      if (salvar && novo.trim() && novo !== original) {
        t.data = { ...t.data, texto: novo };
        try { await (feita ? storeFeitas : storeAbertas).put(t.id, t.data); } catch (err) { erro(err); }
      }
      desenhar();
    };
    const ligar = (campo) => {
      ligarCampo(campo, { salvar: () => fim(true), cancelar: () => fim(false), aoTrocar: (ta) => ligarBlur(ta) });
      ligarBlur(campo);
    };
    // Sair do campo salva (mas não na troca input → textarea, que tira o foco por um instante)
    const ligarBlur = (campo) => campo.addEventListener('blur', () => setTimeout(() => {
      if (!li.contains(document.activeElement)) fim(true);
    }, 0));
    ligar(el);
  }

  /* ---------- Colunas ---------- */

  function nomeValido(nome, ignorarId) {
    const n = nome.trim();
    if (!n) return 'Escreva um nome para a coluna.';
    if (n.length > NOME_MAX) return `Nome com no máximo ${NOME_MAX} caracteres.`;
    if (RESERVADOS.includes(norm(n))) return `"${n}" já existe e não pode ser criada.`;
    if (colunas.some((c) => c.id !== ignorarId && norm(c.data?.nome || '') === norm(n))) return `Já existe uma coluna "${n}".`;
    return '';
  }

  // Campo de nome no lugar de um elemento (para criar ou renomear)
  function pedirNome(lugar, inicial, aoSalvar) {
    const input = document.createElement('input');
    input.className = 'v-input nome-campo';
    input.maxLength = NOME_MAX;
    input.placeholder = 'Nome da coluna';
    input.value = inicial;
    lugar.replaceWith(input);
    input.focus();
    input.select();
    let feito = false;
    const fim = async (salvar, saiu) => {
      if (feito) return;
      if (salvar && input.value.trim() !== inicial) {
        const problema = nomeValido(input.value, aoSalvar.id);
        if (problema) {
          erro(problema);
          if (!saiu) { input.focus(); return; }
          salvar = false; // clicou fora com nome inválido: desiste
        }
      }
      if (salvar && input.value.trim() !== inicial) {
        feito = true;
        try { await aoSalvar(input.value.trim()); } catch (err) { erro(err); }
      }
      feito = true;
      desenhar();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); fim(true); }
      if (e.key === 'Escape') { e.preventDefault(); fim(false); }
    });
    input.addEventListener('blur', () => setTimeout(() => { if (!feito) fim(!!input.value.trim(), true); }, 0));
  }

  async function criarColuna(nome) {
    const r = await storeColunas.put(null, { nome });
    colunas.push({ id: r.id, data: r.data });
    await storeColunas.order(colunas.map((c) => c.id));
  }

  async function apagarColuna(id) {
    const c = colunas.find((x) => x.id === id);
    if (!c) return;
    const nelas = abertas.filter((t) => colDe(t) === id);
    const ok = await Vinco.confirm({
      title: `Apagar a coluna "${c.data?.nome}"?`,
      text: nelas.length ? `${nelas.length === 1 ? 'A tarefa dela volta' : `As ${nelas.length} tarefas dela voltam`} para TO-DO.` : '',
      ok: 'Apagar', danger: true,
    });
    if (!ok) return;
    for (const t of nelas) { t.data = semColuna(t.data); await storeAbertas.put(t.id, t.data); }
    for (const t of feitas.filter((x) => x.data?.coluna === id)) { t.data = semColuna(t.data); await storeFeitas.put(t.id, t.data); }
    await storeColunas.remove(id);
    colunas = colunas.filter((x) => x.id !== id);
  }

  async function moverColuna(id, passo) {
    const i = colunas.findIndex((c) => c.id === id);
    const j = i + passo;
    if (i < 0 || j < 0 || j >= colunas.length) return;
    [colunas[i], colunas[j]] = [colunas[j], colunas[i]];
    desenhar();
    await storeColunas.order(colunas.map((c) => c.id));
  }

  async function limparFeitas() {
    const n = feitas.length;
    if (!n || !(await Vinco.confirm({ title: `Limpar ${n} ${n === 1 ? 'tarefa concluída' : 'tarefas concluídas'}?`, ok: 'Limpar', danger: true }))) return;
    for (const t of feitas) await storeFeitas.remove(t.id);
    feitas = [];
  }

  /* ---------- Cliques ---------- */

  document.addEventListener('click', async (e) => {
    const alvo = e.target;
    try {
      if (alvo.closest('.criar-coluna')) {
        const fazer = async (nome) => { await criarColuna(nome); };
        return pedirNome(alvo.closest('.criar-coluna'), '', fazer);
      }
      const sec = alvo.closest('.coluna');
      if (sec && !alvo.closest('.cartao')) {
        const id = sec.dataset.col;
        if (alvo.closest('.mover-esq')) return moverColuna(id, -1);
        if (alvo.closest('.mover-dir')) return moverColuna(id, 1);
        if (alvo.closest('.apagar-coluna')) { await apagarColuna(id); return desenhar(); }
        if (alvo.closest('.limpar')) { await limparFeitas(); return desenhar(); }
        if (alvo.closest('.nome') && sec.classList.contains('coluna-usuario')) {
          const c = colunas.find((x) => x.id === id);
          const renomear = async (nome) => { c.data = { ...c.data, nome }; await storeColunas.put(c.id, c.data); };
          renomear.id = id;
          return pedirNome(alvo.closest('.nome'), c.data?.nome || '', renomear);
        }
        return;
      }
      const li = alvo.closest('.cartao');
      if (!li || li.classList.contains('editando')) return;
      const id = li.dataset.id;
      const feita = li.classList.contains('feita');
      if (alvo.closest('.marcar')) {
        if (feita) await reabrir(id); else await concluir(id);
        desenhar();
        return salvarOrdem();
      }
      if (alvo.closest('.ver')) {
        if (abertosPorCompleto.has(id)) abertosPorCompleto.delete(id); else abertosPorCompleto.add(id);
        return desenhar();
      }
      const link = alvo.closest('.texto a');
      if (link) {
        e.preventDefault();
        const href = link.getAttribute('href') || '';
        if (/^https?:\/\//i.test(href)) await Vinco.open(href);
        return;
      }
      if (alvo.closest('.texto')) {
        if (window.getSelection()?.toString()) return; // estava selecionando para copiar
        return editar(li);
      }
      if (alvo.closest('.apagar')) {
        await (feita ? storeFeitas : storeAbertas).remove(id);
        if (feita) feitas = feitas.filter((x) => x.id !== id); else abertas = abertas.filter((x) => x.id !== id);
        desenhar();
      }
    } catch (err) { erro(err); desenhar(); }
  });

  /* ---------- Arrastar cartões entre colunas (pela alça) ---------- */

  let arrasto = null;
  ui('quadro').addEventListener('pointerdown', (e) => {
    const alca = e.target.closest('.alca');
    if (!alca || e.button !== 0) return;
    e.preventDefault();
    const li = alca.closest('.cartao');
    const r = li.getBoundingClientRect();
    const fantasma = li.cloneNode(true);
    fantasma.classList.add('fantasma');
    fantasma.style.width = `${r.width}px`;
    document.body.appendChild(fantasma);
    li.classList.add('arrastando');
    document.body.classList.add('movendo');
    arrasto = { li, fantasma, dx: e.clientX - r.left, dy: e.clientY - r.top, de: li.parentElement.dataset.col, antes: retrato() };
    mexer(e);
  });
  const retrato = () => [...ui('quadro').querySelectorAll('.cartao')].map((x) => `${x.parentElement.dataset.col}:${x.dataset.id}`).join();

  function mexer(e) {
    if (!arrasto) return;
    arrasto.fantasma.style.transform = `translate(${e.clientX - arrasto.dx}px, ${e.clientY - arrasto.dy}px)`;
    const sob = document.elementFromPoint(e.clientX, e.clientY);
    const lista = sob?.closest('.coluna')?.querySelector('.cartoes');
    if (!lista) return;
    const alvo = sob.closest('.cartao');
    if (alvo && alvo !== arrasto.li && lista.contains(alvo)) {
      const r = alvo.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) alvo.before(arrasto.li); else alvo.after(arrasto.li);
    } else if (!alvo) {
      // Sobre a coluna mas fora dos cartões: vai para o fim (ou começo, se estiver acima do primeiro)
      const primeiro = [...lista.children].find((x) => x !== arrasto.li);
      if (primeiro && e.clientY < primeiro.getBoundingClientRect().top) lista.prepend(arrasto.li);
      else if (arrasto.li.parentElement !== lista || lista.lastElementChild !== arrasto.li) {
        const ultimo = [...lista.children].filter((x) => x !== arrasto.li).pop();
        if (!ultimo || e.clientY > ultimo.getBoundingClientRect().bottom) lista.append(arrasto.li);
      }
    }
  }
  window.addEventListener('pointermove', mexer);
  window.addEventListener('pointerup', async () => {
    if (!arrasto) return;
    const { li, fantasma, de, antes } = arrasto;
    arrasto = null;
    fantasma.remove();
    li.classList.remove('arrastando');
    document.body.classList.remove('movendo');
    if (retrato() === antes) return;
    const id = li.dataset.id;
    const para = li.parentElement.dataset.col;
    try {
      if (de !== FEITO && para === FEITO) await concluir(id);
      else if (de === FEITO && para !== FEITO) await reabrir(id, para);
      else if (de !== para) {
        const t = abertas.find((x) => x.id === id);
        t.data = dados(t.data.texto, para);
        await storeAbertas.put(id, t.data);
      }
      // A ordem salva é a da tela: coluna por coluna, de cima para baixo
      const ordem = (col) => [...ui('quadro').querySelectorAll(`.cartoes${col} .cartao`)].map((x) => x.dataset.id);
      const idsAbertas = ordem(`:not([data-col="${FEITO}"])`);
      const idsFeitas = ordem(`[data-col="${FEITO}"]`);
      abertas.sort((a, b) => idsAbertas.indexOf(a.id) - idsAbertas.indexOf(b.id));
      feitas.sort((a, b) => idsFeitas.indexOf(a.id) - idsFeitas.indexOf(b.id));
      desenhar();
      await salvarOrdem();
    } catch (err) { erro(err); desenhar(); }
  });

  window.addEventListener('resize', () => { if (!arrasto && !document.querySelector('.editando, .nome-campo')) desenhar(); });

  Vinco.ready(async () => {
    try { [colunas, abertas, feitas] = await Promise.all([storeColunas.list(), storeAbertas.list(), storeFeitas.list()]); } catch (e) { erro(e); }
    desenhar();
    formulario().focus();
  });
})();
