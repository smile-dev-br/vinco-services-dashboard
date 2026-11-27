#!/usr/bin/env bash
# Vinco — instalador e atualizador (Linux e macOS; no Windows, rode dentro do WSL).
#
#   curl -fsSL https://raw.githubusercontent.com/smile-dev-br/vinco-services-dashboard/main/install.sh | bash
#
# O que ele faz:
#   1. confere o que falta (git ou curl+tar, Docker, Docker Compose, permissão no Docker);
#   2. baixa o Vinco em ~/vinco (ou atualiza, se já existir);
#   3. na primeira vez, pergunta as configurações e cria o .env;
#   4. sobe o painel com docker compose e espera ele responder;
#   5. no GNOME, oferece o ícone ao lado do relógio e o app de janela própria.
#
# Rodar de novo atualiza o código e mantém o .env e o banco (pasta data/).
#
# Variáveis opcionais:
#   VINCO_DIR=/caminho      onde instalar (padrão: ~/vinco)
#   VINCO_BRANCH=main       branch do GitHub
#   VINCO_RECONFIGURE=1     refaz as perguntas mesmo com .env existente
#   VINCO_YES=1             não pergunta nada: usa os valores padrão
set -euo pipefail

REPO="smile-dev-br/vinco-services-dashboard"
BRANCH="${VINCO_BRANCH:-main}"
INSTALL_CMD="curl -fsSL https://raw.githubusercontent.com/$REPO/main/install.sh | bash"
# Rodando como arquivo (./install.sh) de dentro de uma cópia do projeto: usa essa pasta, sem baixar nada
LOCAL=""
src="${BASH_SOURCE[0]:-}"
if [ -z "${VINCO_DIR:-}" ] && [ -f "$src" ] && [ -f "$(dirname "$src")/docker-compose.yml" ] && [ -f "$(dirname "$src")/.env.example" ]; then
  LOCAL="$(cd "$(dirname "$src")" && pwd -P)"
fi
DIR="${VINCO_DIR:-${LOCAL:-$HOME/vinco}}"

# ---------------------------------------------------------------- aparência
if [ -t 1 ]; then
  B=$'\e[1m'; D=$'\e[2m'; R=$'\e[0m'; OK=$'\e[32m'; WARN=$'\e[33m'; ERR=$'\e[31m'; ACC=$'\e[38;5;210m'
else
  B=''; D=''; R=''; OK=''; WARN=''; ERR=''; ACC=''
fi
step() { printf '\n%s%s%s\n' "$B" "$1" "$R"; }
ok()   { printf '  %s✓%s %s\n' "$OK" "$R" "$1"; }
warn() { printf '  %s!%s %s\n' "$WARN" "$R" "$1"; }
fail() { printf '  %s✗%s %s\n' "$ERR" "$R" "$1"; }
die()  { printf '\n%s%s%s\n' "$ERR" "$1" "$R" >&2; exit 1; }

# Com "curl | bash" o teclado não está no stdin: as perguntas leem do terminal (/dev/tty).
# Sem terminal (ou com VINCO_YES=1), usa os valores padrão.
INTERACTIVE=0
if [ -z "${VINCO_YES:-}" ] && (exec </dev/tty) 2>/dev/null; then INTERACTIVE=1; fi

ask() { # ask "Pergunta" "padrão" -> ecoa a resposta
  local q="$1" def="$2" ans=""
  if [ "$INTERACTIVE" = 1 ]; then
    printf '  %s %s[%s]%s: ' "$q" "$D" "$def" "$R" >/dev/tty
    IFS= read -r ans </dev/tty || true
  fi
  printf '%s' "${ans:-$def}"
}
confirm() { # confirm "Pergunta" s|n -> 0 se sim
  local def="$2" hint ans=""
  [ "$def" = s ] && hint="S/n" || hint="s/N"
  if [ "$INTERACTIVE" = 1 ]; then
    printf '  %s %s[%s]%s: ' "$1" "$D" "$hint" "$R" >/dev/tty
    IFS= read -r ans </dev/tty || true
  fi
  case "${ans:-$def}" in s|S|sim|Sim|y|Y|yes) return 0 ;; *) return 1 ;; esac
}
port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

printf '\n%s◆ Vinco%s %s· instalador%s\n' "$ACC$B" "$R" "$D" "$R"

