# Vinco

**Your services dashboard: links, Docker projects and documentation in one place, running on your own computer.**

[Leia em português](README.pt-BR.md)

> *Vinco* is Portuguese for the crease a fold leaves in paper. It is the line that keeps an origami in shape, and this is the page that keeps your day in place.

Vinco is a small web app you run on your own computer with Docker. It gives you a single page where you can:

- **Bookmark the sites you use every day**, organized in categories, with favorites and an online/offline indicator for each link.
- **See your Docker containers automatically**, grouped by project, with their status and clickable ports. You can also start, stop and restart them, and run `docker compose` commands on your projects with the output shown live.
- **Read your Markdown documentation as a wiki.** Point it at a folder full of `.md` files and it opens beside the menu, with a folder tree, search and a table of contents. Videos, PDFs, JSON and images open in the same place.
- **Find anything with `Ctrl + K`.**
- **A notification bell**: tells you when a site goes down, a container stops by itself, a new Docker project shows up, a documentation folder disappears or a new Vinco version is out. Vinco keeps watching even with the panel closed.
- **Add plugins** you switch on and off: notes (Post-it), a Kanban task board, one-click updates and more. You can install plugins made by other people from a `.zip` (they run isolated) and build your own.

It works on a phone too. And on Linux with GNOME there is an optional icon next to the clock and a desktop app with its own window.

> The interface is in **Brazilian Portuguese**. This README explains every screen in English, so you can use it without speaking Portuguese.

---

## Contents

