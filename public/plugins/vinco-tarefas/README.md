# Vinco Tarefas

Uma lista simples de tarefas, salva no Vinco.

Vem com o Vinco e atualiza junto com ele.

## Como usar

1. Abra **Configurações → Plugins** e ligue o **Vinco Tarefas**.
2. Aparece o item **Tarefas** no menu, logo abaixo de **Favoritos**, com o número de tarefas **abertas**. No celular, ele aparece na barra de atalhos do topo.
3. Escreva no campo **Adicionar tarefa…** e aperte **Enter**.

| Quero… | Como |
|---|---|
| Concluir | Clique no quadradinho. A tarefa vai para **Concluídas**, com a data. |
| Reabrir | Em **Concluídas**, clique no quadradinho de novo |
| Editar o texto | Clique no texto. **Enter** salva, **Esc** cancela. |
| Mudar a ordem | Arraste pela alça (os pontinhos) à esquerda da tarefa |
| Apagar | Clique na lixeira |
| Limpar as concluídas | Abra **Concluídas** e clique em **Limpar concluídas** (pede confirmação) |

## Onde as tarefas ficam

- No banco do Vinco, no espaço próprio do plugin: as abertas na coleção `abertas` e as concluídas em `feitas`.
- Entram na cópia `.vinco` (Configurações → Salvar e restaurar).
- Desligar o plugin **não apaga** as tarefas: ao religar, elas voltam.

## Como ele é feito

Como o [Vinco Post-it](../vinco-post-it/README.md), ele usa só o que o Vinco oferece a **qualquer** plugin: a página roda isolada e guarda os dados pelo SDK (`plugin-sdk.js`). Veja [Plugins do Vinco](../README.md).

```
vinco-tarefas/
├── plugin.json   ← nome, ícone e a página (com o contador de abertas no menu)
├── index.html    ← a página: carrega o SDK, o visual do Vinco e o script
├── tarefas.css   ← a lista num cartão do Vinco
└── tarefas.js    ← adicionar, concluir, reabrir, editar, ordenar, apagar e limpar
```
