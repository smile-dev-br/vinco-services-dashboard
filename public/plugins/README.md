# Plugins do Vinco

Plugins acrescentam ferramentas ao Vinco sem mexer no código dele, como as extensões de um navegador.

- Você liga e desliga cada plugin em **Configurações → Plugins**.
- **Desligado, um plugin não muda nada no painel.** O Vinco funciona exatamente igual com ou sem ele.
- Cada plugin tem o seu próprio modal. Clique no nome do plugin para abrir e configurar.
- Se um plugin der erro, o Vinco mostra um aviso e continua funcionando normalmente.
- Plugins de outras pessoas são instalados por um arquivo **`.zip`** e rodam **isolados**: não enxergam o painel, os seus dados nem o seu computador.

## Plugins que vêm com o Vinco

| Plugin | O que faz |
|---|---|
| [Vinco Post-it](vinco-post-it/README.md) | Notas rápidas e coloridas, num item do menu abaixo de Favoritos |
| [Vinco Tarefas](vinco-tarefas/README.md) | Quadro Kanban de tarefas (TO-DO, colunas suas e Concluído), num item do menu abaixo de Favoritos |
| [Vinco Docker](vinco-docker/README.md) | Mostra o projeto do próprio Vinco na lista do Docker, no modo simplificado ou completo |
| [Vinco Atualização](vinco-update/README.md) | Procura uma versão nova do Vinco no GitHub e atualiza com um clique |

Estes plugins ficam nesta pasta (`public/plugins/`) e **atualizam junto com o Vinco**: não é preciso atualizar nenhum deles separado.

## Os dois tipos de plugin

| | Plugin com página | Plugin de sistema |
|---|---|---|
| Quem pode fazer | **Qualquer pessoa** | Só os que vêm com o Vinco |
| Como instala | Arquivo `.zip`, em Configurações → Plugins | Já vem na pasta `public/plugins/` |
| Onde aparece | Um item no menu, abaixo de Favoritos, com uma tela própria | No modal do plugin e onde ele age (ex: a lista do Docker) |
| O que pode fazer | Mostrar a própria tela e guardar os próprios dados no Vinco | Usar permissões de sistema (Docker, atualização) |
| Exemplo | [Vinco Post-it](vinco-post-it/), [Vinco Tarefas](vinco-tarefas/) | [Vinco Docker](vinco-docker/), [Vinco Atualização](vinco-update/) |

Se você quer criar um plugin para compartilhar, faça um **plugin com página**.

**Exemplo pronto:** [`vinco-demo.zip`](vinco-demo.zip), nesta pasta. É um plugin pequeno e comentado (uma lista de recados) que usa o cofre, os avisos, a confirmação, os alertas do sino e o tema. Instale para ver funcionando, ou descompacte para usar de modelo. Dentro dele, o plugin se chama `demo`, porque nomes começando com `vinco-` são reservados aos plugins que vêm com o Vinco.

---

## Criar um plugin com página

### Estrutura

```
meu-plugin/
├── plugin.json   ← quem é o plugin: nome, versão, ícone e a página
├── index.html    ← a página do plugin
└── …             ← os seus .js, .css, imagens (opcional)
```

O nome da pasta tem de ser igual ao `id` do plugin.

### plugin.json

```json
{
  "id": "meu-plugin",
  "name": "Meu Plugin",
  "version": "1.0.0",
  "description": "Uma frase dizendo o que o plugin faz.",
  "author": "Seu nome",
  "icon": "note",
  "page": { "file": "index.html", "title": "Meu Plugin", "icon": "note", "badge": "itens" }
}
```