1. [What you need](#1-what-you-need)
2. [Install in 5 minutes](#2-install-in-5-minutes)
3. [Using the panel](#3-using-the-panel)
4. [Docker projects](#4-docker-projects)
5. [Documentation as a wiki](#5-documentation-as-a-wiki)
6. [Plugins](#6-plugins)
7. [Open it on your phone](#7-open-it-on-your-phone)
8. [Linux/GNOME extras: icon next to the clock and desktop app](#8-linuxgnome-extras)
9. [All settings](#9-all-settings)
10. [Update, stop, back up and uninstall](#10-update-stop-back-up-and-uninstall)
11. [Security, please read](#11-security-please-read)
12. [Troubleshooting](#12-troubleshooting)
13. [How it is built](#13-how-it-is-built)
14. [Contributing and license](#14-contributing-and-license)

---

## 1. What you need

| Requirement | Why | How to check |
|---|---|---|
| **Docker** with **Docker Compose v2** | The panel runs inside a container | `docker --version` and `docker compose version` |
| **Git** (optional) | To download the project | `git --version` |
| A modern browser | To open the panel | Chrome, Firefox, Edge, Safari… |

If you don't have Docker yet:

- **Linux**: follow <https://docs.docker.com/engine/install/>. Then run `sudo usermod -aG docker $USER` and log out and back in, so you can use Docker without `sudo`.
- **macOS / Windows**: install **Docker Desktop** from <https://www.docker.com/products/docker-desktop/>. On Windows, keep your files inside **WSL 2** for the folder features to work well.

> Tested on Linux. It should work on macOS, and on Windows through WSL 2, because everything runs inside Docker. If something breaks on your system, please open an issue.

---

## 2. Install in 5 minutes

### Quick way: one command

```bash
curl -fsSL https://raw.githubusercontent.com/smile-dev-br/vinco-services-dashboard/main/install.sh | bash
```

The installer:

1. checks what is missing (Docker, Docker Compose, Docker permission) and tells you how to fix it;
2. downloads Vinco to `~/vinco`;
3. asks for the port, whether your phone may access it, your projects folder, your docs folder and whether the panel may control containers (Enter accepts the suggestion; the questions are in Portuguese);
4. starts the panel and waits for it to answer;
5. on GNOME, offers the icon next to the clock and the desktop app.

**To update**, run the same command again: it updates the code and keeps your settings and data. To answer the questions again, put `VINCO_RECONFIGURE=1` before `bash`; to install somewhere else, `VINCO_DIR=/other/folder`.

Works on Linux and macOS. **On Windows**, run it inside **WSL** (Ubuntu) with Docker Desktop running.

Prefer doing it by hand? Follow the steps below.

### Step 1: download the project

```bash
git clone https://github.com/smile-dev-br/vinco-services-dashboard.git
cd vinco-services-dashboard
```

No Git? Click **Code → Download ZIP** on the GitHub page, unzip it and open a terminal inside the folder.

### Step 2: create your settings file

```bash
cp .env.example .env
```

That's enough to start. Every setting has a safe default. You can come back later to enable the optional features (Docker projects and documentation folders), as shown in sections 4 and 5.

### Step 3: start it

```bash
docker compose up -d --build
```

The first run takes a minute or two, because Docker downloads the base image and builds the panel. When the terminal is back, it is running in the background.

### Step 4: open it

Go to **<http://localhost:9081>** in your browser.

You'll see some example links. They are there only to show how things look: edit or delete them freely.

### Step 5 (optional): check that it's healthy

```bash
docker compose ps
```

The `vinco` line should say `Up … (healthy)`.

That's it. The panel starts by itself whenever Docker starts, so you won't need to run it again after a reboot.

---

## 3. Using the panel

### The screen at a glance

```
┌──────────────┬──────────────────────────────────────────────────────────┐
│ Painel       │ host · Docker version · containers running · links · clock │
│ Favoritos    ├──────────────────────────────────────────────────────────┤
│              │  ★ FAVORITOS   [big tiles of your favorite links]        │
│ CATEGORIAS   │                                                          │
│  Work        │  [category card] [category card] [category card]         │
│  Tools       │                                                          │
│              │  DOCKER  [project · ports]  [project · ports]            │
│ SISTEMA      │                                                          │
│  Docker      │                                                          │
│  Documentação│                                                          │
└──────────────┴──────────────────────────────────────────────────────────┘
```

Quick dictionary for the interface:

| Portuguese | English |
|---|---|
| Painel / Tudo | Dashboard / All |
| Favoritos | Favorites |
| Categorias | Categories |
| Novo link | New link |
| Buscar | Search |
| Notificações / Limpar tudo | Notifications / Clear all |
| Documentação | Documentation |
| Subir / Parar / Reiniciar / Derrubar | Start (up) / Stop / Restart / Tear down (down) |
| Salvar / Cancelar / Excluir | Save / Cancel / Delete |

### Add a link

1. Click **Novo link** (top right). On a phone, tap the **+** button at the bottom.
2. Fill in:
   - **Nome**: the name you want to see, e.g. `Calendar`.
   - **Endereço**: the address. It can be:
     - a website: `https://calendar.google.com`;
     - a port on the same computer: `:3000`. This becomes `http://<this computer>:3000`, so it also works from your phone;
     - an app link: `mailto:…`, `obsidian://…`.
   - **Categoria**: where it goes.
   - **Tipo**: just changes the label (site, documentation, Docker project, local file).
   - **Mostrar nos favoritos**: tick it to show the link as a big tile at the top.
3. Click **Salvar**.

Each link gets a small diamond: **green** means the site answers, **yellow** means it is slow, **red** means it is offline. The check runs every 3 minutes. **Click the diamond** (or use **Verificar de novo** in the ⋮ menu) to check again right away.

`localhost` addresses (e.g. an MCP server running on your PC) are checked by the page itself, because the server runs inside a container and can't see your PC's `localhost`. So they only get a status when the panel is open on that PC; on a phone they stay gray.

### Manage links

Hover over a link and click **⋮**:

- **Abrir**: open it.
- **Copiar endereço**: copy the address.
- **Fixar nos favoritos / Remover dos favoritos**: add to or remove from favorites.
- **Verificar de novo**: check the status again.
- **Mover para cima / para baixo**: change the order.
- **Editar** / **Excluir**: edit or delete it.

**Drag and drop**: drag a link (or a group) to reorder it inside its category, drag favorites to reorder them, and drag a group's buttons (e.g. Local / Homologação / Produção) to reorder the buttons. Favorites have the **⋮** menu too. The favorites order is also used by the menu next to the clock. On a phone, hold the item for half a second, then drag.

### Group links

When the same system has several addresses (local, staging, production), you can show them as a single item with one button per address.

1. Edit each link and fill in **Grupo** with the same name, e.g. `N8N`. The links must be in the same category.
2. Once a group is set, a **Nome no grupo** field shows up: it is the button text (e.g. `Prod`). It comes with a suggestion you can change.
3. The item shows the group name with one button per link underneath, like the Docker ports. Each button has its own status diamond.

**Favorites**: a group is a favorite as a whole. Pinning or unpinning any link of the group (or using the group's ⋮) applies to all of them, and favorites show the group once, with its buttons.

The group's **⋮** lets you edit each link (**Editar**), pin or unpin the group, add another link (**Adicionar ao grupo**) or ungroup them (**Desfazer grupo**). Search still lists the links one by one.

### Settings

Click **Configurações** at the bottom of the left menu (on a phone, the gear at the top). It looks like the documentation screen: sections on one side, content on the other.

- **Salvar e restaurar** (save and restore): **Baixar cópia** downloads a `.vinco` file (YAML text) with everything: categories, links (with groups and favorites), Docker projects, friendly names, documentation folders, plus the theme and screen open on this device. To restore, pick the file: Vinco shows what is in it and asks whether to **Substituir tudo** (replace everything) or **Mesclar** (merge: only add what is missing). Projects and documentation folders keep their full path; on another machine they are imported but only work if that path exists there. Folders outside that machine's documentation root (`DOCS_ROOT`) are not imported. In the desktop app the file goes to your **Downloads** folder.
- **Categorias**: create (name, icon and color), edit, delete (also deletes its links) and drag to reorder.
- **Organizador** (organizer): every link in a tree, like a browser's bookmark manager. Categories are folders and groups are subfolders. Drag links and groups between categories, drop a link on a group to join it, drag it out to leave, and drag folders to reorder categories.
- **Plugins**: switch the extra tools on and off and install plugins from a `.zip`. See [6. Plugins](#6-plugins).

Clicking a category in the left menu shows only its links, as large tiles.

### Notifications (the bell)

The bell, left of the search box, shows how many new alerts arrived. Click it to see the list. Clicking an alert takes you to it (Docker, Documentation, the link's category or the plugin). You can also delete an alert or **Limpar tudo** (clear all).

**Vinco keeps watching by itself**, even with the panel closed: when you open it, the bell already shows what happened while you were away.

| Alert | When it shows up |
|---|---|
| Link down / back up | A site stopped answering in **two checks in a row** (every 3 minutes), or came back. `localhost` links are not included: they can only be checked with the panel open on that PC. |
| Container stopped / running again / removed | It changed without you asking. When several containers of the same project change together, you get a single alert. |
| Container unhealthy / recovered | The healthcheck became `unhealthy`, or went back to normal |
| New Docker project | A compose project Vinco had never seen started running |
| Documentation folder not found / found again | A registered folder disappeared (moved, renamed, disk unplugged…) or came back |
| New Vinco version | With the **Vinco Atualização** plugin on: it checks every 6 hours and tells you once per version |
| Plugin alerts | Any plugin can send an alert (up to 30 per hour) |

- **What you do through the panel doesn't become an alert.** If you stop a container or start a project from Vinco, the bell stays quiet (the quick notice in the corner already confirms it).
- **For the first 2 minutes after Vinco starts, it only watches.** When you turn your computer on, containers come up one by one, and that shouldn't become alerts.
- Vinco keeps the 300 most recent alerts.

### Search everything

Press **`Ctrl + K`** (or **`/`**) anywhere. Type part of a name, address, container, port or document and press **Enter**. Use the **↑ ↓** arrows to choose.

Other shortcuts: **`n`** creates a new link, and **`Esc`** closes windows and menus.

### Light and dark theme

Click the moon or sun icon at the top. Your choice is remembered.

---

## 4. Docker projects

### What you get with zero setup

The panel reads your Docker containers automatically. You'll see:

- **On the home page**: one compact strip with each project, its status and clickable ports.
- **In the Docker tab**: detailed cards for each project, with every container, its image, health and ports.

The **⋮** menu of a container lets you open it in the browser, copy its address, save it as a link, restart, stop or start it, **open a terminal inside it** and **copy the project folder and its volumes**.

### Friendly names

Technical names such as `shop-api-backend-1` are not very readable. Open **⋮ → Renomear…** on a project or container to give it a name and a description. Leave a field empty to go back to the automatic name.

You can also set names in your own projects' `docker-compose.yml`, using labels:

```yaml
services:
  api:
    labels:
      dashboard.name: "Orders API"               # name shown in the panel
      dashboard.url: "http://localhost:3000/docs" # what clicking the container opens
      # dashboard.hide: "true"                    # hide this container from the panel
```

### Start and stop whole projects (`docker compose`)

You can control projects that live in one folder of your computer.

1. Open `.env` and set the folder that contains your projects:
   ```bash
   PROJECTS_DIR=/home/your-user/projects
   ```
2. Apply the change:
   ```bash
   docker compose up -d
   ```
3. In the **Docker** tab, click the dashed card **Adicionar projeto Docker**. Your projects folder opens **as a tree**: expand the folders and click the file you want. The panel shows **every `.yml` and `.yaml`**, whatever it is called (`docker-compose.mock.yml`, `compose.test.yaml`…), and marks how many of those each folder holds.

   When you click a file, the panel **asks `docker compose` itself** whether it is any good, without starting anything:

   | Answer | What it means |
   |---|---|
   | **Compose válido** (valid) | It will come up. Lists the services it declares. |
   | **Sobe, mas tem aviso** (comes up, with a warning) | It works, but something is worth a look — a variable with no value, say. |
   | **Esse arquivo não sobe** (this one will not come up) | `docker compose` rejected it, and its error is shown — an `.env` that does not exist, for instance. |
   | **Isso não é um compose** (not a compose file) | It is YAML for something else (a CI pipeline, Kubernetes…): no `services:` section. |

   You can also paste the path straight into the **Arquivo escolhido** field — it gets checked the same way. Each folder goes into the panel with **one** compose file; to swap, remove the project and add the other one.

Each project now has these actions in its **⋮** menu:

| Action | Command it runs |
|---|---|
| Subir | `docker compose up -d` |
| Subir com build | `docker compose up -d --build` |
| Reiniciar | `docker compose restart` |
| Parar | `docker compose stop` |
| Derrubar (down) | `docker compose down` (asks for confirmation) |
| Derrubar e apagar volumes (down -v) | `docker compose down -v --remove-orphans` (asks for confirmation) |
| Atualizar imagens | `docker compose pull` |
| Ver logs | `docker compose logs --tail 300` |

The command output appears live in a window.

> **Careful with `down -v`.** This is the "start from scratch" action: it deletes the project's named volumes — databases, uploads and caches. Folders of your own computer mounted into the project (`./data:/app/data`) are **not** touched. The panel asks for confirmation and spells out what will be lost.

### Take a stopped project off the list

A stopped project you no longer want to see: **⋮ → Remover do painel** (remove from the panel). It works for any of them — the ones you added and the ones the panel found by itself from the containers.

- It only affects the panel: **nothing is deleted in Docker**. The containers stay there, stopped.
- The option shows up only when **nothing in the project is running**.
- If the project comes back up, it **returns to the list by itself**. Nothing ever runs without being shown.
- What is off the list shows in the **Fora da lista** card at the end of the Docker tab, with a **Mostrar** button to bring it back.

A standalone stopped container (no compose project) has the same option in its own **⋮**.

### Folders and volumes (the panel shows them, you copy them)

Both the container menu and the project menu have:

- **Copiar pasta do projeto**: the project folder path on your computer, ready to paste into a terminal or a file manager.
- **Pastas e volumes (n)…**: what is mounted. Each item shows the name (or folder) and where it shows up inside the container; clicking copies the path **on the host**:
  - your own folders (bind mounts) give the real path, e.g. `/home/you/projects/shop/data`;
  - named volumes give the Docker path, e.g. `/var/lib/docker/volumes/shop_pgdata/_data` (reading that path usually needs `sudo`).
- **Copiar a lista toda**: all of them at once, one per line, as `path inside the container` + tab + `path on the host`.

The panel never **opens** those folders: it only hands you the path.

### Terminal inside a container

In the **⋮** menu of a running container, **Abrir terminal…** opens a shell inside it — the same as `docker exec -it <container> bash`. If the image has no `bash`, the panel falls back to `sh` (good for Alpine and slim images).

- The terminal opens in a panel window. The arrow button at the top moves the session to **a window of its own**, which you can keep aside while you use the panel.
- The usual things work: arrow-key history, `Tab`, `Ctrl+C`, colours, `vim`, `top`, `htop`. Paste with `Ctrl+Shift+V`; copy by selecting with the mouse and `Ctrl+Shift+C`.
- Closing the window ends the session. A forgotten session with no page attached ends by itself after 10 minutes.
- The terminal needs `DOCKER_CONTROL=true` and does **not** open inside Vinco's own container (unless the Vinco Docker plugin is in full mode).

Projects that are already running from inside `PROJECTS_DIR` get these buttons automatically. Stopped projects you added stay visible with a **Subir** (start) button.

> **Why is the folder mounted "at the same path"?** That way, relative paths in your compose files (`./data`, `build: .`, `.env`) behave exactly as when you run them in a terminal. The folder is mounted **read-only**.

The panel never runs anything outside `PROJECTS_DIR`. It also refuses to stop or tear down itself: if it did, there would be no way to start it again from the panel.

---

## 5. Documentation as a wiki

Turn folders of Markdown files into a browsable wiki, powered by [Docsify](https://docsify.js.org). Nothing is copied or converted, and no database is needed: the panel reads your files as they are.

### Step 1: tell Docker which folder may be read

In `.env`, set a "root" folder. Your documentation folders must be inside it:

```bash
DOCS_ROOT=/home/your-user/Documents
```

Apply it:

```bash
docker compose up -d
```

### Step 2: add a folder and its rules

1. Click **Documentação** in the left menu.
2. Click **Adicionar pasta**.
3. Choose the folder: type the path or click **Procurar** to browse.
4. Set the **rules** (Regras):

| Rule | Meaning | Example |
|---|---|---|
| Tipos de arquivo | Which file types appear | `.md` (default), `.pdf`, `.json`, `.mp4`… |
| Entrar nas subpastas / Profundidade | Include subfolders, and how deep | yes, 5 levels |
| Ignorar | Names or patterns to hide (comma separated) | `private, drafts, *backup*, old/2019` |
| Ordenar por | Sort order | most recent or by name |

5. Click **Testar regras** to see how many files match, then **Salvar**.

**How "Ignorar" works:**

- A plain name, like `private`, hides any folder or file with that name, at any level.
- A pattern with `/`, like `old/2019`, matches the path from the top of the folder.
- `*` is a wildcard: `*backup*` hides anything with "backup" in its name.

Hidden items (`.git`, `.obsidian`, `.env`…) and `node_modules` are always ignored.

### Step 3: read

The **Documentação** screen works like an email client:

- **Left column**: your documentation folders.
- **Right side**: the wiki of the selected folder, with:
  - a collapsible **folder tree**, with an icon for each file type;
  - **search** inside the documents' content;
  - a **"Nesta página"** (On this page) table of contents beside the document;
  - a **Copiar** (Copy) button on every code block.
- **Non-Markdown files** open inside the wiki: videos and audio with a player, PDFs and HTML embedded, JSON/YAML/CSV as code, images displayed. Office files and ZIPs get a download button.
- **Obsidian links**: `[[note name]]` and `![[image.png]]` work.
- **Memory**: the panel remembers the last page you read in each folder.

> **Privacy tip:** the panel only shows what passes your rules. Ignored files can't be opened even by typing their address. Docsify's search keeps a copy of the page text in your browser's storage, so ignore folders that hold passwords or secrets.

---

## 6. Plugins

Plugins add tools to Vinco, like browser extensions.

- Switch each one on and off in **Configurações → Plugins** (Settings → Plugins). Click a plugin's name to configure it.
- **When off, a plugin changes nothing in the panel.** Switching it off doesn't delete anything either: switch it back on and everything is as it was.
- The plugins shipped with Vinco **update together with it**.
- Plugins made by other people are installed from a `.zip` file and **run isolated**.

### Plugins shipped with Vinco

| Plugin | What it does | Where it shows up |
|---|---|---|
| [Vinco Post-it](public/plugins/vinco-post-it/README.md) | Quick, colored notes. They save by themselves, with search, five colors and drag-to-reorder. | **Post-it** menu item under Favorites, with the number of notes |
| [Vinco Tarefas](public/plugins/vinco-tarefas/README.md) | A Kanban board: everything lands in TO-DO, you create your own columns (e.g. In progress) and Done shows up on its own. Markdown text (formatted on the card, clickable links), drag between columns. | **Tarefas** (tasks) menu item under Favorites, with the number of open tasks |
| [Vinco Atualização](public/plugins/vinco-update/README.md) | Shows the installed version, looks for a new one on GitHub and updates with one click. The panel goes down for a few seconds and comes back by itself. | In the plugin's dialog |
| [Vinco Docker](public/plugins/vinco-docker/README.md) | Shows Vinco's own project in the Docker list (hidden by default), in **Simplificado** mode (view logs and rename) or **Completo** mode (every action). | In the Docker list |

Notes and tasks are stored in Vinco and included in the `.vinco` backup (Configurações → Salvar e restaurar).

**Vinco Atualização** needs Vinco installed with git and a public GitHub repository, and won't update if Vinco's files have local changes. When the new version changes the icon next to the clock or the desktop app, it tells you to run `./install.sh`.

**Vinco Docker** in full mode: restart and rebuild run in a helper container and the page comes back by itself. Stop or down turns the panel off; bring it back with `docker compose up -d` in Vinco's folder.

### Install a plugin made by someone else

1. **Configurações → Plugins → Instalar plugin (.zip)…** (install plugin) and pick the file.
2. Vinco checks the contents. If something breaks the rules, it refuses and tells you why.
3. Switch the plugin on. Its item shows up in the menu, under Favorites.

- **Update** an installed plugin: install the new version's `.zip`. It replaces the old one and keeps the data.
- **Remove**: open the plugin and click **Remover plugin**. Its files and data are deleted. Plugins shipped with Vinco can't be removed, only switched off.
- Installed plugins live in `data/plugins/`, so they survive Vinco updates. Their code is not part of the `.vinco` backup: keep the `.zip`.

### Try it: the Demo plugin

[public/plugins/vinco-demo.zip](public/plugins/vinco-demo.zip) is a small, commented example plugin: a list of messages stored in Vinco. Install it to see it working, or unzip it to use as a template. With Vinco running, you can also download it from `http://localhost:9081/plugins/vinco-demo.zip`.

### Build your own plugin

A plugin is a folder with a `plugin.json` (name, version, icon and page) and an `index.html` page that loads Vinco's SDK (`/plugin-sdk.js` and `/plugin-sdk.css`). Through the SDK, the page stores and reads its own data, shows notices, asks for confirmation, **sends alerts to the bell** (`Vinco.notify`), opens links (`Vinco.open`) and follows the light or dark theme. Then zip the folder.

The full guide (format, SDK, ready-made styles, limits and packaging) is in **[public/plugins/README.md](public/plugins/README.md)** (in Portuguese). A plugin `id` can't start with `vinco-`: that prefix is reserved for the plugins shipped with Vinco.

### Plugin security

An installed plugin's page runs **isolated** (in a sandboxed `iframe`). It **cannot**:

- read or change Vinco's screen;
- talk to Vinco's server directly;
- read Vinco's cookies or browser storage;
- read or change another plugin's data.

It only stores and reads its own data, by asking Vinco. Plugins that touch the system (such as Vinco Docker and Vinco Atualização) use permissions that only the plugins shipped with Vinco get.

---

## 7. Open it on your phone

By default only the computer running the panel can open it. This is the safest setting, because the panel has no login (see [Security](#11-security-please-read)).

To use it from your phone on the same Wi-Fi:

1. In `.env`, set:
   ```bash
   VINCO_BIND=0.0.0.0
   ```
2. Apply it:
   ```bash
   docker compose up -d
   ```
3. Find your computer's IP address:
   - Linux: `hostname -I`
   - macOS: `ipconfig getifaddr en0`
4. On the phone, open `http://<that-ip>:9081`.
5. Optional: use the browser's **Add to Home screen** to open it like an app.

---

## 8. Linux/GNOME extras

Two optional add-ons for the **GNOME** desktop (Ubuntu, Fedora…). They only talk to the panel at `http://localhost:9081`.

### Icon next to the clock (GNOME Shell extension)

- **Left click**: opens the panel. It uses the desktop app below if it is installed, otherwise the browser.
- **Right click**: a short menu with your favorites and Docker projects (each project shows its containers and start/restart/stop). To search or see everything else, use the panel.
- **Fechar**, at the end of the menu: removes the icon from the top bar, and it stays hidden after a restart. To bring it back, open the Vinco app (from the app search, for example).
- **Badge**: shows how many projects are running. A compose project counts as 1 even with several containers; a container outside a project also counts as 1.

Install it:

```bash
./gnome-extension/install.sh
```

Then **log out and log back in**: on Wayland, GNOME only loads new extensions at login.

> It targets **GNOME Shell 50**. For another version, add it to `"shell-version"` in `gnome-extension/vinco@vinco/metadata.json` (at your own risk).

### Desktop app (its own window, no browser)

This is a small GTK 4 app that shows the panel in a window, with back, reload and "open in browser" buttons:

- There is only ever one window: opening it again brings the existing window to the front.
- Closing the window only hides it, so reopening is instant. **`Ctrl+Q`** quits.
- **Shortcuts**: `Ctrl+R`/`F5` reload, `Alt+←`/`Alt+→` go back and forward, `F11` toggles full screen.
- **External links** open in your normal browser.

Install it:

```bash
# Debian/Ubuntu: the web engine used by the window
sudo apt install gir1.2-webkit-6.0
# Fedora: sudo dnf install webkitgtk6.0

./desktop-app/install.sh
```

Then search for **Vinco** in your applications. You can pin it to the dock.

---

## 9. All settings

Everything lives in the `.env` file. After changing it, run `docker compose up -d`.

| Setting | Default | What it does |
|---|---|---|
| `VINCO_PORT` | `9081` | Port of the panel. The interface and the API share it. |
| `VINCO_BIND` | `127.0.0.1` | `127.0.0.1` = only this computer. `0.0.0.0` = any device on your network. |
| `DOCKER_CONTROL` | `true` | `true` lets the panel start/stop containers and projects. `false` = view only. |
| `PROJECTS_DIR` | *(empty)* | Folder with your compose projects (section 4). Empty = feature off. |
| `DOCS_ROOT` | *(empty)* | Root folder for documentation (section 5). Empty = feature off. |

Changed `VINCO_PORT`? Also change `BASE` at the top of `gnome-extension/vinco@vinco/extension.js`. For the desktop app, run it with the `VINCO_URL` environment variable, then run both install scripts again.

---

## 10. Update, stop, back up and uninstall

| I want to… | Run this inside the project folder |
|---|---|
| Update to the latest version | run the installer again, or `git pull && docker compose up -d --build` |
| Stop the panel | `docker compose stop` |
| Start it again | `docker compose start` |
| See its logs | `docker compose logs -f` |
| Back up | **Configurações → Salvar e restaurar → Baixar cópia** (`.vinco` file), or copy `data/vinco.db` |
| Restore a backup | **Configurações → Salvar e restaurar**, or stop the panel, put `vinco.db` back in `data/`, start it again |
| Remove the panel | `docker compose down`, then delete the project folder |

To remove the GNOME extras:

```bash
gnome-extensions uninstall vinco@vinco
rm -f ~/.local/share/applications/io.github.vinco.Vinco.desktop
rm -f ~/.local/share/icons/hicolor/scalable/apps/io.github.vinco.Vinco.svg
rm -rf ~/.local/share/vinco ~/.config/vinco ~/.cache/vinco
```

---

## 11. Security, please read

The panel is meant for **one person on their own computer**. Keep these points in mind:

- **Requests from other sites are blocked.** A page open in your browser can't send "hidden" changes to Vinco (deleting links, restoring a backup…): the server only accepts changes coming from the panel itself.
- **There is no login.** Anyone who can reach the port can use it. That's why `VINCO_BIND=127.0.0.1` is the default. Only open it to your network (`0.0.0.0`) on a network you trust, such as your home Wi-Fi. **Never expose it to the internet.**
- **Access to the Docker socket is powerful.** The panel mounts `/var/run/docker.sock` to read and control containers. Whoever controls Docker can control the computer. To only view containers, set `DOCKER_CONTROL=false`.
- **Your folders are mounted read-only.** The panel only serves files that pass the rules you configured. It refuses paths outside the allowed folders, and it never shows hidden files.
- **Commands are fixed.** Compose actions come from a fixed list and run without a shell, so text typed in the panel can't become a command.
- **Your own HTML and SVG files are isolated.** They open in a sandbox, without access to the panel.

Found a security problem? Please open an issue on GitHub. Don't include secrets in it.

---

## 12. Troubleshooting

**The page doesn't open.**
- Run `docker compose ps`. The line should say `Up`. If it doesn't, run `docker compose logs` and look at the last lines.
- Is another program already using the port? Change `VINCO_PORT` in `.env`.

**"Docker indisponível" (Docker unavailable).**
- The socket isn't reachable. Check that `/var/run/docker.sock` exists on your computer. On Docker Desktop, enable "Allow the default Docker socket to be used" in its settings.

**"Adicionar projeto Docker" doesn't appear.**
- `PROJECTS_DIR` is empty or the folder doesn't exist, or `DOCKER_CONTROL=false`. Fix `.env` and run `docker compose up -d`.

**A project action fails with a registry or login error.**
- The panel doesn't know your `docker login`. Run that command once in your terminal, or pull the image there first.

**The documentation folder shows "O caminho precisa estar dentro de…".**
- The folder must be inside `DOCS_ROOT` and must not be hidden. Make `DOCS_ROOT` a higher folder, such as your home folder, and run `docker compose up -d`.

**A file is missing from the wiki tree.**
- Check the folder's rules: is its type enabled? Is the depth enough? Does it match an "Ignorar" pattern? Use **Testar regras** to check.

**The GNOME icon doesn't show up.**
- Log out and back in. Then run `gnome-extensions info vinco@vinco`: the state should be `ACTIVE`. If it says "Habilitada: Não", run `gnome-extensions enable vinco@vinco`. Some desktop "reset" tools turn extensions off.
- Errors are logged here: `journalctl -b -o cat /usr/bin/gnome-shell | grep -i painel`.

**The desktop app doesn't open and shows an error about `WebKit`** (for example, a typelib for namespace `WebKit` not found).
- Install the engine: `sudo apt install gir1.2-webkit-6.0` (Fedora: `webkitgtk6.0`).

---

## 13. How it is built

No frameworks and no npm packages: plain **HTML, CSS and JavaScript**.

```
docker-compose.yml     the service, ports and folders
Dockerfile             Node 24 (Alpine) + Docker CLI/Compose + Docsify (downloaded at build time)
.env.example           settings template (copy to .env)
server/server.js       HTTP server, REST API, SQLite (node:sqlite), Docker API, wiki routes
public/
  index.html           page structure and dialogs
  styles.css           design (light/dark, responsive)
  app.js               all interface logic
  icons.js             hand-made SVG icons
  markdown.js          small safe Markdown renderer
  wiki-plugin.js       Docsify plugin: folder tree, file icons, copy button, table of contents
  wiki-theme.css       Docsify theme
gnome-extension/       optional GNOME Shell extension (icon next to the clock)
desktop-app/           optional GTK 4 + WebKitGTK app (its own window)
data/vinco.db         your data (created on first run, not versioned)
design.md              visual design guidelines
```

- **Data**: one SQLite file (`data/vinco.db`) holds categories, links, projects, friendly names and documentation rules.
- **Docker**: the panel talks to the Docker API through the mounted socket, and runs `docker compose` for project actions.
- **Wiki**: each documentation folder is served at `/wiki/<id>/`. The panel generates Docsify's sidebar from your rules, converts Obsidian syntax and creates viewer pages for non-Markdown files.

---

## 14. Contributing and license

Issues and pull requests are welcome. Please keep the spirit of the project:

- no frameworks or npm dependencies, only vanilla HTML, CSS and JS;
- everything runs with `docker compose up`;
- follow the visual rules in `design.md`.

Released under the [MIT License](LICENSE).
