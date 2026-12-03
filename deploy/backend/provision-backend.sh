#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${1:-https://github.com/AngelPuch/mercadolibre-server.git}"
export DEBIAN_FRONTEND=noninteractive

sudo apt-get update
sudo apt-get install -y apache2 openssl git curl net-tools
sudo systemctl enable --now apache2

export NVM_DIR="$HOME/.nvm"
if [[ ! -d "$NVM_DIR" ]]; then
  curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
fi

[[ -s "$NVM_DIR/nvm.sh" ]] && \. "$NVM_DIR/nvm.sh"

nvm install 20
nvm alias default 20
node -v
npm -v

cd "$HOME"
if [[ ! -d "$HOME/mercadolibre-server" ]]; then
  git clone "$REPO_URL" mercadolibre-server
fi

cd "$HOME/mercadolibre-server"
mkdir -p uploads log
npm ci --ignore-scripts

echo "=== VM-Backend lista. Siguiente paso manual: crear .env, correr migraciones/seeders, PM2, Apache 443 y ufw ==="