| Campo | Obrigatório | Regra |
|---|---|---|
| `id` | sim | Letras minúsculas, números e hífen, de 2 a 41 caracteres, começando com letra ou número. Igual ao nome da pasta. Não pode começar com `vinco-`: esse começo é reservado aos plugins que vêm com o Vinco. |
| `name` | não | Nome que aparece na lista de plugins (até 60 caracteres). Sem ele, aparece o `id`. |
| `version` | não | Versão (até 20 caracteres). Padrão: `1.0.0`. |
| `description` | não | Aparece na lista de plugins e no modal (até 300 caracteres). |
| `author` | não | Aparece no rodapé do modal (até 60 caracteres). |
| `icon` | não | Ícone do plugin na lista (veja "Ícones"). Padrão: `plug`. |
| `page.file` | **sim** | A página do plugin, um arquivo `.html` do próprio plugin. |
| `page.title` | não | Nome do item no menu (até 40 caracteres). Padrão: o `name`. |
| `page.icon` | não | Ícone do item no menu. Padrão: o `icon`. |
| `page.badge` | não | Nome de uma coleção de dados do plugin. O menu mostra quantos itens ela tem (o Vinco Post-it usa `notas`). |
| `defaults` | não | Valores fixos que a página recebe em `info.plugin.settings` (só leitura). |

Campos de plugin de sistema (`main` e `permissions`) são **ignorados** num plugin instalado por `.zip`.

### index.html

```html
<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/plugin-sdk.css">   <!-- cores, fontes e componentes do Vinco -->
  <link rel="stylesheet" href="meu-plugin.css">
</head>
<body>
  <button class="v-btn v-btn-primary" id="novo">Novo item</button>
  <ul id="lista"></ul>

  <script src="/plugin-sdk.js"></script>             <!-- a ponte com o Vinco -->
  <script src="meu-plugin.js"></script>
</body>
</html>
```

### meu-plugin.js

```js
const itens = Vinco.store('itens');   // uma coleção de dados do plugin

Vinco.ready(async (info) => {
  // info.plugin = { id, name, version, settings }   info.theme = 'light' | 'dark'
  const lista = await itens.list();   // [{ id, data, position, updated_at }]
  mostrar(lista);
});

document.getElementById('novo').addEventListener('click', async () => {
  const novo = await itens.put(null, { texto: 'Olá' });   // sem id: cria um novo
  Vinco.toast('Item criado');
});
```

### O SDK (`/plugin-sdk.js`)

| Item | Para quê |
|---|---|
| `Vinco.ready(fn)` | Chama `fn(info)` quando a ponte com o Vinco estiver pronta. **Comece por aqui.** |
| `Vinco.store(coleção)` | Abre uma coleção de dados do plugin (nome com letras, números, `_` e `-`, até 40 caracteres) |
| `await coleção.list()` | Lista os itens, na ordem salva: `[{ id, data, position, updated_at }]` |
| `await coleção.put(id, data)` | Cria ou altera um item e devolve `{ id, data }`. Sem `id`, cria um novo. Itens novos vão para o começo. |
| `await coleção.remove(id)` | Apaga um item |
| `await coleção.order([ids…])` | Salva a ordem dos itens |
| `await Vinco.toast(texto, 'err')` | Aviso rápido no canto da tela do Vinco (`'err'` para erro) |
| `await Vinco.confirm({ title, text, ok, danger })` | Pede confirmação no modal do Vinco. Devolve `true` ou `false`. |
| `await Vinco.notify({ title, text, level })` | Manda um alerta para o sino do Vinco. `level`: `info`, `ok`, `warn` ou `err`. Até 30 por hora. Clicar no alerta abre a página do plugin. |
| `await Vinco.open(url)` | Abre um endereço `http`/`https` numa aba nova. A página isolada não consegue abrir links sozinha: use isto no clique. |
| `Vinco.onTheme(fn)` | Avisa quando o tema do Vinco muda. O SDK já aplica o tema sozinho. |
| `Vinco.newId()` | Gera um id novo para um item |

Tudo que guarda dados devolve uma Promise e falha com uma mensagem se algo der errado. Use `try/catch` e mostre o erro com `Vinco.toast(…, 'err')`.

**Markdown**: a página também pode carregar `<script src="/markdown.js"></script>`, o mesmo renderizador da Documentação, e usar `renderMarkdown(texto)`. Ele escapa todo HTML do texto, então o resultado pode ir para `innerHTML`. Links abrem com `Vinco.open` (veja o [Vinco Tarefas](vinco-tarefas/tarefas.js)).

### O visual (`/plugin-sdk.css`)

Traz as cores e as fontes do Vinco, com tema claro e escuro, mais estas classes:

