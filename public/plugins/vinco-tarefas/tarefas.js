// Vinco Tarefas: lista simples. Usa só o SDK público do Vinco (plugin-sdk.js).
// Duas coleções: "abertas" (contada no menu) e "feitas". Cada tarefa = { texto, concluida_em? }.
(() => {
  const abertas = Vinco.store('abertas');
  const feitas = Vinco.store('feitas');
  const ui = (id) => document.getElementById(id);
  let listaAbertas = [];
  let listaFeitas = [];

  const CHECK = '<svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>';
  const LIXO = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
  const quando = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(+d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };

  function item(t, feita) {
    const li = document.createElement('li');
    li.className = `tarefa${feita ? ' feita' : ''}`;
    li.dataset.id = t.id;
    li.innerHTML = `
      <span class="alca" title="Arraste para mudar a ordem"></span>
      <button type="button" class="marcar" aria-label="${feita ? 'Reabrir' : 'Concluir'}">${CHECK}</button>
      <span class="texto" title="Clique para editar"></span>
      ${feita && t.data?.concluida_em ? `<span class="quando">${quando(t.data.concluida_em)}</span>` : ''}
      <button type="button" class="apagar" aria-label="Apagar tarefa">${LIXO}</button>`;
    li.querySelector('.texto').textContent = t.data?.texto || '';
    return li;
  }

  function desenhar() {
    ui('abertas').replaceChildren(...listaAbertas.map((t) => item(t, false)));
    ui('feitas').replaceChildren(...listaFeitas.map((t) => item(t, true)));
    ui('vazio').hidden = listaAbertas.length > 0;
    ui('blocoFeitas').hidden = listaFeitas.length === 0;
    ui('tituloFeitas').textContent = `Concluídas (${listaFeitas.length})`;
    const n = listaAbertas.length;
    ui('resumo').textContent = n ? `${n} ${n === 1 ? 'aberta' : 'abertas'}` : '';
  }

  const erro = (e) => Vinco.toast(e.message, 'err');

  ui('nova').addEventListener('submit', async (e) => {
    e.preventDefault();
    const texto = ui('texto').value.trim();
    if (!texto) return;
    try {
      const r = await abertas.put(null, { texto });
      listaAbertas.unshift({ id: r.id, data: r.data });
      ui('texto').value = '';
      desenhar();
    } catch (err) { erro(err); }
  });

  // Concluir / reabrir: a tarefa passa de uma coleção para a outra com o mesmo id
  async function mover(id, deFeitas) {
    const origem = deFeitas ? listaFeitas : listaAbertas;
    const t = origem.find((x) => x.id === id);
    if (!t) return;
    const data = deFeitas ? { texto: t.data.texto } : { texto: t.data.texto, concluida_em: new Date().toISOString() };
    try {
      await (deFeitas ? abertas : feitas).put(id, data);
      await (deFeitas ? feitas : abertas).remove(id);
      if (deFeitas) { listaFeitas = listaFeitas.filter((x) => x.id !== id); listaAbertas.unshift({ id, data }); }
      else { listaAbertas = listaAbertas.filter((x) => x.id !== id); listaFeitas.unshift({ id, data }); }
      desenhar();
    } catch (err) { erro(err); }
  }

  // Editar o texto: clique no texto, Enter salva, Esc cancela
  function editar(li) {
    const feita = li.classList.contains('feita');
    const t = (feita ? listaFeitas : listaAbertas).find((x) => x.id === li.dataset.id);
    const span = li.querySelector('.texto');
    const input = document.createElement('input');
    input.className = 'v-input editar';
    input.maxLength = 300;
    input.value = t.data.texto;
    span.replaceWith(input);
    input.focus();
    input.select();
    let feito = false;
    const fim = async (salvar) => {
      if (feito) return;
      feito = true;
      const novo = input.value.trim();
      if (salvar && novo && novo !== t.data.texto) {
        t.data = { ...t.data, texto: novo };
        try { await (feita ? feitas : abertas).put(t.id, t.data); } catch (err) { erro(err); }
      }
      desenhar();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); fim(true); }
      if (e.key === 'Escape') fim(false);
    });
    input.addEventListener('blur', () => fim(true));
  }

  document.addEventListener('click', async (e) => {
    const li = e.target.closest('.tarefa');
    if (!li) return;
    const feita = li.classList.contains('feita');
    if (e.target.closest('.marcar')) return mover(li.dataset.id, feita);
    if (e.target.closest('.texto')) return editar(li);
    if (e.target.closest('.apagar')) {
      try {
        await (feita ? feitas : abertas).remove(li.dataset.id);
        if (feita) listaFeitas = listaFeitas.filter((x) => x.id !== li.dataset.id);
        else listaAbertas = listaAbertas.filter((x) => x.id !== li.dataset.id);
        desenhar();
      } catch (err) { erro(err); }
    }
  });

  ui('limpar').addEventListener('click', async () => {
    const n = listaFeitas.length;
    if (!n || !(await Vinco.confirm({ title: `Limpar ${n} ${n === 1 ? 'tarefa concluída' : 'tarefas concluídas'}?`, ok: 'Limpar' }))) return;
    try {
      for (const t of listaFeitas) await feitas.remove(t.id);
      listaFeitas = [];
      desenhar();
    } catch (err) { erro(err); }
  });

  /* Arrastar pela alça para ordenar as abertas */
  let arrasto = null;
  ui('abertas').addEventListener('pointerdown', (e) => {
    const alca = e.target.closest('.alca');
    if (!alca || e.button !== 0) return;
    e.preventDefault();
    const li = alca.closest('.tarefa');
    const r = li.getBoundingClientRect();
    const fantasma = li.cloneNode(true);
    fantasma.classList.add('fantasma');
    fantasma.style.width = `${r.width}px`;
    document.body.appendChild(fantasma);
    li.classList.add('arrastando');
    document.body.classList.add('movendo');
    arrasto = { li, fantasma, dx: e.clientX - r.left, dy: e.clientY - r.top, antes: ordem().join() };
    mexer(e);
  });
  const ordem = () => [...ui('abertas').children].map((x) => x.dataset.id);
  function mexer(e) {
    if (!arrasto) return;
    arrasto.fantasma.style.transform = `translate(${e.clientX - arrasto.dx}px, ${e.clientY - arrasto.dy}px)`;
    const alvo = document.elementFromPoint(e.clientX, e.clientY)?.closest('#abertas .tarefa');
    if (alvo && alvo !== arrasto.li) {
      const lista = [...ui('abertas').children];
      if (lista.indexOf(arrasto.li) < lista.indexOf(alvo)) alvo.after(arrasto.li); else alvo.before(arrasto.li);
    }
  }
  window.addEventListener('pointermove', mexer);
  window.addEventListener('pointerup', async () => {
    if (!arrasto) return;
    const { li, fantasma, antes } = arrasto;
    arrasto = null;
    fantasma.remove();
    li.classList.remove('arrastando');
    document.body.classList.remove('movendo');
    const ids = ordem();
    if (ids.join() === antes) return;
    listaAbertas.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    try { await abertas.order(ids); } catch (err) { erro(err); }
  });

  Vinco.ready(async () => {
    try { [listaAbertas, listaFeitas] = await Promise.all([abertas.list(), feitas.list()]); } catch (e) { erro(e); }
    desenhar();
    ui('texto').focus();
  });
})();
