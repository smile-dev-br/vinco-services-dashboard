# Vinco

**Seu painel de serviços: links, projetos Docker e documentação no mesmo lugar, rodando no seu computador.**

[Read in English](README.md)

> *Vinco* é a marca que a dobra deixa no papel: a linha que mantém a forma do origami. Aqui, é a página que mantém o seu dia no lugar.

O Vinco é um pequeno app web que você roda no seu computador com o Docker. Ele reúne numa única página:

- **Os sites que você usa todo dia**, organizados em categorias, com favoritos e um indicador de "no ar / fora do ar" para cada link.
- **Os seus containers Docker, detectados automaticamente.** Eles aparecem agrupados por projeto, com o status e as portas clicáveis. Dá também para iniciar, parar e reiniciar containers, e rodar comandos `docker compose` nos seus projetos vendo a saída ao vivo.
- **A sua documentação em Markdown como uma wiki.** Você aponta uma pasta cheia de `.md` e ela abre ao lado do menu, com árvore de pastas, busca e índice. Vídeos, PDFs, JSON e imagens abrem no mesmo lugar.
- **Busca por tudo com `Ctrl + K`.**

Funciona também no celular. E no Linux com GNOME há, como opcionais, um ícone ao lado do relógio e um app com janela própria.

---

## Sumário