# ---------------------------------------------------------------- 1. requisitos
step "1. Conferindo o que é preciso"
OS="$(uname -s)"
case "$OS" in
  Linux)  ok "Sistema: Linux$(grep -qi microsoft /proc/version 2>/dev/null && echo ' (WSL)')" ;;
  Darwin) ok "Sistema: macOS" ;;
  *)      die "Sistema não suportado: $OS. No Windows, rode este comando dentro do WSL (Ubuntu)." ;;
esac

missing=0
if command -v git >/dev/null 2>&1; then
  ok "git $(git --version | awk '{print $3}')"; FETCH=git
elif command -v curl >/dev/null 2>&1 && command -v tar >/dev/null 2>&1; then
  warn "git não encontrado: vou baixar com curl + tar (para atualizar depois, rode este instalador de novo)"; FETCH=tar
else
  fail "Falta o git (ou curl + tar) para baixar o Vinco"; missing=1
fi

if ! command -v docker >/dev/null 2>&1; then
  fail "Falta o Docker"
  case "$OS" in
    Linux)  printf '      Instale com: %scurl -fsSL https://get.docker.com | sh%s\n' "$B" "$R" ;;
    Darwin) printf '      Instale o Docker Desktop: https://docs.docker.com/desktop/setup/install/mac-install/\n' ;;
  esac
  missing=1
else
  ok "Docker $(docker version --format '{{.Client.Version}}' 2>/dev/null || echo '')"
  if docker compose version >/dev/null 2>&1; then
    ok "Docker Compose $(docker compose version --short 2>/dev/null)"
  else
    fail "Falta o Docker Compose (o plugin \"docker compose\")"
    [ "$OS" = Linux ] && printf '      Ubuntu/Debian: %ssudo apt install docker-compose-plugin%s\n' "$B" "$R"
    missing=1
  fi
  if ! out="$(docker info 2>&1 >/dev/null)"; then
    if printf '%s' "$out" | grep -qi 'permission denied'; then
      fail "Seu usuário não tem permissão para usar o Docker"
      printf '      Rode: %ssudo usermod -aG docker "$USER"%s, saia e entre na sessão, e rode o instalador de novo.\n' "$B" "$R"
    else
      fail "O Docker está instalado, mas não está rodando"
      [ "$OS" = Linux ] && printf '      Rode: %ssudo systemctl start docker%s\n' "$B" "$R" || printf '      Abra o Docker Desktop e espere ele iniciar.\n'
    fi
    missing=1
  else
    ok "Docker rodando e com permissão"
  fi
fi
command -v curl >/dev/null 2>&1 || { fail "Falta o curl"; missing=1; }
[ "$missing" = 0 ] || die "Resolva os itens acima e rode o instalador de novo."

# ---------------------------------------------------------------- 2. código
step "2. Baixando o Vinco"
export GIT_TERMINAL_PROMPT=0 # nunca pedir usuário/senha do GitHub
NOT_FOUND="Não consegui baixar de github.com/$REPO (branch $BRANCH). Confira a internet e se o repositório está público."
download_tar() { # baixa o código do GitHub para "$1" sem tocar no .env nem nos dados
  local tmp; tmp="$(mktemp -d)"
  curl -fsSL "https://github.com/$REPO/archive/refs/heads/$BRANCH.tar.gz" | tar -xz -C "$tmp" --strip-components=1 || { rm -rf "$tmp"; die "$NOT_FOUND"; }
  mkdir -p "$1"
  (cd "$tmp" && tar -cf - --exclude=./.env --exclude=./data .) | (cd "$1" && tar -xf -)
  rm -rf "$tmp"
}
if [ -n "$LOCAL" ]; then
  ok "Usando os arquivos desta pasta: $DIR"
elif [ -d "$DIR/.git" ]; then
  if [ -n "$(git -C "$DIR" status --porcelain --untracked-files=no)" ]; then
    warn "Há alterações locais em $DIR: não vou atualizar o código para não perdê-las"
  elif git -C "$DIR" pull --ff-only --quiet origin "$BRANCH"; then
    ok "Código atualizado em $DIR"
  else
    warn "Não consegui atualizar o código (git pull). Sigo com a versão que já está em $DIR"
  fi
elif [ -f "$DIR/docker-compose.yml" ]; then
  download_tar "$DIR"; ok "Código atualizado em $DIR"
