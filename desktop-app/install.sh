#!/usr/bin/env bash
# Instala o app "Vinco" (janela própria) para o usuário atual.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
APP_ID="io.github.vinco.Vinco"
DEST="$HOME/.local/share/vinco"
ICONS="$HOME/.local/share/icons/hicolor/scalable/apps"
APPS="$HOME/.local/share/applications"

# Versão anterior (painel-servicos): leva os dados do app para as pastas novas e remove o atalho antigo
for base in "$HOME/.local/share" "$HOME/.config" "$HOME/.cache"; do
  if [ -d "$base/painel-servicos" ] && [ ! -e "$base/vinco" ]; then mv "$base/painel-servicos" "$base/vinco"; fi
done
rm -f "$APPS/io.github.painelservicos.Painel.desktop" "$ICONS/io.github.painelservicos.Painel.svg" "$HOME/.local/share/vinco/painel-servicos.js"

mkdir -p "$DEST" "$ICONS" "$APPS"
cp "$HERE/vinco.js" "$DEST/vinco.js"
cp "$HERE/../public/icon.svg" "$ICONS/$APP_ID.svg"
sed "s|@APP_PATH@|$DEST/vinco.js|" "$HERE/$APP_ID.desktop" > "$APPS/$APP_ID.desktop"
command -v update-desktop-database >/dev/null && update-desktop-database "$APPS" 2>/dev/null || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
echo "App instalado: $APPS/$APP_ID.desktop"

if ! ls /usr/lib/*/girepository-1.0/WebKit-6.0.typelib >/dev/null 2>&1; then
  echo
  echo "Falta o WebKitGTK (motor que desenha o painel dentro da janela). Instale com:"
  echo "  sudo apt install gir1.2-webkit-6.0"
  exit 2
fi
echo "Pronto. Abra pelo ícone ao lado do relógio ou procurando \"Vinco\" nos apps."
