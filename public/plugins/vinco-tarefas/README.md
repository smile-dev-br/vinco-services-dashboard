# Vinco Tarefas

Um quadro Kanban de tarefas, salvo no Vinco.

Vem com o Vinco e atualiza junto com ele.

## Como usar

1. Abra **Configurações → Plugins** e ligue o **Vinco Tarefas**.
2. Aparece o item **Tarefas** no menu, logo abaixo de **Favoritos**, com o número de tarefas **abertas**. No celular, ele aparece na barra de atalhos do topo.
3. Escreva no campo **Adicionar tarefa…** e aperte **Enter**. Toda tarefa nova entra em **TO-DO**.

### Texto curto, texto longo e Markdown

Você escreve em **Markdown**, numa caixa de texto simples (sem editor nem botões). O texto é guardado exatamente como você escreveu e o cartão mostra ele formatado: `# título`, `**negrito**`, `*itálico*`, listas, `- [ ]` / `- [x]`, `` `código` ``, `> citação`, tabelas e links. Cada quebra de linha continua sendo uma quebra de linha.

- **Links**: endereços soltos (`https://…`) e `[texto](https://…)` viram links e abrem numa aba nova. Clicar no resto do texto abre a edição, sempre com o Markdown original.
- HTML escrito no texto aparece como texto (não roda).
- **Uma linha**: o campo é uma linha só. **Enter** adiciona.
- **Texto longo**: o campo vira uma caixa de texto simples quando você cola um texto com quebras de linha, aperta **Shift+Enter** ou passa de 100 caracteres. Nessa caixa, **Enter** quebra a linha e **Ctrl+Enter** adiciona. Se você apagar tudo, ela volta a ser uma linha.
- Cartões com texto muito longo mostram o começo e o botão **Ver tudo**.

### Colunas

| Coluna | Como funciona |
|---|---|
| **TO-DO** | Sempre existe. Tudo o que é criado entra aqui. |
| **As suas** (ex: Pendente de Aprovação, Em execução) | Clique em **Nova coluna**. Clique no nome para renomear; use as setas para mudar de lugar; a lixeira apaga a coluna e as tarefas dela voltam para TO-DO. |
| **Concluído** | Só aparece quando tem tarefas. Não pode ser criada nem renomeada. A lixeira limpa as concluídas (pede confirmação). |

### Tarefas

| Quero… | Como |
|---|---|
| Concluir | Clique no quadradinho. A tarefa vai na hora para **Concluído**, com a data. |
| Reabrir | Clique no quadradinho de novo: ela volta para a coluna de onde veio. |
| Mudar de coluna ou de ordem | Arraste pela alça (os pontinhos) à esquerda. Arrastar para **Concluído** conclui; arrastar de lá reabre. |
| Editar o texto | Clique no texto. **Enter** salva (ou **Ctrl+Enter** no texto longo), **Esc** cancela. |
| Apagar | Clique na lixeira do cartão |

## Onde as tarefas ficam

- No banco do Vinco, no espaço próprio do plugin: as abertas na coleção `abertas` (com a coluna), as concluídas em `feitas` e as suas colunas em `colunas`. TO-DO e Concluído não são guardadas: são fixas.
- Tarefas da versão 1 (lista simples) aparecem sozinhas: as abertas em TO-DO e as concluídas em Concluído.
- Entram na cópia `.vinco` (Configurações → Salvar e restaurar).
- Desligar o plugin **não apaga** as tarefas: ao religar, elas voltam.

## Como ele é feito

Como o [Vinco Post-it](../vinco-post-it/README.md), ele usa só o que o Vinco oferece a **qualquer** plugin: a página roda isolada, guarda os dados pelo SDK (`plugin-sdk.js`), formata o texto com o `/markdown.js` do Vinco e abre links com `Vinco.open`. Veja [Plugins do Vinco](../README.md).

```
vinco-tarefas/
├── plugin.json   ← nome, ícone e a página (com o contador de abertas no menu)
├── index.html    ← a página: carrega o SDK, o visual do Vinco e o script
├── tarefas.css   ← o quadro e os cartões no visual do Vinco
└── tarefas.js    ← adicionar, colunas, concluir, reabrir, editar, arrastar e apagar
```