| Classe | Uso |
|---|---|
| `v-btn`, `v-btn-primary`, `v-btn-danger` | Botões |
| `v-icon-btn` | Botão só com ícone |
| `v-input` | Campo de texto |
| `v-card` | Cartão com a "orelha" dobrada do Vinco |
| `v-muted`, `v-subtle` | Texto secundário |
| `v-empty` | Mensagem de "nada aqui ainda" |

As cores estão em variáveis CSS, como `var(--accent)`, `var(--surface)`, `var(--text)` e `var(--border)`. O fundo da página é transparente: o fundo do Vinco aparece por trás.

### O que a página do plugin não pode fazer (de propósito)

A página roda isolada, num `iframe` com `sandbox`. Por isso ela **não consegue**:

- ler ou mudar a tela do Vinco;
- falar direto com o servidor do Vinco (o Vinco recusa pedidos que não vêm do próprio painel);
- ler os cookies ou o armazenamento do navegador do Vinco;
- ler ou mudar os dados de outro plugin: o Vinco sempre usa o plugin dono da página, não o que a mensagem diz;
- abrir janelas ou navegar a página do Vinco.

### Limites

| Limite | Valor |
|---|---|
| Tamanho de um item (`data`, em JSON) | 100 KB |
| Itens por plugin (todas as coleções) | 5000 |
| Tamanho do plugin descompactado | 5 MB |
| Tamanho do `.zip` | 6 MB |
| Arquivos no `.zip` | 300 |
| Tipos de arquivo aceitos | `.html` `.js` `.css` `.json` `.svg` `.png` `.jpg` `.jpeg` `.webp` `.gif` `.woff2` `.md` `.txt` |

Arquivos e pastas começando com `.` não são aceitos.

---

## Empacotar, instalar e remover

### Empacotar

Compacte a pasta do plugin num `.zip`. O `plugin.json` pode ficar na raiz do `.zip` ou dentro de uma única pasta:

```bash
cd meu-plugin
zip -r ../meu-plugin.zip .
```

Pronto: é só compartilhar o `meu-plugin.zip`.

### Instalar

1. **Configurações → Plugins → Instalar plugin (.zip)…**
2. Escolha o arquivo. O Vinco confere o conteúdo e recusa, com o motivo, um `.zip` que não siga as regras deste documento.
3. Ligue o plugin. O item dele aparece no menu, abaixo de Favoritos.

Os plugins instalados ficam na pasta de dados do Vinco (`data/plugins/`), então **sobrevivem às atualizações do Vinco**.

### Atualizar um plugin instalado

Instale o `.zip` da versão nova: ele substitui a anterior e mantém os dados.

### Remover

Abra o plugin em **Configurações → Plugins** e clique em **Remover plugin**. Os arquivos do plugin e os dados que ele guardou são apagados. Os plugins que vêm com o Vinco não podem ser removidos, só desligados.

---

## Plugin de sistema (só os que vêm com o Vinco)

Um plugin de sistema roda dentro do próprio painel, sem isolamento. Por isso, **só os plugins que vêm com o Vinco** podem ser desse tipo: num plugin instalado por `.zip`, o campo `main` é ignorado.

```
vinco-docker/
├── plugin.json   ← com "main" e, se precisar, "permissions" e "defaults"
└── plugin.js     ← o que ele mostra no modal e o que faz
```

### plugin.json (campos a mais)

| Campo | Regra |
|---|---|
| `main` | Arquivo JavaScript do plugin, na mesma pasta (só letras, números, `.`, `_` e `-`, terminando em `.js`) |
| `defaults` | As configurações do plugin e os valores iniciais. **Só as chaves que estão aqui são salvas.** |
| `permissions` | Acessos especiais ao sistema (veja "Permissões") |

### plugin.js

