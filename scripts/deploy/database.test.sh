# scripts/deploy/database.test.sh: the database steps and the Docker boundary shared with up.
db_fixture() {
  mkdir -p "$T/image/db" && cp -R "$REPO/db/migrations" "$T/image/db/" || fail "no image"
  grep -qx 'ENV NODE_ENV=production' "$REPO/Dockerfile" || fail "image environment changed"
  observe_stubs
  mv "$CALLS/docker.reply" "$CALLS/report"
  tool date 'if [ "$*" = "+%s" ]; then
    cd "$HOME/.." && cat clock || exit 1
    if [ -e block ] && [ ! -e reader ]; then echo 1119 >clock; fi
  else [ "$*" = "-u +%Y%m%dT%H%M%SZ" ] && echo 20261212T093000Z; fi'
  ln -s "$(command -v sleep)" "$T/real/sleep"
  # The first retry gets three seconds of budget. The second reaches the deadline.
  cat >"$HB/sleep" <<'STUB'
#!/bin/sh
cd "$HOME/.." || exit 1
if [ -e block ] || [ "$1" != 1 ]; then
  echo "$$" >>timers
  exec ./real/sleep "$@"
fi
[ "$*" = 1 ] || exit 1
case $(cat clock) in 1000) echo 1117 >clock ;; 1117) echo 1120 >clock ;; *) exit 1 ;; esac
STUB
  chmod +x "$HB/sleep"
  echo 1000 >clock
  cat >"$CALLS/docker.reply" <<'STUB'
