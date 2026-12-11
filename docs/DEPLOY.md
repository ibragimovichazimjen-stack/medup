# MedUp — serverga o'rnatish (Ubuntu 22.04 / 24.04 + Nginx + PostgreSQL)

Arxitektura:

```
Internet ──443──► Nginx ──┬─► statik fayllar (public/)  — to'g'ridan-to'g'ri
                          └─► Node.js (127.0.0.1:3000)  — API, sw.js   ──► PostgreSQL (localhost)
```

Hamma joyda `medup.example.uz` — o'z domeningiz bilan almashtiring.

## 0. Oldindan kerak bo'lgan narsalar
- Ubuntu server (kamida 1 GB RAM), SSH orqali kirish
- Domen, A-yozuvi server IP'siga qaratilgan (`medup.example.uz` va `www`)
- Google Cloud'da OAuth Client ID (6-bosqichga qarang)

## 1. Serverni tayyorlash
Loyihani serverga yuboring (kompyuteringizdan):
```bash
scp medup.zip user@SERVER_IP:/tmp/
ssh user@SERVER_IP
sudo apt-get install -y unzip
sudo mkdir -p /var/www && cd /var/www
sudo unzip /tmp/medup.zip          # /var/www/medup hosil bo'ladi
cd /var/www/medup
sudo bash scripts/setup-server.sh  # nginx, postgres, node 22, ufw, 'medup' user
sudo chown -R medup:medup /var/www/medup
```

## 2. PostgreSQL baza
Parolni `.env` ichidagi `DB_PASSWORD` dan oling (`grep DB_PASSWORD .env`).
```bash
sudo -u postgres psql <<'SQL'
CREATE USER medup WITH PASSWORD 'BU_YERGA_.env_DAGI_DB_PASSWORD';
CREATE DATABASE medup OWNER medup ENCODING 'UTF8';
SQL

# Jadvallarni yaratish
sudo -u postgres psql -d medup -f /var/www/medup/database/schema.sql
sudo -u postgres psql -d medup -c "GRANT ALL ON ALL TABLES IN SCHEMA public TO medup; GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO medup;"
```

## 3. .env ni sozlash
```bash
cd /var/www/medup
sudo nano .env
```
O'zgartirish shart:
| O'zgaruvchi | Nima qilish |
|---|---|
| `CORS_ORIGIN` | `https://sizning-domen.uz` |
| `DB_PASSWORD` | 2-bosqichdagi parol bilan bir xil |
| `JWT_SECRET` | tayyor; yangisi: `openssl rand -hex 48` |
| `GOOGLE_CLIENT_ID` | 6-bosqichdan |
| `GEMINI_API_KEY` | ixtiyoriy (AI vositalari uchun) |

```bash
sudo chown medup:medup .env && sudo chmod 600 .env
```

## 4. Paketlarni o'rnatish va ishga tushirish (systemd)
```bash
cd /var/www/medup
sudo -u medup npm ci --omit=dev

sudo cp deploy/systemd/medup.service /etc/systemd/system/medup.service
sudo systemctl daemon-reload
sudo systemctl enable --now medup

sudo systemctl status medup --no-pager
curl http://127.0.0.1:3000/healthz        # {"status":"ok",...}
sudo journalctl -u medup -f               # loglar
```

## 5. Nginx + SSL (Let's Encrypt)
**5.1** Avval vaqtinchalik HTTP konfig:
```bash
# domenni almashtiring:
sed -i 's/medup.example.uz/SIZNING-DOMEN.uz/g' deploy/nginx/*.conf

sudo cp deploy/nginx/medup-proxy.conf /etc/nginx/snippets/medup-proxy.conf
sudo cp deploy/nginx/medup-http.conf  /etc/nginx/sites-available/medup
sudo ln -sf /etc/nginx/sites-available/medup /etc/nginx/sites-enabled/medup
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```
**5.2** Sertifikat olish:
```bash
sudo certbot certonly --webroot -w /var/www/certbot \
  -d SIZNING-DOMEN.uz -d www.SIZNING-DOMEN.uz \
  --agree-tos -m sizning@email.uz --no-eff-email
```
**5.3** Yakuniy HTTPS konfig:
```bash
sudo cp deploy/nginx/medup.conf /etc/nginx/sites-available/medup
sudo nginx -t && sudo systemctl reload nginx
```
Sertifikat avtomatik yangilanadi (`systemctl list-timers | grep certbot`). Tekshirish: `sudo certbot renew --dry-run`.

Nginx statik fayllarni (`/var/www/medup/public`) o'qiy olishi uchun:
```bash
sudo chmod o+x /var/www /var/www/medup
sudo chmod -R o+rX /var/www/medup/public
```

## 6. Google orqali kirish
1. https://console.cloud.google.com → APIs & Services → Credentials → **Create credentials → OAuth client ID → Web application**
2. **Authorized JavaScript origins**: `https://SIZNING-DOMEN.uz`
3. Client ID'ni `.env` → `GOOGLE_CLIENT_ID` ga yozing, so'ng `sudo systemctl restart medup`

## 7. Birinchi superadmin (muhim!)
Kodda **id=1 foydalanuvchi — platforma egasi**. Saytga Google orqali birinchi bo'lib **o'zingiz** kiring (profilni to'ldiring), keyin:
```bash
sudo -u postgres psql -d medup -c "SELECT id,email,role FROM users;"
sudo -u postgres psql -d medup -c "UPDATE users SET role='superadmin' WHERE id=1;"
```
Boshqa foydalanuvchilarga rolni keyin superadmin panelidan berasiz.

## 8. Zaxira (backup)
```bash
sudo crontab -e
# har kuni 03:00 da:
0 3 * * * /var/www/medup/scripts/backup-db.sh >> /var/log/medup-backup.log 2>&1
```
Tiklash: `gunzip -c backup.sql.gz | sudo -u postgres psql -d medup`

## 9. Yangilash (keyingi versiyalar)
Git bilan: `sudo -u medup bash scripts/deploy.sh`
Zip bilan: yangi fayllarni ustiga yozing → `sudo -u medup npm ci --omit=dev` → `sudo systemctl restart medup`
(`.env` va `storage/uploads/` ni o'chirib yubormang.)

## Tekshiruv ro'yxati
- [ ] `https://SIZNING-DOMEN.uz/healthz` → `{"status":"ok"}`
- [ ] Bosh sahifa ochiladi, `http://` → `https://` ga o'tadi
- [ ] Google bilan kirish ishlaydi
- [ ] Admin: txt fayl yuklash ishlaydi (5 MB gacha)
- [ ] `sudo ufw status` — faqat 22, 80, 443 ochiq (5432 va 3000 **yopiq**)

## Muammolar
| Belgi | Sabab / yechim |
|---|---|
| 502 Bad Gateway | Node ishlamayapti: `journalctl -u medup -n 50` |
| `JWT_SECRET` xatosi | `.env` yo'q yoki `chown medup` qilinmagan |
| `password authentication failed` | `.env` dagi `DB_PASSWORD` ≠ postgres paroli |
| 403 statik fayllarda | `chmod o+x /var/www /var/www/medup` (5.3 oxiri) |
| Google "origin_mismatch" | 6-bosqichda domen to'g'ri yozilmagan |
| Eski sahifa ko'rinadi | PWA keshi: brauzerda Application → Clear storage |
