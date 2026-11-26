#!/usr/bin/env bash
# Instala/atualiza a extensão "Vinco" no GNOME Shell do usuário atual.
set -euo pipefail
UUID="vinco@vinco"
SRC="$(cd "$(dirname "$0")" && pwd)/$UUID"
DEST="$HOME/.local/share/gnome-shell/extensions/$UUID"

mkdir -p "$DEST"
cp -r "$SRC/." "$DEST/"
echo "Copiado para $DEST"

# Ativa (adiciona à lista de extensões habilitadas, sem duplicar)
current=$(gsettings get org.gnome.shell enabled-extensions)
if [[ "$current" != *"'$UUID'"* ]]; then
  if [[ "$current" == "@as []" || "$current" == "[]" ]]; then
    gsettings set org.gnome.shell enabled-extensions "['$UUID']"
  else
    gsettings set org.gnome.shell enabled-extensions "${current%]*}, '$UUID']"
  fi
  echo "Extensão habilitada."
fi

# No Wayland o GNOME Shell guarda o código da extensão carregado no login:
# código novo só passa a valer depois de sair e entrar na sessão.
if gnome-extensions info "$UUID" >/dev/null 2>&1; then
  echo "Arquivos atualizados. Para o GNOME usar o código novo: encerre a sessão e entre de novo."
else
  echo "Primeira instalação no Wayland: encerre a sessão e entre de novo para o ícone aparecer."
fi