#!/bin/sh
set -eu
root=${0%/*}/.. && dir="$root/deploy target" && mode=$(cat "$root/mode")
step() { printf '%s\n' "$1" >>"$root/order"; }
die() { printf 'made-up-%s\n' value-7890 >&2; exit 1; }
case $1 in
  image) exit 0 ;;
  ps)
    if [ "$2" = -a ]; then exec "$root/calls/report" "$@"; fi
    step listen
    [ "$#" = 6 ] && [ "$2 $3 $4 $5" = '--no-trunc --filter label=com.docker.compose.project=mindsprout-stack --format' ] &&
      [ "$6" = '{{.ID}} {{.Label "com.docker.compose.service"}} {{.State}} {{.Image}} {{.Ports}}' ] || die
    [ ! -e "$root/inspect-failed" ] || die
    cat "$root/inventory" ;;
  exec)
    step root
    if [ -e "$root/block" ]; then
      trap '' TERM
      echo "$$" >"$root/reader"
      "$root/real/date" +%s >"$root/began"
      echo 1120 >"$root/clock"
      exec "$root/real/sleep" 10
    fi
    if [ -e "$root/slow-root" ]; then echo 1120 >"$root/clock"; fi
    exec "$root/calls/report" "$@" ;;
  compose)
    while [ "$1" != --env-file ]; do shift; done
    shift 2
    case $1 in
      run) [ ! -x "$root/calls/container.reply" ] || exec "$root/calls/container.reply" compose -f "$dir/compose.yaml" --env-file "$dir/secrets.env" "$@"; exit 0 ;;
      up)
        if [ "$*" = 'up -d --pull never app proxy' ]; then
          step start
          [ ! -e "$root/start-failed" ] || die
          case $HTTPS_PUBLISH in
            443) ports="[::]:443->443/tcp, [::]:80->80/tcp" ;;
            *) ports="$HTTPS_PUBLISH->443/tcp" ;;
          esac
          sed -n '/^LOG_LEVEL=/p' "$dir/secrets.env" >"$root/applied"
          printf '%s\n' "abc app running mindsprout-app:$APP_TAG 3000/tcp" 'def db running postgres 5432/tcp' \
            "c01 proxy running caddy 80/tcp, $ports, 443/udp" >"$root/inventory"
          if [ -e "$root/reply" ]; then cp "$root/reply" "$root/inventory"; fi
          printf 'made-up-%s\n' value-7720
        else step db; [ "$*" = 'up -d --no-deps --pull never --wait --wait-timeout 120 db' ] && [ "$mode" != timeout ] || die; fi ;;
      stop) step stop; [ "$*" = 'stop proxy' ] && [ ! -e "$root/stop-failed" ] || die ;;
      exec)
        [ "$2 $3" = '-T db' ] && shift 3 || die
        if [ "$1" = pg_dump ]; then
          step dump; [ "$*" = 'pg_dump -Fc -U mindsprout -d mindsprout' ] || die
          [ "$mode" != empty-dump ] || exit 0
          [ "$mode" != noise ] || { echo diagnostic; exit 0; }
          printf 'PGDMP\000'; [ "$mode" != dump ] || die; echo complete
          exit 0
        fi
        [ "$1 $2 $3 $4 $5 $6 $7 $8 $9" = 'psql -X -w -At -v ON_ERROR_STOP=1 -U mindsprout -d' ] && shift 9 || die
        [ "$1" = mindsprout ] && shift || die
        case "$*" in
          "-c SELECT to_regclass('schema_migrations') IS NOT NULL")
            step table; case $mode in first) echo f ;; query) die ;; garbage) echo '?' ;; *) echo t ;; esac ;;
          "-c SELECT COALESCE(json_agg(name), '[]') FROM schema_migrations")
            step rows; case $mode in rows) die ;; empty) echo '[]' ;; newer) echo '["0001_accounts_and_maps.sql","0008_new.sql"]' ;;
              *) echo '["0001_accounts_and_maps.sql","0007_map_versions.sql"]' ;; esac ;;
          '-1 -c \password mindsprout_app -c ALTER ROLE mindsprout_app LOGIN')
            step role; IFS= read -r pw && IFS= read -r again && [ "$pw" = "$again" ] &&
              [ "$pw" = "$(sed -n "s/^APP_DB_PASSWORD='\(.*\)'$/\1/p" "$dir/secrets.env")" ] && [ "$mode" != role ] || die ;;
          *) die ;;
        esac ;;
      *) die ;;
    esac ;;
  run)
    [ "$2 $3 $4" = '--rm --pull never' ] && shift 4 || die
    if [ "$1 $2 $3" = '-i --network none' ]; then
      shift 4
      step image; [ "$mode" != image ] && [ "$1" = node ] && shift && cd "$root/image" || die
      exec "$root/host/node" "$@"
    fi
    step migrate
    [ "$1 $2" = '--network mindsprout-stack_default' ] && shift 2 || die
    # Docker inherits the image default unless an explicit bare -e unsets it.
    keys=NODE_ENV
    while [ "$1" = -e ]; do
      case $2 in
        NODE_ENV) [ "${NODE_ENV+x}" != x ] && keys=${keys#NODE_ENV} || die ;;
        MIGRATION_DATABASE_URL) [ -n "$MIGRATION_DATABASE_URL" ] && keys="$keys $2" || die ;;
        *) die ;;
      esac
      shift 2
    done
    [ "$keys" = ' MIGRATION_DATABASE_URL' ] && [ "$2 $3" = 'node scripts/db-migrate.mjs' ] && [ "$#" = 3 ] || die
    if [ "$mode" != first ]; then
      printf 'PGDMP\000complete\n' | cmp -s - "$dir/backups/20261212T093000Z-$(cat "$root/tag").dump" || die
    fi
    [ "$mode" != migration ] || die ;;
  *) die ;;
esac
STUB
  chmod +x "$CALLS/docker.reply" && echo first >"$T/mode"
}

up_state() { if [ -n "${CHANGES:-}" ]; then state | grep -vE '\./backups(/20[0-9]+T.*\.dump)?$'; else state; fi; }

# Each Compose call reuses the same files and environment as step 3. The two one-offs have no inherited keys.
check_db_calls() {
  local n=$1 tag=$2 base=$3 host=$4 compose=$5 call got i expected
  same "$(tr '\n' ' ' <"$T/order")" "${ORDER:-db table migrate role}${ending:+ $ending} " "step order"
  for ((i=6;i<=n;i++)); do
    call=$(cat "$CALLS/docker.$i.args") got=$(LC_ALL=C sort "$CALLS/docker.$i.env")
    if [[ $call == compose$'\n'* ]]; then
      [[ $call == "$compose"$'\n'* ]] || fail "Compose arguments $i"
      expected=$host
    else
      expected=$base
      if [ "$i" = "${migration:-}" ]; then
        expected=$(printf '%s\n' "$base" "MIGRATION_DATABASE_URL=$(value MIGRATION_DATABASE_URL)")
        same "$(sed -n 11p "$CALLS/docker.$i.args")" "mindsprout-app:$tag" "migration image"
      elif [[ $call == run$'\n'* ]]; then same "$(sed -n 8p "$CALLS/docker.$i.args")" "mindsprout-app:$tag" "schema image"
      elif [[ $call != ps$'\n'* && $call != exec$'\n'* ]]; then fail "unexpected docker $i"; fi
    fi
    [ "$got" = "$(LC_ALL=C sort <<<"$expected")" ] || fail "docker $i environment"
  done
}

test_up_checks_database_identities_before_starting_db() {
  local key pw change dir="$TARGET/secrets.env"
  up_fixture && cp "$dir" "$T/original" || fail "no original"
  for key in DATABASE_URL MIGRATION_DATABASE_URL; do
    pw=APP_DB_PASSWORD; [ "$key" = DATABASE_URL ] || pw=POSTGRES_PASSWORD
    for change in 's/@db:/@other.example:/' 's/:5432/:5433/' 's|:5432/mindsprout|:5432/postgres|' \
      's|//mindsprout|//other|' 's/@db:/wrong&/'; do
      sed "/^$key=/$change" "$T/original" >"$dir" || fail "cannot change URL"
      ERROR='database credentials' up_run 4 bbbbbbbbbbbb
    done
    # The URL and password match as text, but a delimiter changes the parsed URL.
    sed "/^$pw=/s/'$/bad#'/; /^$key=/s/@db/bad#@db/" "$T/original" >"$dir"
    ERROR='database credentials' up_run 4 bbbbbbbbbbbb
  done
  sed "s/^APP_DB_PASSWORD=.*/APP_DB_PASSWORD='made-up-value-4711'/; s|^DATABASE_URL=.*|DATABASE_URL='${PG}mindsprout_app:made-up-value-4711@$DB'|" \
    "$T/original" >"$dir"
  NOTES=$'deploy: ADMIN_USERNAME is absent; no administrator is designated\ndeploy: AI_PROVIDER is absent; AI 未配置' up_run 8 bbbbbbbbbbbb
}

