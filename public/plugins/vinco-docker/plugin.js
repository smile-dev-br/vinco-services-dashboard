// Plugin "Vinco Docker": decide como o projeto do próprio Vinco aparece na lista do Docker.
// Desligado (padrão do Vinco), o projeto fica escondido. Quem aplica a regra é o servidor,
// então a lista, os contadores e o ícone ao lado do relógio seguem a mesma escolha.
Vinco.define('vinco-docker', {
  render(plugin) {
    const mode = plugin.settings.mode === 'full' ? 'full' : 'simple';
    const opt = (value, title, text) => `
      <label class="plug-option${mode === value ? ' checked' : ''}">
        <input type="radio" name="vd-mode" value="${value}"${mode === value ? ' checked' : ''}>
        <span><strong>${title}</strong><small>${text}</small></span>
      </label>`;
    return `
      <p class="plug-text">Escolha como o projeto do Vinco aparece na lista do Docker${plugin.enabled ? '' : ' quando o plugin estiver ligado'}.</p>
      <div class="plug-options">
        ${opt('simple', 'Simplificado', 'Aparece marcado como "este painel", só com Ver logs e Renomear. Não dá para desligar o painel sem querer.')}
        ${opt('full', 'Completo', 'Aparece como qualquer outro projeto, com todas as ações: reiniciar, subir com build, parar, derrubar.')}
      </div>
      <div class="plug-warn" data-vd-warn${mode === 'full' ? '' : ' hidden'}>
        ${Vinco.icon('alert')}
        <div><strong>O projeto pode quebrar.</strong> Parar ou derrubar desliga o próprio painel, e ele não consegue se religar sozinho:
        para voltar, rode <code>docker compose up -d</code> na pasta do Vinco (ou o instalador).
        Reiniciar e subir com build funcionam: o Vinco usa um container auxiliar e a tela volta sozinha.</div>
      </div>`;
  },
  bind(root, plugin, ctx) {
    root.addEventListener('change', async (e) => {
      if (e.target.name !== 'vd-mode') return;
      root.querySelectorAll('.plug-option').forEach((o) => o.classList.toggle('checked', o.contains(e.target)));
      root.querySelector('[data-vd-warn]').hidden = e.target.value !== 'full';
      await ctx.save({ mode: e.target.value });
      ctx.toast(e.target.value === 'full' ? 'Modo completo' : 'Modo simplificado');
    });
  },
  // Chamado ao ligar ou desligar: a lista do Docker muda na hora
  async changed(plugin, ctx) {
    await ctx.refreshDocker();
  },
});
