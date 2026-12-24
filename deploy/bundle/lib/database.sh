# deploy/bundle/lib/database.sh: steps 4–8 of up (D5, D7).
# shellcheck shell=sh

db_exec() { deploy_compose APP_TAG -- exec -T db "$@"; }
db_sql() { db_exec psql -X -w -At -v ON_ERROR_STOP=1 -U mindsprout -d mindsprout "$@"; }

# Only an explicit absent-table answer skips the dump. JSON keeps a name with
# embedded whitespace or a newline intact. Read the selected image without a network.
up_schema() (
  present=$(db_sql -c "SELECT to_regclass('schema_migrations') IS NOT NULL") || exit 1
  case $present in
    f) printf '%s\n' first; exit ;;
    t) ;;
    *) exit 1 ;;
  esac
  rows=$(db_sql -c "SELECT COALESCE(json_agg(name), '[]') FROM schema_migrations") || exit 1
  printf '%s\n' "$rows" | docker_cleared -- run --rm --pull never -i --network none "mindsprout-app:$APP_TAG" node -e '
    const fs = require("node:fs");
    const names = new Set(fs.readdirSync("db/migrations", {withFileTypes:true}).filter(f => f.isFile()).map(f => f.name));
    const applied = JSON.parse(fs.readFileSync(0, "utf8"));
    if (!Array.isArray(applied) || !applied.every(name => names.has(name))) process.exit(1);
  ' >/dev/null || exit 1
  printf '%s\n' existing
)

dump_time() (
  case $1 in ????????T??????Z) clock=${1#*T} ;; *) exit 1 ;; esac
  case ${1%T*}${clock%Z} in *[!0-9]*) exit 1 ;; esac
)

# Collect only our own UTC timestamp + tag names, oldest first. Reserve one slot
# for this deployment even if two tags land in the same second.
up_dump() (
  umask 077
  export LC_ALL=C
  dir=$DEPLOY_DIR/backups
  [ ! -L "$dir" ] && { [ -d "$dir" ] || mkdir "$dir"; } && chmod 700 "$dir" || exit 1
  now=$(date -u +%Y%m%dT%H%M%SZ) && dump_time "$now" || exit 1
  dest=$dir/$now-$APP_TAG.dump
  [ ! -e "$dest" ] && [ ! -L "$dest" ] || exit 1
  set +f
  set --
  for file in "$dir"/????????T??????Z-????????????.dump; do
    name=${file##*/} && tag=${name#*-}
    dump_time "${name%-*}" || continue
    case ${tag%.dump} in *[!0123456789abcdef]*) continue ;; esac
    # Do not chmod an unrelated inode reachable through another name.
    [ -f "$file" ] && [ ! -L "$file" ] && [ "$(ls -dn "$file" | awk '{print $2}')" = 1 ] && chmod 600 "$file" || exit 1
    set -- "$@" "$file"
  done
  # Publish only after pg_dump has exited successfully. A hard link refuses
  # a second dump with the same name instead of replacing an existing backup.
  tmp=$(mktemp "$dir/.dump.XXXXXX") || exit 1
  trap 'rm -f "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  db_exec pg_dump -Fc -U mindsprout -d mindsprout >"$tmp" && [ "$(head -c 5 "$tmp")" = PGDMP ] && ln "$tmp" "$dest" || exit 1
  while [ "$#" -gt 4 ]; do rm "$1" && shift || exit 1; done
)

# Neither the URL nor the role password is part of an argument. The cleared
# shell assigns the URL before exec. psql's \password reads twice
# on stdin (no TTY), encrypting the password before issuing the SQL.
up_database() (
  # init preserves existing URLs. Bind both to the database being checked
  # and dumped, rejecting any password that would need URL escaping.
  unset line pg ap value url app
  while IFS= read -r line || [ -n "$line" ]; do
    value=${line#*=\'} && value=${value%\'}
    case $line in
      POSTGRES_PASSWORD=*) pg=$value ;;
      APP_DB_PASSWORD=*) ap=$value ;;
      DATABASE_URL=*) app=$value ;;
      MIGRATION_DATABASE_URL=*) url=$value ;;
    esac
  done <"$SECRETS_FILE"
  case ${pg:-}${ap:-} in *[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._~-]*) refuse 1 'invalid database credentials' ;; esac
  [ -n "${pg:-}" ] && [ -n "${ap:-}" ] && database_url DATABASE_URL && [ "${app:-}" = "$value" ] &&
    database_url MIGRATION_DATABASE_URL && [ "${url:-}" = "$value" ] || refuse 1 'database credentials do not match the deployment'
  deploy_compose APP_TAG -- up -d --no-deps --pull never --wait --wait-timeout 120 db </dev/null >/dev/null 2>&1 ||
    refuse 1 'db step failed: could not start db or confirm it healthy within 120 s'
  schema=$(up_schema 2>/dev/null) || refuse 1 'schema check failed: cannot confirm all recorded migrations exist in the selected image'
  case $schema in
    existing) up_dump 2>/dev/null || refuse 1 'dump step failed: cannot write or retain the database dump' ;;
    first) ;;
    *) refuse 1 'schema check failed' ;;
  esac
  # NODE_ENV is absent in the cleared client, so bare -e removes the image's production default.
  printf '%s\n' "$url" | docker_cleared --migration-url -- run --rm --pull never --network mindsprout-stack_default \
    -e MIGRATION_DATABASE_URL -e NODE_ENV "mindsprout-app:$APP_TAG" node scripts/db-migrate.mjs >/dev/null 2>&1 ||
    refuse 1 'migration step failed'
  printf '%s\n' "$ap" "$ap" | db_sql -1 -c '\password mindsprout_app' -c 'ALTER ROLE mindsprout_app LOGIN' >/dev/null 2>&1 ||
    refuse 1 'role login step failed'
)
