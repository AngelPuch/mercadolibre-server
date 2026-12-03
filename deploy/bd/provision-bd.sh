#!/usr/bin/env bash
set -euo pipefail

export DEBIAN_FRONTEND=noninteractive

sudo apt-get update
sudo apt-get install -y mysql-server net-tools
sudo systemctl enable --now mysql
sudo systemctl status mysql --no-pager

echo "=== VM-BD lista. Siguiente paso manual: configurar root, mysql_secure_installation, BD, bind-address y ufw ==="
