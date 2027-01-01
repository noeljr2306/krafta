#!/usr/bin/env bash
# Builds the API image, runs it with production settings against the local Postgres, and checks:
# migrations, startup, the escrow, cash and dispute journeys, the ledger, a restored backup, and a clean stop.
# Needs `npm run services:up` and Docker on Linux (it uses the host's network). Never uses a remote database.
set -euo pipefail
cd "$(dirname "$0")/../../.."

IMAGE=krafta-api:check
NAME=krafta-api-check
PORT=4010
DB=krafta_container_check
RESTORED=krafta_container_restored
BUCKET=krafta-check
STORE=krafta-api-check-storage
S3_SECRET=$(openssl rand -hex 16)
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=$(openssl rand -hex 16)
SECRET=$(openssl rand -hex 32)
DB_PORT=${KRAFTA_DB_PORT:-5434}
S3_PORT=9110
CONFIG=$(mktemp -d)

step() { printf '\n== %s\n' "$1"; }
psql_admin() { docker compose exec -T postgres psql -qv ON_ERROR_STOP=1 -U krafta -d krafta "$@"; }
drop_databases() {
  psql_admin -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" -c "DROP DATABASE IF EXISTS $RESTORED WITH (FORCE)" 2>/dev/null
}
cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then docker logs --tail 50 "$NAME" 2>&1 || true; fi
  docker rm -fv "$NAME" "$STORE" >/dev/null 2>&1 || true
  rm -rf "$CONFIG"
  drop_databases || true
  exit "$status"
}
trap cleanup EXIT

step "Build the image"
docker build -q -f apps/api/Dockerfile -t "$IMAGE" .

step "Prepare an empty database and file store"
# A store of its own, because production settings refuse the secret of the one in docker-compose.yml.
docker rm -fv "$NAME" "$STORE" >/dev/null 2>&1 || true
chmod 755 "$CONFIG"
cat >"$CONFIG/s3.json" <<JSON
{ "identities": [{ "name": "check", "credentials": [{ "accessKey": "check", "secretKey": "$S3_SECRET" }],
  "actions": ["Admin", "Read", "Write", "List"] }] }
JSON
docker run -d --name "$STORE" -p "127.0.0.1:$S3_PORT:8333" -v "$CONFIG:/etc/seaweedfs:ro" \
  "$(docker compose config --images storage)" \
  server -dir=/data -ip.bind=0.0.0.0 -s3 -s3.config=/etc/seaweedfs/s3.json \
  -volume.minFreeSpace=500MiB -volume.max=16 -master.volumeSizeLimitMB=64 >/dev/null
curl -sS --fail --retry 60 --retry-delay 1 --retry-all-errors -o /dev/null --aws-sigv4 aws:amz:us-east-1:s3 \
  --user "check:$S3_SECRET" -X PUT "http://127.0.0.1:$S3_PORT/$BUCKET" 2>/dev/null
drop_databases
psql_admin -c "CREATE DATABASE $DB"

database_url() { echo "postgresql://krafta:krafta@localhost:$DB_PORT/$1"; }
# Emails go to an address on this machine that nothing listens on, so none can leave.
in_image() {
  database=$1
  shift
  docker run --network host --add-host api.resend.com:127.0.0.1 \
    -e DATABASE_URL="$(database_url "$database")" -e PORT="$PORT" -e JWT_SECRET="$SECRET" -e WEB_IP_SIGNING_SECRET="$SECRET" \
    -e S3_ENDPOINT="http://localhost:$S3_PORT" -e S3_BUCKET="$BUCKET" \
    -e S3_ACCESS_KEY_ID=check -e S3_SECRET_ACCESS_KEY="$S3_SECRET" \
    -e RESEND_API_KEY=unused -e EMAIL_FROM=no-reply@example.com \
    -e ALLOW_SIMULATED_PAYMENTS=true -e AUTO_RELEASE_ENABLED=true -e ID_RETENTION_ENABLED=true "$@"
}

step "Migrate, as the pre-deploy command does"
in_image "$DB" --rm "$IMAGE" npm run db:migrate

step "Create an admin"
echo "$ADMIN_PASSWORD" | in_image "$DB" --rm -i "$IMAGE" node dist/create-admin.js --email "$ADMIN_EMAIL" --name "Container Check"

step "Start"
in_image "$DB" -d --name "$NAME" "$IMAGE" >/dev/null
curl -sS --fail --retry 30 --retry-delay 1 --retry-all-errors "http://localhost:$PORT/v1/health" 2>/dev/null
echo
[ "$(docker exec "$NAME" id -un)" = node ] || { echo "The container must not run as root"; exit 1; }
docs=$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/docs-json")
[ "$docs" = 404 ] || { echo "/docs-json answered $docs instead of 404"; exit 1; }

step "Journeys"
API_URL="http://localhost:$PORT" ADMIN_EMAIL="$ADMIN_EMAIL" ADMIN_PASSWORD="$ADMIN_PASSWORD" \
  npm run --silent journeys -w @krafta/api-client

step "Stop"
docker stop -t 30 "$NAME" >/dev/null
code=$(docker inspect -f '{{.State.ExitCode}}' "$NAME")
# 143 is SIGTERM, which Nest sends itself again once it has closed. 137 would mean it had to be killed.
[ "$code" = 143 ] || [ "$code" = 0 ] || { echo "The container exited with $code"; exit 1; }
echo "Stopped cleanly ($code)"

step "Ledger"
in_image "$DB" --rm "$IMAGE" node dist/check-ledger.js

step "Back up and restore"
psql_admin -c "CREATE DATABASE $RESTORED"
docker compose exec -T postgres pg_dump -U krafta --format=custom "$DB" |
  docker compose exec -T postgres pg_restore -U krafta --no-owner --exit-on-error --dbname="$RESTORED"
counts() {
  docker compose exec -T postgres psql -At -U krafta -d "$1" -c \
    'SELECT (SELECT count(*) FROM "User"), (SELECT count(*) FROM "Booking"), (SELECT count(*) FROM "LedgerEntry"), (SELECT count(*) FROM "AuditLog")'
}
echo "Users|bookings|ledger|audit: $(counts "$DB")"
[ "$(counts "$DB")" = "$(counts "$RESTORED")" ] || { echo "The restored rows differ: $(counts "$RESTORED")"; exit 1; }
in_image "$RESTORED" --rm "$IMAGE" node dist/check-ledger.js
in_image "$RESTORED" --rm "$IMAGE" npm run db:migrate | tail -n 2

printf '\nAll container checks passed\n'
