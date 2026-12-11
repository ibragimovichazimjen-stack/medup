# MedUp

Tibbiyot talabalari uchun imtihonga tayyorlov platformasi (Node.js + Express 5 + PostgreSQL, PWA).

## Struktura

```
medup/
├── src/
│   ├── server.js            # kirish nuqtasi (listen, graceful shutdown)
│   ├── app.js               # Express ilovasi (middleware, static, health)
│   ├── config/              # env.js (tekshiruv bilan), database.js (pg Pool)
│   ├── middleware/auth.js   # JWT va rollar (admin / superadmin / owner)
│   ├── routes/              # auth, tests, results, announcements, versions, stats, owner, service-worker
│   ├── db/bootstrap.js      # eski bazalar uchun idempotent ALTER'lar
│   └── utils/parser.js      # .txt savollar parseri
├── public/                  # frontend (HTML/CSS/JS, PWA, ikonkalar)
├── database/schema.sql      # bo'sh bazaga boshlang'ich sxema
├── deploy/
│   ├── nginx/               # medup-http.conf, medup.conf, medup-proxy.conf
│   └── systemd/medup.service
├── scripts/                 # setup-server.sh, deploy.sh, backup-db.sh, generate-icons.js
├── docs/DEPLOY.md           # serverga o'rnatish qo'llanmasi
├── storage/uploads/         # vaqtinchalik yuklamalar (gitga kirmaydi)
├── .env / .env.example
└── package.json
```

## Lokal ishga tushirish
```bash
cp .env.example .env        # JWT_SECRET va DB_PASSWORD ni to'ldiring
npm install
psql "$DATABASE_URL" -f database/schema.sql   # yoki: sudo -u postgres psql -d medup -f database/schema.sql
npm run dev
```

Serverga o'rnatish: [`docs/DEPLOY.md`](docs/DEPLOY.md)
Ilova haqida batafsil (rus tilida) — `docs/ABOUT.ru.md`.
