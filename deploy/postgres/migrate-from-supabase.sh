#!/usr/bin/env bash
# Sesli Oda (agalar.app) canlı veri taşıma betiği: Supabase Cloud -> yerel Postgres + /srv/sesli-oda/media.
#
# Kullanım (sunucuda root olarak, sesli-oda-db-1 sağlıklı açıldıktan sonra):
#   CLOUD_DB_URL="postgresql://postgres.<ref>:PAROLA@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" \
#   SOURCE_URL="https://<ref>.supabase.co" \
#   SOURCE_SERVICE_KEY="<eski supabase cloud service key>" \
#   bash /srv/sesli-oda/app/deploy/postgres/migrate-from-supabase.sh
set -euo pipefail

: "${CLOUD_DB_URL:?CLOUD_DB_URL gerekli (Supabase Session Pooler URI, port 5432)}"

BASE_DIR=${BASE_DIR:-/srv/sesli-oda}
ENV_FILE=${ENV_FILE:-$BASE_DIR/.env}
DB_CONTAINER=${DB_CONTAINER:-sesli-oda-db-1}
BACKUP_DIR=${BACKUP_DIR:-$BASE_DIR/backups}
MEDIA_DIR=${MEDIA_DIR:-$BASE_DIR/media}
STAMP=$(date -u +%Y%m%dT%H%M%SZ)

PG_PASS=$(awk -F= '$1 == "POSTGRES_PASSWORD" { sub(/^[^=]*=/, ""); print; exit }' "$ENV_FILE")
: "${PG_PASS:?$ENV_FILE içinde POSTGRES_PASSWORD yok}"

mkdir -p -m 700 "$BACKUP_DIR"

echo "==> 1/4 Supabase Cloud public şeması yedekleniyor ($BACKUP_DIR)..."
docker exec -i "$DB_CONTAINER" pg_dump "$CLOUD_DB_URL" \
  --schema=public \
  --no-owner \
  --no-privileges \
  > "$BACKUP_DIR/agalar_${STAMP}.public.sql"

echo "==> 2/4 Yerel sesli_oda veritabanına geri yükleniyor..."
docker exec -i "$DB_CONTAINER" psql -v ON_ERROR_STOP=1 -U postgres -d sesli_oda \
  < "$BACKUP_DIR/agalar_${STAMP}.public.sql"

echo "==> 3/4 authenticator parolası ve service_role yetkileri güncelleniyor..."
docker exec -i "$DB_CONTAINER" psql -v ON_ERROR_STOP=1 -U postgres -d sesli_oda -v pgpass="$PG_PASS" <<'SQL'
alter role authenticator with password :'pgpass';
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- Özet doğrulama
select
  (select count(*) from public.accounts) as accounts,
  (select count(*) from public.rooms) as rooms,
  (select count(*) from public.room_state) as room_state,
  (select count(*) from public.sessions) as sessions;
SQL

echo "==> 4/4 Media dosyaları (/srv/sesli-oda/media) indiriliyor..."
if [[ -n ${SOURCE_URL:-} && -n ${SOURCE_SERVICE_KEY:-} ]]; then
  install -d -o 1000 -g 1000 -m 750 "$MEDIA_DIR"
  SOURCE_URL="$SOURCE_URL" \
  SOURCE_SERVICE_KEY="$SOURCE_SERVICE_KEY" \
  MEDIA_DIR="$MEDIA_DIR" \
  node "$BASE_DIR/app/deploy/postgres/sync-media.mjs"
  chown -R 1000:1000 "$MEDIA_DIR"
else
  echo "  (Atlandı: media bucket dosyalarını indirmek için SOURCE_URL ve SOURCE_SERVICE_KEY verip sync-media.mjs çalıştır.)"
fi

echo "==> Tamamlandı! Yedek: $BACKUP_DIR/agalar_${STAMP}.public.sql"
