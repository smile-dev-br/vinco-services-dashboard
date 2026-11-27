// Post-it: notas rápidas. Usa só o que o Vinco oferece a qualquer plugin (plugin-sdk.js):
// os dados ficam na coleção "notas" do cofre do plugin. Cada nota = { texto, cor }.
(() => {
  const notas = Vinco.store('notas');
  const CORES = { amarelo: '#F7DFA6', coral: '#FFB3AE', verde: '#C6E6D2', azul: '#BDE3F2', branco: '#FAFAFA' };
  const grade = document.getElementById('grade');
  const busca = document.getElementById('busca');
  let itens = [];
  const timers = new Map();

  const quando = (iso) => {
    const d = new Date(String(iso).replace(' ', 'T') + (String(iso).includes('Z') ? '' : 'Z'));
    return Number.isNaN(+d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  };

  function cartao(item) {
    const el = document.createElement('article');
    el.className = 'nota';
    el.dataset.id = item.id;
    el.dataset.cor = CORES[item.data?.cor] ? item.data.cor : 'amarelo';
    el.innerHTML = `
      <div class="alca" title="Arraste para mudar a ordem"></div>
      <textarea placeholder="Escreva aqui…" aria-label="Texto da nota"></textarea>
      <div class="rodape">
        <div class="cores">${Object.entries(CORES).map(([n, c]) => `<button type="button" class="cor" style="--c:${c}" data-cor="${n}" aria-label="Cor ${n}" aria-pressed="${n === el.dataset.cor}"></button>`).join('')}</div>
        <span class="quando">${quando(item.updated_at)}</span>
        <button type="button" class="apagar" aria-label="Apagar nota"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg></button>
      </div>`;
    const ta = el.querySelector('textarea');
    ta.value = item.data?.texto || '';
    requestAnimationFrame(() => ajustar(ta));
    return el;
  }

  function ajustar(ta) { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; }

  function desenhar() {
    grade.replaceChildren(...itens.map(cartao));
    filtrar();
  }

  function filtrar() {
    const q = busca.value.trim().toLowerCase();
    let visiveis = 0;
    grade.querySelectorAll('.nota').forEach((el) => {
      const ok = !q || el.querySelector('textarea').value.toLowerCase().includes(q);
      el.classList.toggle('escondida', !ok);
      if (ok) visiveis++;
    });
    document.getElementById('vazio').hidden = itens.length > 0;
    document.getElementById('total').textContent = itens.length
      ? (q ? `${visiveis} de ${itens.length}` : `${itens.length} ${itens.length === 1 ? 'nota' : 'notas'}`) : '';
  }

  const dados = (el) => ({ texto: el.querySelector('textarea').value, cor: el.dataset.cor });

  // Salva um pouco depois de parar de digitar
  function salvarDepois(el) {
    clearTimeout(timers.get(el.dataset.id));
    timers.set(el.dataset.id, setTimeout(() => salvar(el), 500));
  }
  async function salvar(el) {
    timers.delete(el.dataset.id);
    try {
      await notas.put(el.dataset.id, dados(el));
      const item = itens.find((x) => x.id === el.dataset.id);
      if (item) item.data = dados(el);
      el.querySelector('.quando').textContent = quando(new Date().toISOString());
    } catch (e) { Vinco.toast(`Não consegui salvar: ${e.message}`, 'err'); }
  }

  document.getElementById('novo').addEventListener('click', async () => {
    busca.value = '';
    const id = Vinco.newId();
    const item = { id, data: { texto: '', cor: 'amarelo' }, updated_at: new Date().toISOString() };
    try {
      await notas.put(id, item.data);
      itens.unshift(item);
      desenhar();
      grade.querySelector(`[data-id="${id}"] textarea`)?.focus();
    } catch (e) { Vinco.toast(e.message, 'err'); }
  });

  busca.addEventListener('input', filtrar);

  grade.addEventListener('input', (e) => {
    if (e.target.tagName !== 'TEXTAREA') return;
    ajustar(e.target);
    salvarDepois(e.target.closest('.nota'));
  });

  grade.addEventListener('click', async (e) => {
    const el = e.target.closest('.nota');
    if (!el) return;
    const cor = e.target.closest('.cor');
    if (cor) {
      el.dataset.cor = cor.dataset.cor;
      el.querySelectorAll('.cor').forEach((b) => b.setAttribute('aria-pressed', b === cor));
      return salvar(el);
    }
    if (e.target.closest('.apagar')) {
      const texto = el.querySelector('textarea').value.trim();
      if (texto && !(await Vinco.confirm({ title: 'Apagar esta nota?', text: texto.length > 120 ? `${texto.slice(0, 120)}…` : texto, ok: 'Apagar' }))) return;
      clearTimeout(timers.get(el.dataset.id));
      try {
        await notas.remove(el.dataset.id);
        itens = itens.filter((x) => x.id !== el.dataset.id);
        el.remove();
        filtrar();
      } catch (err) { Vinco.toast(err.message, 'err'); }
    }
  });

  /* Arrastar pela faixa de cima da nota para mudar a ordem */
  let arrasto = null;
  grade.addEventListener('pointerdown', (e) => {
    const alca = e.target.closest('.alca');
    if (!alca || e.button !== 0) return;
    e.preventDefault();
    const el = alca.closest('.nota');
    const r = el.getBoundingClientRect();
    const fantasma = el.cloneNode(true);
    fantasma.classList.add('fantasma');
    fantasma.style.width = `${r.width}px`;
    document.body.appendChild(fantasma);
    el.classList.add('arrastando');
    document.body.classList.add('movendo');
    arrasto = { el, fantasma, dx: e.clientX - r.left, dy: e.clientY - r.top, antes: ordem().join() };
    mover(e);
  });
  function mover(e) {
    if (!arrasto) return;
    arrasto.fantasma.style.transform = `translate(${e.clientX - arrasto.dx}px, ${e.clientY - arrasto.dy}px) rotate(2deg)`;
    const alvo = document.elementFromPoint(e.clientX, e.clientY)?.closest('.nota');
    if (alvo && alvo !== arrasto.el && !alvo.classList.contains('fantasma')) {
      const lista = [...grade.children];
      if (lista.indexOf(arrasto.el) < lista.indexOf(alvo)) alvo.after(arrasto.el); else alvo.before(arrasto.el);
    }
  }
  const ordem = () => [...grade.querySelectorAll('.nota')].map((n) => n.dataset.id);
  window.addEventListener('pointermove', mover);
  window.addEventListener('pointerup', async () => {
    if (!arrasto) return;
    const { el, fantasma, antes } = arrasto;
    arrasto = null;
    fantasma.remove();
    el.classList.remove('arrastando');
    document.body.classList.remove('movendo');
    const ids = ordem();
    if (ids.join() === antes) return;
    itens.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    try { await notas.order(ids); } catch (err) { Vinco.toast(err.message, 'err'); }
  });

  Vinco.ready(async () => {
    try { itens = await notas.list(); } catch (e) { Vinco.toast(e.message, 'err'); }
    desenhar();
  });
})();
