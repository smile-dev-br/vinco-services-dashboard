# Vinco Post-it

Notas rápidas e coloridas, salvas no Vinco.

Vem com o Vinco e atualiza junto com ele.

## Como usar

1. Abra **Configurações → Plugins** e ligue o **Vinco Post-it**.
2. Aparece o item **Post-it** no menu, logo abaixo de **Favoritos**, com o número de notas. No celular, ele aparece na barra de atalhos do topo.
3. Clique em **Nova nota** e escreva. **A nota salva sozinha** enquanto você digita.

| Quero… | Como |
|---|---|
| Trocar a cor | Clique num dos quadradinhos no rodapé da nota (amarelo, coral, verde, azul ou branco) |
| Mudar a ordem | Arraste a nota pela faixa de cima (as duas linhas) |
| Achar uma nota | Use o campo **Buscar nas notas…** |
| Apagar | Clique na lixeira. Se a nota tiver texto, o Vinco pede confirmação. |

## Onde as notas ficam

- No banco do Vinco, no espaço próprio do plugin (coleção `notas`).
- Entram na cópia `.vinco` (Configurações → Salvar e restaurar).
- Desligar o plugin **não apaga** as notas: ao religar, elas voltam.

## Como ele é feito

O Post-it foi feito só com o que o Vinco oferece a **qualquer** plugin, incluindo os instalados por `.zip`. A página dele roda isolada e guarda as notas pelo SDK (`plugin-sdk.js`). Por isso ele também serve de exemplo para quem quiser criar um plugin. Veja [Plugins do Vinco](../README.md).

```
vinco-post-it/
├── plugin.json   ← nome, ícone e a página (com o contador de notas no menu)
├── index.html    ← a página: carrega o SDK, o visual do Vinco e o script
├── post-it.css   ← o papel colorido com a orelha dobrada
└── post-it.js    ← criar, salvar, colorir, buscar, ordenar e apagar notas
```
