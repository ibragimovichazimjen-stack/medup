#!/usr/bin/env bash
# Ubuntu 22.04/24.04 uchun bir martalik tayyorlash. root sifatida ishga tushiring:
#   sudo bash scripts/setup-server.sh
set -euo pipefail
[ "$EUID" -eq 0 ] || { echo "root kerak (sudo)"; exit 1; }

apt-get update
apt-get install -y curl ca-certificates gnupg ufw nginx postgresql postgresql-contrib certbot git

# Node.js 22 LTS
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# Tizim foydalanuvchisi va papkalar
id medup >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin medup
mkdir -p /var/www/medup /var/www/certbot /var/backups/medup
chown -R medup:medup /var/www/medup /var/backups/medup

# Firewall
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo "Tayyor. Keyingi qadam: docs/DEPLOY.md (3-bosqich — baza yaratish)"