elif [ -e "$DIR" ] && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
  die "A pasta $DIR já existe e não é uma instalação do Vinco. Escolha outra: $INSTALL_CMD com VINCO_DIR=/outro/caminho antes de bash."
elif [ "$FETCH" = git ]; then
  git clone --quiet --depth 1 --branch "$BRANCH" "https://github.com/$REPO.git" "$DIR" 2>/dev/null || die "$NOT_FOUND"
  ok "Vinco baixado em $DIR"
else
  download_tar "$DIR"; ok "Vinco baixado em $DIR"
fi
cd "$DIR"
mkdir -p data

# Outro Vinco já rodando a partir de outra pasta? (o container se chama "vinco")
other="$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project.working_dir" }}' vinco 2>/dev/null || true)"
if [ -n "$other" ] && [ "$(cd "$other" 2>/dev/null && pwd -P)" != "$(pwd -P)" ]; then
  die "Já existe um Vinco instalado em $other. Para atualizar esse, rode: curl -fsSL https://raw.githubusercontent.com/$REPO/main/install.sh | VINCO_DIR=\"$other\" bash"
fi

# ---------------------------------------------------------------- 3. configuração
step "3. Configuração"
if [ -f .env ] && [ -z "${VINCO_RECONFIGURE:-}" ]; then
  ok "Mantendo a configuração atual (.env). Para refazer as perguntas: VINCO_RECONFIGURE=1"
else
  # Valores atuais (ao reconfigurar) ou sugestões
  cur() { [ -f .env ] && sed -n "s/^$1=//p" .env | tail -1 || true; }
  def_port="$(cur VINCO_PORT)"; def_port="${def_port:-9081}"
  if port_in_use "$def_port" && ! docker ps --format '{{.Names}}' | grep -qx vinco; then
    for p in 9082 9083 9084 9090 9181; do port_in_use "$p" || { def_port=$p; break; }; done
  fi
  def_proj="$(cur PROJECTS_DIR)"
  [ -n "$def_proj" ] || for d in "$HOME/Projects" "$HOME/Projetos" "$HOME/projects" "$HOME/projetos" "$HOME/dev" "$HOME/code"; do [ -d "$d" ] && { def_proj="$d"; break; }; done
  def_docs="$(cur DOCS_ROOT)"
  [ -n "$def_docs" ] || for d in "$HOME/Documentos" "$HOME/Documents"; do [ -d "$d" ] && { def_docs="$d"; break; }; done

  [ "$INTERACTIVE" = 1 ] && printf '  %sEnter aceita o valor sugerido. Deixe uma pasta vazia (digite "-") para não usar.%s\n\n' "$D" "$R" >/dev/tty

  while :; do
    port="$(ask "Porta do painel" "$def_port")"
    [[ "$port" =~ ^[0-9]+$ ]] && [ "$port" -ge 1024 ] && [ "$port" -le 65535 ] || { warn "Porta inválida: use um número entre 1024 e 65535"; [ "$INTERACTIVE" = 1 ] || exit 1; continue; }
    if port_in_use "$port" && ! docker ps --format '{{.Names}}|{{.Ports}}' | grep -q "^vinco|.*:$port->"; then
      warn "A porta $port já está em uso por outro programa"; [ "$INTERACTIVE" = 1 ] || exit 1; continue
    fi
    break
  done

  bind=127.0.0.1
  def_net=n; [ "$(cur VINCO_BIND)" = 0.0.0.0 ] && def_net=s
  if confirm "Abrir pelo celular e outros aparelhos da rede? O painel não tem login" "$def_net"; then bind=0.0.0.0; fi

  pick_dir() { # pick_dir "Pergunta" "sugestão" -> caminho absoluto existente ou vazio
    local v
    while :; do
      v="$(ask "$1" "${2:--}")"
      [ "$v" = - ] && { printf ''; return; }
      v="${v/#\~/$HOME}"
      if [ -d "$v" ]; then (cd "$v" && pwd -P); return; fi
      warn "Pasta não encontrada: $v" >/dev/tty 2>&1 || true
      [ "$INTERACTIVE" = 1 ] || { printf ''; return; }
    done
  }
  projects="$(pick_dir "Pasta dos seus projetos com docker-compose (para subir/parar pelo painel)" "$def_proj")"
  docs="$(pick_dir "Pasta raiz da sua documentação (você escolhe as subpastas depois, no painel)" "$def_docs")"

  control=true
  def_ctl=s; [ "$(cur DOCKER_CONTROL)" = false ] && def_ctl=n
  confirm "Permitir iniciar, parar e reiniciar containers pelo painel?" "$def_ctl" || control=false

  # .env a partir do .env.example (mantém os comentários explicativos)
  set_var() { # set_var NOME valor
    local tmp; tmp="$(mktemp)"
    awk -v k="$1" -v v="$2" 'BEGIN{done=0} $0 ~ "^"k"=" {print k"="v; done=1; next} {print} END{if(!done) print k"="v}' .env > "$tmp" && mv "$tmp" .env
  }
  [ -f .env ] || cp .env.example .env
  set_var VINCO_PORT "$port"
  set_var VINCO_BIND "$bind"
  set_var DOCKER_CONTROL "$control"
  set_var PROJECTS_DIR "$projects"
  set_var DOCS_ROOT "$docs"
  ok "Configuração salva em $DIR/.env"
