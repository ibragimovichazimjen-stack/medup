#!/usr/bin/env bash
# Yangilash: serverda  `sudo -u medup bash scripts/deploy.sh`  (git ishlatilsa)
set -euo pipefail
APP_DIR="${APP_DIR:-/var/www/medup}"
cd "$APP_DIR"

echo "==> Kodni yangilash"
git pull --ff-only

echo "==> Paketlar (production)"
npm ci --omit=dev

echo "==> Servisni qayta ishga tushirish"
sudo systemctl restart medup
sleep 2
curl -fsS http://127.0.0.1:3000/healthz && echo && echo "==> Tayyor"