db_case() {
  local mode=$1 n=$2 ORDER=$3 ERROR=$4 CHANGES=${5:-} dir="$TARGET/backups"
  echo "$mode" >"$T/mode" && echo "$UP_TAG" >"$T/tag"
  up_run "$n" "$UP_TAG" --tag "$UP_TAG"
  if [ -n "$CHANGES" ]; then
    same "$(ls -ld "$dir" | cut -c1-10)" drwx------ "backup directory mode"
    same "$(ls -ld "$dir/20261212T093000Z-$UP_TAG.dump" | cut -c1-10)" -rw------- "dump mode"
    [ -f "$dir/made-up.dump" ] || fail "unrelated file removed"
  fi
}

test_up_stops_before_dump_on_timeout_or_a_failed_or_newer_schema() {
  up_fixture
  db_case timeout 5 db db
  db_case query 6 'db table' schema
  db_case garbage 6 'db table' schema
  db_case rows 7 'db table rows' schema
  db_case image 8 'db table rows image' schema
  db_case newer 8 'db table rows image' schema
}

test_up_never_migrates_on_a_failed_dump_or_unsafe_destination() {
  local dir="$TARGET/backups" dest="20261212T093000Z-$UP_TAG.dump"
  up_fixture
  db_case dump 9 'db table rows image dump' dump
  db_case empty-dump 9 'db table rows image dump' dump
  db_case noise 9 'db table rows image dump' dump
  echo keep >"$dir/$dest"
  db_case collision 8 'db table rows image' dump
  mv "$dir" "$T/outside" && ln -s "$T/outside" "$dir"
  db_case symlink 8 'db table rows image' dump
  same "$(cat "$T/outside/$dest")" keep "symlink target"
}

