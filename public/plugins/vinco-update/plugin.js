// Plugin "Vinco Atualização": mostra a versão instalada, procura uma nova no GitHub e atualiza.
// O git e a reconstrução rodam num container auxiliar (o Vinco não consegue se recriar por dentro).
(() => {
  const esc = (v) => Vinco.esc(v);
  const when = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(+d) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  };
  const commit = (c) => `<li><code>${esc(c.hash)}</code><span>${esc(c.subject)}</span><small>${esc(when(c.date))}</small></li>`;

  function statusHtml(st) {
    if (!st) return '';
    if (!st.repo) {
      return `<div class="plug-warn">${Vinco.icon('alert')}<div><strong>Esta instalação não usa git.</strong>
        Para atualizar, rode o instalador de novo: ele baixa a versão nova e mantém a sua configuração.</div></div>`;
    }
    const head = st.head ? `<p class="upd-current">Versão instalada: <code>${esc(st.head.hash)}</code> · ${esc(st.head.subject)} <small>${esc(when(st.head.date))}</small></p>` : '';
    if (st.error) {
      return `${head}<div class="plug-warn">${Vinco.icon('alert')}<div><strong>${esc(st.error)}</strong>${st.detail ? `<pre class="upd-detail">${esc(st.detail)}</pre>` : ''}</div></div>`;
    }
    if (st.behind === undefined) return head;
    if (!st.behind) return `${head}<p class="upd-ok">${Vinco.icon('checkcircle')}O Vinco já está na versão mais nova.</p>`;
    const blocks = [];
    if (st.dirty) blocks.push('Há alterações nos arquivos do Vinco nesta pasta. Para não perdê-las, a atualização não vai rodar.');
    if (st.ahead) blocks.push('Esta pasta tem versões que não estão no GitHub. Atualize pelo git.');
    return `${head}
      <p class="upd-new"><strong>${st.behind} ${st.behind === 1 ? 'novidade' : 'novidades'}</strong> no GitHub:</p>
      <ul class="upd-commits">${st.commits.map(commit).join('')}</ul>
      ${st.extras ? `<div class="plug-warn">${Vinco.icon('alert')}<div>Esta versão também muda o <strong>ícone ao lado do relógio</strong> ou o <strong>app de janela</strong>.
        Depois de atualizar, rode <code>./install.sh</code> na pasta do Vinco para atualizar os dois.</div></div>` : ''}
      ${blocks.map((t) => `<div class="plug-warn">${Vinco.icon('alert')}<div>${esc(t)}</div></div>`).join('')}
      ${blocks.length ? '' : `<button type="button" class="btn btn-primary" data-upd="run">${Vinco.icon('download')}Atualizar agora</button>`}`;
  }

  Vinco.define('vinco-update', {
    render(plugin) {
      return `
        <p class="plug-text">Procura uma versão nova do Vinco no GitHub (branch <code>${esc(plugin.settings.branch)}</code>) e atualiza com um clique.
        O painel sai do ar por alguns segundos durante a atualização e volta sozinho.</p>
        ${plugin.enabled ? `
          <div class="upd-status" data-upd-status><p class="plug-text">Carregando…</p></div>
          <div class="upd-actions"><button type="button" class="btn btn-ghost" data-upd="check">${Vinco.icon('refresh')}Procurar atualização</button></div>`
        : '<p class="plug-text"><strong>Ligue o plugin</strong> (botão no rodapé) para procurar atualizações.</p>'}
        <details class="upd-more">
          <summary>Como funciona</summary>
          <p class="plug-text">O Vinco busca a versão nova com <code>git</code> e se reconstrói com <code>docker compose up -d --build</code>, os dois num container auxiliar.
          Funciona quando o Vinco foi instalado com git e o repositório no GitHub é público. Alterações locais nos arquivos do Vinco bloqueiam a atualização,
          para nada ser perdido. O ícone ao lado do relógio e o app de janela ficam fora do Docker: quando a versão nova muda esses dois, o plugin avisa para rodar o instalador.</p>
        </details>`;
    },
    async bind(root, plugin, ctx) {
      if (!plugin.enabled) return;
      const box = root.querySelector('[data-upd-status]');
      const btn = root.querySelector('[data-upd="check"]');
      const load = async (check) => {
        btn.disabled = true;
        if (check) box.innerHTML = '<p class="plug-text">Procurando no GitHub…</p>';
        try { box.innerHTML = statusHtml(await ctx.api(`/api/update/status${check ? '?check=1' : ''}`)); }
        catch (e) { box.innerHTML = `<div class="plug-warn">${Vinco.icon('alert')}<div>${esc(e.message)}</div></div>`; }
        btn.disabled = false;
      };
      root.addEventListener('click', async (e) => {
        const b = e.target.closest('[data-upd]');
        if (!b) return;
        if (b.dataset.upd === 'check') return load(true);
        if (!(await ctx.confirm({ title: 'Atualizar o Vinco agora?', text: 'O painel sai do ar por alguns segundos e volta sozinho com a versão nova.', ok: 'Atualizar', danger: false }))) return;
        b.disabled = true;
        b.textContent = 'Atualizando…';
        try {
          const r = await ctx.api('/api/update/run', { method: 'POST' });
          ctx.closeModal();
          ctx.waitForVinco('Atualizando o Vinco…', r.extras
            ? 'Depois que ele voltar, rode ./install.sh na pasta do Vinco para atualizar também o ícone e o app.'
            : 'A tela volta sozinha com a versão nova.');
        } catch (err) {
          ctx.toast(err.message, 'err');
          load(true);
        }
      });
      load(false);
    },
  });
})();
