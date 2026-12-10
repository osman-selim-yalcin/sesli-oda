# Sesli Oda (agalar.app) — Postgres + Yerel Medya Taşıma Rehberi

`sesli-oda` zaten VPS'te Docker + Cloudflare Tunnel ile çalışıyor; bu paket yalnız **Supabase Cloud veritabanı ve `media` depolamasını** aynı sunucudaki kendi **Postgres 17 + PostgREST + yerel `/srv/sesli-oda/media`** klasörüne taşır (~60 MB toplam ek RAM).

## Adım 1 — Yeni `store.js` sürümünü yayınla
`store.js` artık `POSTGREST_URL` ve `MEDIA_DIR` tanımlıysa doğrudan yerel PostgREST + diski kullanır; tanımlı değilse eski Supabase Cloud ile çalışmaya devam eder (sıfır kesinti).

## Adım 2 — Sunucuda dizin ve dosyaları yerleştir

```bash
cd /srv/sesli-oda/app
sudo install -d -o root -g root -m 755 /srv/sesli-oda/data/db
sudo install -d -o 1000 -g 1000 -m 750 /srv/sesli-oda/media
sudo install -d -o root -g root -m 700 /srv/sesli-oda/backups

sudo install -o root -g root -m 644 deploy/postgres/compose.postgres.yml /srv/sesli-oda/compose.postgres.yml
sudo install -o root -g root -m 644 deploy/postgres/init.sql /srv/sesli-oda/postgres-init.sql
```

## Adım 3 — Yeni Postgres + PostgREST sırlarını üret

```bash
node /srv/sesli-oda/app/deploy/postgres/gen-pgrst-env.mjs
```

Çıkan `POSTGRES_PASSWORD` ve `PGRST_JWT_SECRET` satırlarını `/srv/sesli-oda/.env` dosyasına ekle (eski `SUPABASE_URL` ve `SUPABASE_SECRET_KEY` değerlerini veri taşıma bitene kadar sakla).

## Adım 4 — Yerel `db` ve `rest` konteynerlerini aç ve canlı veriyi taşı

```bash
# 1) Yerel Postgres + PostgREST'i aç
sudo docker compose -p sesli-oda \
  -f /srv/sesli-oda/compose.yml -f /srv/sesli-oda/compose.postgres.yml \
  --project-directory /srv/sesli-oda/app --env-file /srv/sesli-oda/.env \
  up -d db rest

# 2) Kısa geçiş penceresi: app'i durdur ki taşınırken yeni yazma kaçmasın
sudo docker compose -p sesli-oda -f /srv/sesli-oda/compose.yml --env-file /srv/sesli-oda/.env stop app

# 3) Supabase Cloud DB + media bucket'ını taşı
sudo CLOUD_DB_URL="postgresql://postgres.<ref>:PAROLA@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" \
  SOURCE_URL="https://<ref>.supabase.co" \
  SOURCE_SERVICE_KEY="<eski supabase cloud secret key>" \
  bash /srv/sesli-oda/app/deploy/postgres/migrate-from-supabase.sh

# 4) /srv/sesli-oda/.env içinde SUPABASE_URL ve SUPABASE_SECRET_KEY değerlerini Adım 3'teki yeni değerlerle değiştir
sudo nano /srv/sesli-oda/.env

# 5) /usr/local/sbin/sesli-oda-yayin içindeki compose() komutuna `-f /srv/sesli-oda/compose.postgres.yml` ekle
#    veya compose.postgres.yml servislerini /srv/sesli-oda/compose.yml içine birleştir.

# 6) Uygulamayı yerel Postgres + /media ile yeniden aç
sudo docker compose -p sesli-oda \
  -f /srv/sesli-oda/compose.yml -f /srv/sesli-oda/compose.postgres.yml \
  --project-directory /srv/sesli-oda/app --env-file /srv/sesli-oda/.env \
  up -d --force-recreate app
```

## Günlük Yedekleme
```bash
0 3 * * * docker exec sesli-oda-db-1 pg_dump -U postgres sesli_oda | gzip > /srv/sesli-oda/backups/sesli_oda_$(date +\%Y\%m\%d).sql.gz
```