test_up_completes_the_dump_before_migration_and_keeps_it_on_failure() {
  local shell mode order='db table rows image dump migrate' all=("${SHELLS[@]}") SHELLS=()
  up_fixture
  for shell in "${all[@]}"; do
    SHELLS=("$shell")
    for mode in migration role; do
      if [ "$mode" = migration ]; then db_case migration 10 "$order" migration dump
      else db_case role 11 "$order role" 'role login' dump; fi
      rm "$TARGET/backups/20261212T093000Z-$UP_TAG.dump" || fail "no dump"
    done
  done
}

test_up_dumps_even_an_empty_table_and_keeps_only_five_complete_dumps() {
  local shell mode k dir="$TARGET/backups" all=("${SHELLS[@]}") SHELLS=()
  up_fixture && up_setting LISTEN loopback:8443 && up_setting ADMIN_USERNAME operator && up_setting AI_PROVIDER anthropic
  for shell in "${all[@]}"; do
    SHELLS=("$shell")
    for mode in empty known; do
      for k in {1..5}; do echo "$k" >"$dir/2026120${k}T093000Z-$UP_TAG.dump"; done
      chmod 644 "$dir"/2026120*.dump || fail "cannot prepare public dumps"
      db_case "$mode" 11 'db table rows image dump migrate role' '' dump
      [ ! -e "$dir/20261201T093000Z-$UP_TAG.dump" ] || fail "oldest not removed"
      for k in {2..5}; do
        same "$(cat "$dir/2026120${k}T093000Z-$UP_TAG.dump")" "$k" "retained dump"
        same "$(ls -ld "$dir/2026120${k}T093000Z-$UP_TAG.dump" | cut -c1-10)" -rw------- "retained mode"
      done
      same "$(ls -A "$dir" | wc -l | tr -d ' ')" 6 "five dumps plus unrelated file"
      rm "$dir/20261212T093000Z-$UP_TAG.dump"
    done
  done
}

test_up_stops_when_it_cannot_protect_a_retained_dump() {
  local old="$TARGET/backups/20261201T093000Z-$UP_TAG.dump"
  up_fixture
  echo keep >"$old" && chmod 644 "$old" && ln -s made-up.dump "$TARGET/backups/other" || fail "fixture"
  tool chmod '[ "$1" != 600 ] || exit 1' 'exec "$real" "$@"'
  db_case chmod 8 'db table rows image' dump
  same "$(cat "$old")|$(readlink "$TARGET/backups/other")" 'keep|made-up.dump' "retained and unrelated files"
}

test_up_refuses_to_change_a_linked_dump_during_retention() {
  local path="$TARGET/backups/20261201T093000Z-$UP_TAG.dump"
  up_fixture
  echo outside >"$T/private" && chmod 644 "$T/private" && ln "$T/private" "$path" || fail "no hard link"
  db_case linked 8 'db table rows image' dump
  same "$(ls -ld "$T/private" | cut -c1-10)" -rw-r--r-- "hard link outside backups"
  rm "$path" && ln -s "$T/private" "$path"
  db_case linked 8 'db table rows image' dump
}

test_up_creates_backups_only_after_the_first_deployment() {
  local dir="$TARGET/backups" shell all=("${SHELLS[@]}") SHELLS=()
  up_fixture && up_setting ADMIN_USERNAME operator && up_setting AI_PROVIDER anthropic
  for shell in "${all[@]}"; do
    SHELLS=("$shell")
    rm "$dir"/*.dump && rmdir "$dir" || fail "backups fixture"
    db_case first 8 'db table migrate role' ''
    [ ! -e "$dir" ] || fail "first deployment wrote a dump"
    echo known >"$T/mode" && CHANGES=dump ORDER='db table rows image dump migrate role' up_run 11 "$UP_TAG" --tag "$UP_TAG"
    same "$(ls -ld "$dir" | cut -c1-10)" drwx------ "new directory mode"
  done
}