1. [O que você precisa](#1-o-que-você-precisa)
2. [Instalação em 5 minutos](#2-instalação-em-5-minutos)
3. [Usando o painel](#3-usando-o-painel)
4. [Projetos Docker](#4-projetos-docker)
5. [Documentação como wiki](#5-documentação-como-wiki)
6. [Abrir no celular](#6-abrir-no-celular)
7. [Extras para Linux/GNOME: ícone ao lado do relógio e app próprio](#7-extras-para-linuxgnome)
8. [Todas as configurações](#8-todas-as-configurações)
9. [Atualizar, parar, fazer backup e desinstalar](#9-atualizar-parar-fazer-backup-e-desinstalar)
10. [Segurança: leia, por favor](#10-segurança-leia-por-favor)
11. [Problemas comuns](#11-problemas-comuns)
12. [Como é feito](#12-como-é-feito)
13. [Contribuindo e licença](#13-contribuindo-e-licença)

---

## 1. O que você precisa

| Requisito | Para quê | Como conferir |
|---|---|---|
| **Docker** com **Docker Compose v2** | O painel roda dentro de um container | `docker --version` e `docker compose version` |
| **Git** (opcional) | Para baixar o projeto | `git --version` |
| Um navegador atual | Para abrir o painel | Chrome, Firefox, Edge, Safari… |

Ainda não tem o Docker?

- **Linux**: siga <https://docs.docker.com/engine/install/>. Depois rode `sudo usermod -aG docker $USER`, saia da sessão e entre de novo, para usar o Docker sem `sudo`.
- **macOS / Windows**: instale o **Docker Desktop** em <https://www.docker.com/products/docker-desktop/>. No Windows, deixe seus arquivos dentro do **WSL 2** para as funções de pastas funcionarem bem.

> Testado no Linux. Como tudo roda dentro do Docker, deve funcionar também no macOS e no Windows (via WSL 2). Se algo falhar no seu sistema, abra uma issue.

---

## 2. Instalação em 5 minutos

### Jeito rápido: um comando

```bash
curl -fsSL https://raw.githubusercontent.com/smile-dev-br/vinco-services-dashboard/main/install.sh | bash
```

O instalador:

1. confere o que falta (Docker, Docker Compose, permissão no Docker) e diz como resolver;
2. baixa o Vinco em `~/vinco`;
3. pergunta a porta, se o celular pode acessar, a pasta dos projetos, a pasta da documentação e se o painel pode controlar containers (Enter aceita a sugestão);
4. sobe o painel e espera ele responder;
5. no GNOME, oferece o ícone ao lado do relógio e o app com janela própria.

**Para atualizar**, rode o mesmo comando de novo: ele atualiza o código e mantém a sua configuração e os seus dados. Para refazer as perguntas, use `VINCO_RECONFIGURE=1` antes de `bash`; para instalar em outra pasta, `VINCO_DIR=/outra/pasta`.

Funciona no Linux e no macOS. **No Windows**, rode o comando dentro do **WSL** (Ubuntu), com o Docker Desktop ligado.

Prefere fazer à mão? Siga os passos abaixo.

### Passo 1: baixar o projeto

```bash
git clone https://github.com/smile-dev-br/vinco-services-dashboard.git
cd vinco-services-dashboard
```

Sem Git? Na página do GitHub, clique em **Code → Download ZIP**, descompacte e abra um terminal dentro da pasta.

### Passo 2: criar o arquivo de configuração

```bash
cp .env.example .env
```

Isso basta para começar: todas as opções vêm com um valor padrão seguro. As funções opcionais (projetos Docker e pastas de documentação) você liga depois, como mostram as seções 4 e 5.

### Passo 3: subir

```bash
docker compose up -d --build
```

A primeira vez leva um ou dois minutos, porque o Docker baixa a imagem base e monta o painel. Quando o terminal voltar, o painel já está rodando em segundo plano.

### Passo 4: abrir

Acesse **<http://localhost:9081>** no navegador.

Você vai ver alguns links de exemplo. Eles só mostram como as coisas ficam: edite ou apague à vontade.

### Passo 5 (opcional): conferir se está saudável

```bash
docker compose ps
```

A linha `vinco` deve mostrar `Up … (healthy)`.

Pronto. O painel sobe sozinho sempre que o Docker inicia, então você não precisa rodar nada de novo depois de reiniciar o computador.

---

## 3. Usando o painel

### A tela

```
┌──────────────┬──────────────────────────────────────────────────────────┐
│ Painel       │ host · versão do Docker · containers rodando · links · hora │
│ Favoritos    ├──────────────────────────────────────────────────────────┤
│              │  ★ FAVORITOS   [blocos grandes com seus links favoritos] │
│ CATEGORIAS   │                                                          │
│  Trabalho    │  [card da categoria] [card da categoria] [card…]         │
│  Ferramentas │                                                          │
│              │  DOCKER  [projeto · portas]  [projeto · portas]          │
│ SISTEMA      │                                                          │
│  Docker      │                                                          │
│  Documentação│                                                          │
└──────────────┴──────────────────────────────────────────────────────────┘
```

### Adicionar um link

1. Clique em **Novo link**, no canto superior direito. No celular, toque no **+** na barra de baixo.
2. Preencha:
   - **Nome**: como você quer ver, por exemplo `Agenda`.
   - **Endereço**: pode ser:
     - um site: `https://calendar.google.com`;
     - uma porta do mesmo computador: `:3000`. Isso vira `http://<este computador>:3000`, então funciona também pelo celular;
     - um link de app: `mailto:…`, `obsidian://…`.
   - **Categoria**: onde o link fica.
   - **Tipo**: só muda a etiqueta (site, documentação, projeto Docker, arquivo local).
   - **Mostrar nos favoritos**: marque para o link aparecer em destaque, como um bloco grande no topo.
3. Clique em **Salvar**.

Cada link ganha um losango de status: **verde** se o site responde, **amarelo** se está lento, **vermelho** se está fora do ar. A verificação acontece a cada 3 minutos. **Clique no losango** (ou use **Verificar de novo** no ⋮) para verificar na hora.

Endereços `localhost` (ex: um MCP rodando no PC) são verificados pela própria página, porque o servidor roda dentro de um container e não enxerga o `localhost` do PC. Por isso eles só têm status quando o painel está aberto no próprio PC; no celular ficam cinza.

### Gerenciar links

Passe o mouse sobre um link e clique em **⋮**. Ali você pode abrir, copiar o endereço, fixar ou remover dos favoritos, verificar de novo, mover para cima ou para baixo, editar e excluir.

**Arrastar e soltar**: arraste um link (ou um grupo) para mudar a ordem dentro da categoria, arraste os favoritos para ordenar os favoritos e arraste os botões de um grupo (ex: Local / Homologação / Produção) para ordenar os botões. Os favoritos também têm o **⋮**. A ordem dos favoritos também vale no menu ao lado do relógio. No celular, segure o item por meio segundo e arraste.

### Agrupar links

Quando um mesmo sistema tem vários endereços (local, homologação, produção), dá para mostrar tudo como um item só, com um botão para cada endereço.

1. Edite cada link e preencha o campo **Grupo** com o mesmo nome, por exemplo `N8N`. Os links precisam estar na mesma categoria.
2. Ao preencher o grupo, aparece o campo **Nome no grupo**: é o texto do botão (ex: `Prod`). Ele vem com uma sugestão, que você pode trocar.
3. O item mostra o nome do grupo e, embaixo, um botão por link, no estilo das portas do Docker. Cada botão tem o próprio losango de status.

**Favoritos**: o grupo é favorito inteiro. Fixar ou remover qualquer link do grupo (ou usar o ⋮ do grupo) vale para todos, e nos favoritos o grupo aparece uma vez só, com os botões.

No **⋮** do grupo você edita cada link, fixa ou remove dos favoritos, adiciona outro ao grupo ou desfaz o grupo. Na busca, os links continuam aparecendo um por um.

### Configurações

Clique em **Configurações**, no rodapé do menu da esquerda (no celular, na engrenagem do topo). A tela tem o mesmo jeito da documentação: as seções de um lado, o conteúdo do outro.

- **Salvar e restaurar**: **Baixar cópia** gera um arquivo `.vinco` (texto em YAML) com tudo: categorias, links (com grupos e favoritos), projetos Docker, nomes amigáveis, pastas de documentação e o tema e a tela abertos neste aparelho. Para restaurar, escolha o arquivo: o Vinco mostra o que tem nele e pergunta se é para **Substituir tudo** ou **Mesclar** (só adiciona o que falta). Projetos e pastas de documentação guardam o caminho completo; em outra máquina eles entram, mas só funcionam se o caminho existir lá. Pastas fora da pasta de documentação da máquina (`DOCS_ROOT`) não são importadas. No app de janela, o arquivo vai para a pasta **Downloads**.
- **Categorias**: criar (nome, ícone e cor), editar, excluir (apaga também os links dela) e arrastar para mudar a ordem.
- **Organizador**: todos os links numa árvore, como os favoritos do navegador. Categorias são pastas e grupos são subpastas. Arraste links e grupos entre categorias, solte um link sobre um grupo para juntar, tire de lá para separar e arraste as pastas para ordenar as categorias.
- **Plugins**: em breve.

Clicar numa categoria no menu da esquerda mostra só os links dela, em blocos grandes.

### Buscar qualquer coisa

Aperte **`Ctrl + K`** (ou **`/`**) em qualquer lugar. Digite parte de um nome, endereço, container, porta ou documento e aperte **Enter**. As setas **↑ ↓** escolhem o resultado.

Outros atalhos: **`n`** cria um link novo, e **`Esc`** fecha janelas e menus.

### Tema claro e escuro

Clique no ícone de lua ou sol, no topo. A escolha fica salva.

---

## 4. Projetos Docker

### O que funciona sem configurar nada

O painel lê os seus containers Docker automaticamente. Você vê:

- **Na página inicial**: uma faixa compacta com cada projeto, o status e as portas clicáveis.
- **Na aba Docker**: cards detalhados por projeto, com cada container, a imagem, a saúde e as portas.

O menu **⋮** de um container permite abrir no navegador, copiar o endereço, salvar como link, e reiniciar, parar ou iniciar.

### Nomes amigáveis

Nomes técnicos como `loja-api-backend-1` não ajudam muito. Use **⋮ → Renomear…** num projeto ou container para dar um nome e uma descrição. Deixe o campo vazio para voltar ao nome automático.

Também dá para definir no `docker-compose.yml` dos seus próprios projetos, com labels:

```yaml
services:
  api:
    labels:
      dashboard.name: "API de Pedidos"            # nome exibido no painel
      dashboard.url: "http://localhost:3000/docs" # o que abre ao clicar no container
      # dashboard.hide: "true"                    # esconde este container do painel
```

### Subir e parar projetos inteiros (`docker compose`)

Você pode controlar os projetos que ficam numa pasta do seu computador.

1. Abra o `.env` e informe a pasta onde estão os seus projetos:
   ```bash
   PROJECTS_DIR=/home/seu-usuario/projetos
   ```
2. Aplique a mudança:
   ```bash
   docker compose up -d
   ```
3. Na aba **Docker**, clique no card tracejado **Adicionar projeto Docker**. O painel lista todos os `docker-compose.yml` que encontrar nessa pasta: clique em **Adicionar** nos que quiser. Também dá para colar um caminho.

Cada projeto ganha estas ações no menu **⋮**:

| Ação | Comando executado |
|---|---|
| Subir | `docker compose up -d` |
| Subir com build | `docker compose up -d --build` |
| Reiniciar | `docker compose restart` |
| Parar | `docker compose stop` |
| Derrubar (down) | `docker compose down` (pede confirmação) |
| Atualizar imagens | `docker compose pull` |
| Ver logs | `docker compose logs --tail 300` |

A saída do comando aparece ao vivo numa janela.

Projetos que já estão rodando a partir de `PROJECTS_DIR` ganham esses botões automaticamente. Projetos cadastrados que estejam desligados continuam aparecendo, com o botão **Subir**.

> **Por que a pasta é montada "no mesmo caminho"?** Assim, os caminhos relativos dos seus compose (`./data`, `build: .`, `.env`) funcionam exatamente como no terminal. A pasta é montada **somente leitura**.

O painel nunca executa nada fora de `PROJECTS_DIR`. Ele também se recusa a parar ou derrubar a si mesmo: se fizesse isso, não haveria como subi-lo de volta pelo painel.

---

## 5. Documentação como wiki

Transforme pastas de arquivos Markdown numa wiki navegável, com o [Docsify](https://docsify.js.org). Nada é copiado ou convertido, e não há banco de dados: o painel lê os seus arquivos como eles são.

### Passo 1: dizer ao Docker qual pasta pode ser lida

No `.env`, informe uma pasta "raiz". As suas pastas de documentação precisam estar dentro dela:

```bash
DOCS_ROOT=/home/seu-usuario/Documentos
```

Aplique a mudança:

```bash
docker compose up -d
```

### Passo 2: adicionar uma pasta e as regras dela

1. Clique em **Documentação** no menu da esquerda.
2. Clique em **Adicionar pasta**.
3. Escolha a pasta: digite o caminho ou clique em **Procurar** para navegar.
4. Defina as **Regras**:

| Regra | Significado | Exemplo |
|---|---|---|
| Tipos de arquivo | Quais formatos aparecem | `.md` (padrão), `.pdf`, `.json`, `.mp4`… |
| Entrar nas subpastas / Profundidade | Incluir subpastas e até que nível | sim, 5 níveis |
| Ignorar | Nomes ou padrões a esconder, separados por vírgula | `privado, rascunhos, *backup*, antigo/2019` |
| Ordenar por | Ordem | mais recentes ou por nome |

5. Clique em **Testar regras** para ver quantos arquivos entram, e depois em **Salvar**.

**Como funciona o "Ignorar":**

- Um nome simples, como `privado`, esconde qualquer pasta ou arquivo com esse nome, em qualquer nível.
- Um padrão com `/`, como `antigo/2019`, vale para o caminho a partir do topo da pasta.
- `*` é coringa: `*backup*` esconde tudo que tiver "backup" no nome.

Itens ocultos (`.git`, `.obsidian`, `.env`…) e `node_modules` são sempre ignorados.

### Passo 3: ler

A tela **Documentação** funciona como um cliente de e-mail:

- **Coluna da esquerda**: as suas pastas de documentação.
- **Lado direito**: a wiki da pasta escolhida, com:
  - **árvore de pastas** recolhível, com um ícone para cada tipo de arquivo;
  - **busca** dentro do conteúdo dos documentos;
  - índice **"Nesta página"** ao lado do documento;
  - botão **Copiar** em todo bloco de código.
- **Arquivos que não são Markdown** abrem dentro da wiki: vídeo e áudio com player, PDF e HTML embutidos, JSON/YAML/CSV como código, imagens exibidas. Arquivos do Office e ZIP ganham um botão de baixar.
- **Links do Obsidian**: `[[nome da nota]]` e `![[imagem.png]]` funcionam.
- **Memória**: o painel lembra a última página lida em cada pasta.

> **Dica de privacidade:** o painel só mostra o que passa nas suas regras. Arquivos ignorados não abrem nem digitando o endereço. A busca do Docsify guarda uma cópia do texto das páginas no navegador, então ignore pastas com senhas ou segredos.

---

## 6. Abrir no celular

Por padrão, só o computador onde o painel roda consegue abri-lo. É a opção mais segura, porque o painel não tem login (veja [Segurança](#10-segurança-leia-por-favor)).

Para usar no celular, no mesmo Wi-Fi:

1. No `.env`, coloque:
   ```bash
   VINCO_BIND=0.0.0.0
   ```
2. Aplique a mudança:
   ```bash
   docker compose up -d
   ```
3. Descubra o IP do computador:
   - Linux: `hostname -I`
   - macOS: `ipconfig getifaddr en0`
4. No celular, abra `http://<esse-ip>:9081`.
5. Opcional: use **Adicionar à tela inicial** no navegador para abrir como um app.

---

## 7. Extras para Linux/GNOME

Dois complementos opcionais para o ambiente **GNOME** (Ubuntu, Fedora…). Eles só conversam com o painel em `http://localhost:9081`.

### Ícone ao lado do relógio (extensão do GNOME Shell)

- **Clique esquerdo**: abre o painel. Usa o app próprio abaixo, se estiver instalado; senão, o navegador.
- **Clique direito**: menu enxuto com os favoritos e os projetos Docker (cada projeto abre os containers e as ações Subir/Reiniciar/Parar). Para buscar ou ver o resto, use o painel.
- **Fechar**, no fim do menu: tira o ícone da barra, e ele continua fora mesmo depois de reiniciar o computador. Para trazer de volta, abra o app Vinco (pela busca de apps, por exemplo).
- **Número no ícone**: quantos projetos estão rodando. Um projeto compose conta 1, mesmo com vários containers; um container fora de projeto também conta 1.

Para instalar:

```bash
./gnome-extension/install.sh
```

Depois **saia da sessão e entre de novo**: no Wayland, o GNOME só carrega extensões novas no login.

> Feita para o **GNOME Shell 50**. Para outra versão, acrescente-a em `"shell-version"` no arquivo `gnome-extension/vinco@vinco/metadata.json` (por sua conta e risco).

### App com janela própria (sem navegador)

É um pequeno app GTK 4 que mostra o painel numa janela, com botões de voltar, recarregar e "abrir no navegador":

- Existe sempre uma janela só: abrir de novo traz a janela existente para a frente.
- Fechar só esconde a janela, então reabrir é instantâneo. **`Ctrl+Q`** encerra.
- **Atalhos**: `Ctrl+R`/`F5` recarregam, `Alt+←`/`Alt+→` voltam e avançam, `F11` alterna a tela cheia.
- **Links externos** abrem no seu navegador normal.

Para instalar:

```bash
# Debian/Ubuntu: o motor que desenha o painel dentro da janela
sudo apt install gir1.2-webkit-6.0
# Fedora: sudo dnf install webkitgtk6.0

./desktop-app/install.sh
```

Depois procure **Vinco** na lista de aplicativos. Dá para fixar no dock.

---

## 8. Todas as configurações

Tudo fica no arquivo `.env`. Depois de mudar, rode `docker compose up -d`.

| Configuração | Padrão | O que faz |
|---|---|---|
| `VINCO_PORT` | `9081` | Porta do painel. A interface e a API usam a mesma porta. |
| `VINCO_BIND` | `127.0.0.1` | `127.0.0.1` = só este computador. `0.0.0.0` = qualquer dispositivo da sua rede. |
| `DOCKER_CONTROL` | `true` | `true` permite iniciar/parar containers e projetos. `false` = só visualizar. |
| `PROJECTS_DIR` | *(vazio)* | Pasta com seus projetos compose (seção 4). Vazio = função desligada. |
| `DOCS_ROOT` | *(vazio)* | Pasta raiz da documentação (seção 5). Vazio = função desligada. |

Mudou o `VINCO_PORT`? Mude também o `BASE` no topo de `gnome-extension/vinco@vinco/extension.js`. Para o app, rode-o com a variável de ambiente `VINCO_URL`. Depois rode os dois scripts de instalação de novo.

---

## 9. Atualizar, parar, fazer backup e desinstalar

| Quero… | Rode, dentro da pasta do projeto |
|---|---|
| Atualizar para a versão mais nova | rode o instalador de novo, ou `git pull && docker compose up -d --build` |
| Parar o painel | `docker compose stop` |
| Ligar de novo | `docker compose start` |
| Ver os logs | `docker compose logs -f` |
| Fazer backup | **Configurações → Salvar e restaurar → Baixar cópia** (arquivo `.vinco`), ou copie o arquivo `data/vinco.db` |
| Restaurar um backup | **Configurações → Salvar e restaurar**, ou pare o painel, coloque o `vinco.db` de volta em `data/` e ligue de novo |
| Remover o painel | `docker compose down`, depois apague a pasta do projeto |

Para remover os extras do GNOME:

```bash
gnome-extensions uninstall vinco@vinco
rm -f ~/.local/share/applications/io.github.vinco.Vinco.desktop
rm -f ~/.local/share/icons/hicolor/scalable/apps/io.github.vinco.Vinco.svg
rm -rf ~/.local/share/vinco ~/.config/vinco ~/.cache/vinco
```

---

## 10. Segurança: leia, por favor

O painel foi feito para **uma pessoa, no próprio computador**. Leve em conta:

- **Não há login.** Quem alcança a porta consegue usar o painel. Por isso o padrão é `VINCO_BIND=127.0.0.1`. Só abra para a rede (`0.0.0.0`) numa rede de confiança, como o Wi-Fi de casa. **Nunca exponha na internet.**
- **O acesso ao Docker é poderoso.** O painel monta o `/var/run/docker.sock` para ler e controlar containers, e quem controla o Docker controla o computador. Para só visualizar, use `DOCKER_CONTROL=false`.
- **Suas pastas são montadas somente leitura.** O painel só entrega arquivos que passam nas regras que você definiu. Caminhos fora das pastas permitidas são recusados, e arquivos ocultos nunca aparecem.
- **Os comandos são fixos.** As ações do compose vêm de uma lista fixa e rodam sem shell, então nenhum texto digitado no painel vira comando.
- **Seus arquivos HTML e SVG ficam isolados.** Eles abrem numa sandbox, sem acesso ao painel.

Encontrou um problema de segurança? Abra uma issue no GitHub, sem incluir segredos nela.

---

## 11. Problemas comuns

**A página não abre.**
- Rode `docker compose ps`. A linha deve mostrar `Up`. Se não mostrar, rode `docker compose logs` e veja as últimas linhas.
- Outro programa já usa a porta? Mude o `VINCO_PORT` no `.env`.

**Aparece "Docker indisponível".**
- O socket do Docker não está acessível. Confira se `/var/run/docker.sock` existe no seu computador. No Docker Desktop, ligue a opção "Allow the default Docker socket to be used" nas configurações.

**Não aparece "Adicionar projeto Docker".**
- O `PROJECTS_DIR` está vazio ou a pasta não existe, ou então `DOCKER_CONTROL=false`. Ajuste o `.env` e rode `docker compose up -d`.

**Uma ação de projeto falha com erro de registry ou login.**
- O painel não conhece o seu `docker login`. Rode esse comando uma vez no terminal, ou baixe a imagem por lá antes.

**A pasta de documentação mostra "O caminho precisa estar dentro de…".**
- A pasta precisa estar dentro do `DOCS_ROOT` e não pode ser oculta. Use uma pasta mais acima como `DOCS_ROOT` (por exemplo, a sua pasta pessoal) e rode `docker compose up -d`.

**Um arquivo não aparece na árvore da wiki.**
- Confira as regras da pasta: o formato está marcado? A profundidade é suficiente? O nome bate com algum padrão de "Ignorar"? Use **Testar regras** para conferir.

**O ícone do GNOME não aparece.**
- Saia da sessão e entre de novo. Depois rode `gnome-extensions info vinco@vinco`: o estado deve ser `ACTIVE`. Se mostrar "Habilitada: Não", rode `gnome-extensions enable vinco@vinco`. Algumas ferramentas que "restauram" a área de trabalho desligam extensões.
- Os erros ficam registrados aqui: `journalctl -b -o cat /usr/bin/gnome-shell | grep -i painel`.

**O app próprio não abre e mostra um erro sobre `WebKit`.**
- Instale o motor: `sudo apt install gir1.2-webkit-6.0` (Fedora: `webkitgtk6.0`).

---

## 12. Como é feito

Sem frameworks e sem pacotes npm: **HTML, CSS e JavaScript puros**.

```
docker-compose.yml     o serviço, as portas e as pastas
Dockerfile             Node 24 (Alpine) + Docker CLI/Compose + Docsify (baixado no build)
.env.example           modelo de configuração (copie para .env)
server/server.js       servidor HTTP, API REST, SQLite (node:sqlite), API do Docker, rotas da wiki
public/
  index.html           estrutura da página e diálogos
  styles.css           visual (claro/escuro, responsivo)
  app.js               toda a lógica da interface
  icons.js             ícones SVG feitos à mão
  markdown.js          renderizador de Markdown pequeno e seguro
  wiki-plugin.js       plugin do Docsify: árvore, ícones por formato, botão copiar, índice
  wiki-theme.css       tema do Docsify
gnome-extension/       extensão opcional do GNOME Shell (ícone ao lado do relógio)
desktop-app/           app opcional em GTK 4 + WebKitGTK (janela própria)
data/vinco.db         seus dados (criado na primeira execução, fora do Git)
design.md              diretrizes visuais
```

- **Dados**: um único arquivo SQLite (`data/vinco.db`) guarda categorias, links, projetos, nomes amigáveis e regras da documentação.
- **Docker**: o painel conversa com a API do Docker pelo socket montado, e roda `docker compose` nas ações de projeto.
- **Wiki**: cada pasta de documentação é servida em `/wiki/<id>/`. O painel gera a árvore do Docsify a partir das suas regras, converte a sintaxe do Obsidian e cria páginas de visualização para os arquivos que não são Markdown.

---

## 13. Contribuindo e licença

Issues e pull requests são bem-vindos. Mantenha o espírito do projeto:

- sem frameworks nem dependências npm, só HTML, CSS e JS puros;
- tudo roda com `docker compose up`;
- siga as regras visuais do `design.md`.

Distribuído sob a [Licença MIT](LICENSE).