```js
Vinco.define('meu-plugin', {
  // Devolve o HTML do corpo do modal. "plugin" traz enabled, settings, name, version…
  render(plugin) {
    return `
      <p class="plug-text">Escolha uma cor:</p>
      <input name="cor" value="${Vinco.esc(plugin.settings.cor)}">
    `;
  },

  // Liga os eventos do modal. "root" é o corpo do modal; "ctx" traz as ações do Vinco.
  bind(root, plugin, ctx) {
    root.addEventListener('change', async (e) => {
      if (e.target.name !== 'cor') return;
      await ctx.save({ cor: e.target.value });
      ctx.toast('Cor salva');
    });
  },

  // Opcional: chamado quando o plugin é ligado, desligado ou tem a configuração salva.
  async changed(plugin, ctx) {},
});
```

As três funções são opcionais e podem ser `async`. O corpo do modal é recriado a cada abertura, então os eventos ligados no `bind` não se acumulam.

| Função | Quando é chamada | Recebe |
|---|---|---|
| `render(plugin)` | Ao abrir o modal | o plugin, com `id`, `name`, `version`, `enabled` e `settings` |
| `bind(root, plugin, ctx)` | Logo depois do `render` | o elemento do corpo do modal, o plugin e o `ctx` |
| `changed(plugin, ctx)` | Ao ligar, desligar ou salvar a configuração | o plugin já atualizado e o `ctx` |

**`Vinco`** (no `plugin.js`):

| Item | Para quê |
|---|---|
| `Vinco.define(id, def)` | Registra o plugin |
| `Vinco.icon(nome)` | Devolve o SVG de um ícone do Vinco |
| `Vinco.esc(texto)` | Escapa um texto para colocar no HTML com segurança. **Use sempre** que mostrar algo vindo da configuração ou do usuário. |
| `Vinco.version` | Versão desta API (hoje, `1`) |

**`ctx`** (recebido em `bind` e `changed`):

| Item | Para quê |
|---|---|
| `await ctx.save({ chave: valor })` | Salva a configuração. Só aceita as chaves de `defaults`, com valores texto (até 500 caracteres), número ou verdadeiro/falso. |
| `ctx.toast(mensagem, 'err')` | Aviso rápido no canto da tela (`'err'` para erro) |
| `await ctx.confirm({ title, text, ok, danger })` | Pede confirmação no modal do Vinco. Devolve `true` ou `false`. |
| `await ctx.notify({ title, text, level })` | Manda um alerta para o sino do Vinco (até 30 por hora) |
| `await ctx.refreshDocker()` | Recarrega a lista do Docker |
| `await ctx.api(caminho, { method, body })` | Fala direto com o servidor do Vinco |
| `ctx.waitForVinco(título, texto)` | Mostra a tela "reconectando" e recarrega a página quando o Vinco voltar |
| `ctx.closeModal()` | Fecha o modal do plugin |

**Classes para o modal:** `plug-text` (parágrafo), `plug-options` + `plug-option` (opções clicáveis; `checked` na escolhida) e `plug-warn` (caixa de aviso com ícone).

### Permissões

| Permissão | O que libera | Usada por |
|---|---|---|
| `docker-self` | Mostrar e controlar o projeto do próprio Vinco no Docker | Vinco Docker |
| `self-update` | Buscar a versão nova no git e reconstruir o próprio Vinco | Vinco Atualização |

Um plugin instalado por `.zip` que declare uma permissão simplesmente não a recebe.

---

## Configurações e dados salvos

- A configuração de cada plugin e se ele está ligado ficam no banco do Vinco (tabela `plugins`). Os dados guardados pelo SDK ficam na tabela `plugin_data`.
- Tudo isso entra na cópia `.vinco` (Configurações → Salvar e restaurar). O **código** de um plugin instalado por `.zip` não entra: guarde o `.zip` dele.
- Desligar um plugin **não apaga** nada: ao religar, tudo volta como estava. Só **Remover plugin** apaga os dados.

## Ícones

`search` `plus` `x` `sun` `moon` `refresh` `star` `more` `edit` `trash` `copy` `external` `play` `stop` `restart` `box` `layers` `book` `file` `filetext` `folder` `users` `video` `link` `globe` `grid` `settings` `up` `down` `check` `checkcircle` `alert` `pulse` `clock` `server` `home` `briefcase` `code` `calendar` `mail` `chat` `terminal` `database` `cloud` `shield` `chart` `wallet` `menu` `download` `upload` `plug` `chevron` `note` `checklist` `tree`.