fi

PORT="$(sed -n 's/^VINCO_PORT=//p' .env | tail -1)"; PORT="${PORT:-9081}"
BIND="$(sed -n 's/^VINCO_BIND=//p' .env | tail -1)"

# ---------------------------------------------------------------- 4. subir
step "4. Subindo o Vinco (a primeira vez demora um pouco: monta a imagem)"
log="$(mktemp)"
if ! docker compose up -d --build >"$log" 2>&1; then
  tail -n 25 "$log" | sed 's/^/    /'
  die "O docker compose falhou (acima, o final da saída; completa em $log)."
fi
rm -f "$log"
ok "Container no ar"
printf '  Esperando o painel responder'
for _ in $(seq 1 60); do
  if curl -fs "http://127.0.0.1:$PORT/api/state" >/dev/null 2>&1; then printf '\n'; ok "Painel no ar"; break; fi
  printf '.'; sleep 1
done
curl -fs "http://127.0.0.1:$PORT/api/state" >/dev/null 2>&1 || { printf '\n'; die "O painel não respondeu. Veja os logs com: docker compose -f \"$DIR/docker-compose.yml\" logs"; }

# ---------------------------------------------------------------- 5. extras GNOME
gnome=0
if [ "$OS" = Linux ] && command -v gnome-shell >/dev/null 2>&1 && [[ "${XDG_CURRENT_DESKTOP:-}" == *GNOME* ]]; then gnome=1; fi
if [ "$gnome" = 1 ]; then
  step "5. Extras do GNOME"
  if [ "$PORT" != 9081 ]; then
    warn "O ícone e o app usam a porta 9081. Com a porta $PORT, eles não vão achar o painel."
  fi
  if confirm "Instalar o ícone ao lado do relógio e o app com janela própria?" s; then
    bash gnome-extension/install.sh | sed 's/^/    /'
    set +e; bash desktop-app/install.sh | sed 's/^/    /'; app_status=${PIPESTATUS[0]}; set -e
    if [ "$app_status" = 2 ] && command -v apt-get >/dev/null 2>&1; then
      if confirm "Falta o WebKitGTK para o app de janela. Instalar agora com sudo apt?" s; then
        sudo apt-get install -y gir1.2-webkit-6.0 </dev/tty && ok "WebKitGTK instalado"
      fi
    fi
    EXTRAS=1
  fi
fi

# ---------------------------------------------------------------- pronto
step "Pronto!"
printf '  Abra: %shttp://localhost:%s%s\n' "$ACC$B" "$PORT" "$R"
if [ "$BIND" = 0.0.0.0 ]; then
  ip="$( (hostname -I 2>/dev/null || ipconfig getifaddr en0 2>/dev/null) | awk '{print $1}')"
  [ -n "$ip" ] && printf '  No celular (mesmo Wi-Fi): %shttp://%s:%s%s\n' "$B" "$ip" "$PORT" "$R"
fi
[ -n "${EXTRAS:-}" ] && printf '  O ícone ao lado do relógio aparece depois de sair e entrar na sessão.\n'
printf '  Instalado em %s. Para atualizar, rode o mesmo comando de novo.\n\n' "$DIR"
