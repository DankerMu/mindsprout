# scripts/deploy/build.test.sh: pnpm deploy:build and the environment check of design D2, run on the
# development machine (run_host): git for the tree, node for the check, the docker stub for the build.
BUILD=$REPO/scripts/deploy/build.sh

# Made-up digests of the two pinned images: 64 lowercase hexadecimal characters each.
PG_DIGEST=$(printf '0123456789abcdef%.0s' 1 2 3 4) CADDY_DIGEST=$(printf 'fedcba9876543210%.0s' 1 2 3 4)

compose_with_pins() {
  sed -E "s/(mindsprout-postgres:sha256-)[0-9a-f]{64}/\1$PG_DIGEST/; s/(mindsprout-caddy:sha256-)[0-9a-f]{64}/\1$CADDY_DIGEST/" \
    "$REPO/deploy/compose.yaml"
}

# repo [PINS...]: a committed repository in $T/repo, the current directory from then on, with the tree's
# .gitignore, the tree's deploy/compose.yaml with the made-up digests, and a .tool-versions of made-up
# pins (nodejs 9.8.7, pnpm 6.5.4 unless PINS are given). The docker stub answers an image inspection
# with linux/amd64.
repo() {
  mkdir -p "$T/repo/deploy" && cd "$T/repo" || fail "no repository directory"
  [ $# -gt 0 ] || set -- 'nodejs 9.8.7' 'pnpm 6.5.4'
  cp "$REPO/.gitignore" .gitignore && printf '%s\n' "$@" >.tool-versions && printf 'x\n' >README
  compose_with_pins >deploy/compose.yaml
  run_host git init -q && commit && inspect_answers linux/amd64
}
# commit: commits every change of the repository in the current directory.
commit() {
  run_host git -c user.name=made-up -c user.email=made-up@build.example add -A &&
    run_host git -c user.name=made-up -c user.email=made-up@build.example commit -qm made-up
  same "$rc" 0 "committing the repository ($(cat "$T/err"))"
}
# inspect_answers PLATFORM: the docker stub prints PLATFORM for `docker image inspect`, nothing otherwise.
inspect_answers() {
  printf '%s\n' '#!/bin/sh' "[ \"\$1 \$2\" != 'image inspect' ] || echo $1" >"$CALLS/docker.reply" && chmod +x "$CALLS/docker.reply"
}
# pulled NAME REPOSITORY DIGEST: the docker argument lists that pull, inspect and tag one pinned image.
pulled() {
  printf '%s\n' pull --platform linux/amd64 "${2}@sha256:$3" image inspect --format '{{.Os}}/{{.Architecture}}' \
    "${2}@sha256:$3" tag "${2}@sha256:$3" "$1:sha256-$3"
}

# builds_tag: the last run exited 0 after the docker calls that built the commit's tag for linux/amd64
# and then pulled, inspected and tagged the two pinned images, in that order and no other.
builds_tag() {
  local commit n
  same "$rc" 0 "deploy:build exit ($(cat "$T/err"))"
  run_host git rev-parse HEAD && commit=$(cat "$T/out")
  same "$(calls docker)" 7 "docker calls"
  same "$(for n in 1 2 3 4 5 6 7; do cat "$CALLS/docker.$n.args"; done)" "$(printf '%s\n' buildx build \
    --platform linux/amd64 --provenance=false --build-arg NODE_VERSION=9.8.7 --build-arg PNPM_VERSION=6.5.4 \
    --tag "mindsprout-app:${commit:0:12}" --load . && pulled mindsprout-postgres postgres "$PG_DIGEST" &&
    pulled mindsprout-caddy caddy "$CADDY_DIGEST")" "docker arguments"
}

# A reference of each shape below is refused: the pins' shape is anchored at both ends, has exactly 64
# lowercase hexadecimal characters and the local name of its own service. With stderr closed, pinned
# prints nothing and returns 1.
test_build_refuses_a_pinned_reference_of_another_shape_and_runs_no_docker() {
  repo
  local at=@ upper cases ref
  upper=$(printf '%s' "$CADDY_DIGEST" | tr a-f A-F)
  cases=("db|postgres:16" "db|mindsprout-caddy:sha256-$PG_DIGEST" "proxy|caddy${at}sha256:$CADDY_DIGEST"
    "proxy|registry.example/mindsprout-caddy:sha256-$CADDY_DIGEST" "proxy|mindsprout-caddy:sha256-${CADDY_DIGEST:1}"
    "proxy|mindsprout-caddy:sha256-${CADDY_DIGEST}0" "proxy|mindsprout-caddy:sha256-$upper")
  for ref in "${cases[@]}"; do
    sed -E "/^  ${ref%%|*}:/,/^    image:/ s#^    image: .*#    image: ${ref#*|}#" "$REPO/deploy/compose.yaml" >deploy/compose.yaml
    commit && run_host bash "$BUILD" && refused "${ref#*|}"
    same "$(calls docker)" 0 "docker calls for ${ref#*|}"
    run_err closed CMD=deploy:build bash -c '. "$1" && load_image_reader && pinned "mindsprout-$2" "$3"' _ "$REPO/scripts/deploy/commit.sh" \
      "$([ "${ref%%|*}" = db ] && echo postgres || echo caddy)" "${ref%%|*}"
    same "$rc|$(cat "$T/out")" "1|" "pinned ${ref#*|} with stderr closed"
  done
}

test_build_refuses_a_pinned_image_that_is_not_linux_amd64() {
  repo && inspect_answers linux/arm64
  run_host bash "$BUILD" && refused "mindsprout-postgres:sha256-$PG_DIGEST"
  same "$(calls docker)" 3 "docker calls"
  ! grep -qx tag "$CALLS"/docker.*.args || fail "an image not linux/amd64 was tagged"
  rm "$CALLS"/docker.*.* && HB="$T/host:$HB" run_err closed bash "$BUILD"
  same "$([ "$rc" -ne 0 ] && echo refused)|$(calls docker)" "refused|3" "with stderr closed: status and docker calls"
  ! grep -qx tag "$CALLS"/docker.*.args || fail "with stderr closed, an image not linux/amd64 was tagged"
  quiet_dev_refusal "$BUILD"
  ! grep -qx tag "$CALLS"/docker.*.args || fail "a failed diagnostic allowed tagging"
}

test_clean_tree_stops_without_stdout_when_stderr_fails() {
  repo && printf 'notes\n' >notes.txt
  quiet_dev_refusal -c 'CMD=deploy:build; . "$1" && clean_tree' _ "$REPO/scripts/deploy/commit.sh"
  same "$(calls docker)" 0 'docker calls for a dirty tree'
}

# Run the scripts in the dirty repository itself. Sourcing a modified helper
# even to report that the tree is dirty would execute its uncommitted contents.
test_build_and_bundle_reject_dirty_libraries_before_sourcing_them() {
  local file change cmd
  repo && mkdir -p scripts/deploy deploy/bundle/lib &&
    cp "$REPO"/scripts/deploy/{build,bundle,commit,target}.sh scripts/deploy/ &&
    cp "$REPO"/deploy/bundle/lib/{common,images}.sh deploy/bundle/lib/ && commit || fail 'no scripts in fixture'
  for file in deploy/bundle/lib/common.sh scripts/deploy/target.sh deploy/bundle/lib/images.sh; do
    for change in removed edited; do
      case $change in
        removed) rm "$file" || fail "remove $file" ;;
        edited) printf '%s\n' 'echo unexpected-output' >>"$file" || fail "change $file" ;;
      esac
      for cmd in build bundle; do
        run_host bash "scripts/deploy/$cmd.sh"
        same "$rc|$(calls docker)" '1|0' "$cmd with $file $change"
        [ ! -s "$T/out" ] && [ ! -e deploy/out ] || fail "$cmd with $file $change produced output"
        printf 'deploy:%s: the working tree is not clean; commit or stash first\n' "$cmd" |
          cmp -s - "$T/err" || fail "$cmd with $file $change: wrong diagnostic"
      done
      if [ "$file" != scripts/deploy/target.sh ]; then
        run_host bash -c '. scripts/deploy/target.sh && read_target'
        same "$rc" 1 'missing target status'
        refused 'deploy/target.conf: missing'
      fi
      run_host git checkout -q -- "$file"
      same "$rc" 0 "restore $file in fixture"
    done
  done
}

test_commit_refusal_after_cd_preserves_the_callers_settings_and_signal_handler() {
  repo && printf 'notes\n' >notes.txt
  run_host bash -c '
    CMD=deploy:build DEPLOY_DIR=
    trap "exit 3" PIPE
    handler=$(trap -p PIPE)
    cd "$1" && . scripts/deploy/commit.sh && cd "$2" || exit 2
    clean_tree
    status=$?
    [ -z "$DEPLOY_DIR" ] && [ "$(trap -p PIPE)" = "$handler" ] || exit 2
    exit "$status"
  ' _ "$REPO" "$PWD"
  same "$rc" 1 'original status, settings and SIGPIPE handler'
  refused 'deploy:build: the working tree is not clean'
}

test_bundle_preserves_an_existing_archive_without_stdout_when_stderr_fails() {
  bundle_repo && mkdir deploy/out && echo 'winning archive' >"$OUT" || fail 'no archive'
  quiet_dev_refusal "$BUNDLE"
  same "$(calls docker)|$(cat "$OUT")|$(ls -A deploy/out)" "0|winning archive|${OUT##*/}" 'no further steps'
}

test_build_refuses_a_modified_tracked_file_and_an_untracked_file() {
  repo
  printf 'y\n' >>README
  run_host bash "$BUILD" && refused "working tree is not clean"
  grep -q '^deploy:build: ' "$T/err" || fail 'missing deploy:build: prefix'
  run_host git checkout -q -- README && printf 'notes\n' >notes.txt
  run_host bash "$BUILD" && refused "working tree is not clean"
  rm notes.txt && mkdir "$T/plain" && cd "$T/plain" || fail "no directory"
  run_host "GIT_CEILING_DIRECTORIES=$T" bash "$BUILD"
  [ "$rc" -ne 0 ] || fail "deploy:build outside a repository: exit 0"
  same "$(calls docker)" 0 "docker calls"
}

test_build_refuses_an_untracked_file_when_git_hides_untracked_files() {
  repo && run_host git config status.showUntrackedFiles no && printf 'notes\n' >notes.txt
  run_host bash "$BUILD" && refused "working tree is not clean"
  same "$(calls docker)" 0 "docker calls"
}

test_build_refuses_a_tool_versions_without_a_pin() {
  repo 'nodejs 9.8.7'
  run_host bash "$BUILD" && refused pnpm
  same "$(calls docker)" 0 "docker calls"
  HB="$T/host:$HB" run_err closed bash "$BUILD"
  same "$([ "$rc" -ne 0 ] && echo refused)|$(calls docker)" "refused|0" "with stderr closed: status and docker calls"
}

test_build_defaults_the_locale_only_when_missing_or_empty() {
  local setting
  repo
  for setting in unset empty explicit; do
    case $setting in
      unset) run_host env -u LANG bash "$BUILD" ;;
      empty) run_host LANG= bash "$BUILD" ;;
      explicit) run_host LANG=POSIX LC_ALL=C bash "$BUILD" ;;
    esac
    builds_tag
    if [ "$setting" = explicit ]; then
      has "$CALLS/docker.1.env" 'LANG=POSIX'
      has "$CALLS/docker.1.env" 'LC_ALL=C'
    else
      has "$CALLS/docker.1.env" 'LANG=C'
      lacks "$CALLS/docker.1.env" 'LC_ALL='
    fi
    rm "$CALLS"/docker.*.*
  done
}

test_build_tags_the_commit_for_amd64_without_a_target_and_with_the_ignored_target_and_bundle() {
  repo
  run_host bash "$BUILD" && builds_tag
  rm "$CALLS"/docker.*.*
  target DEPLOY_SSH=ops@acceptance.example && mkdir deploy/out && printf 'bundle\n' >deploy/out/mindsprout-0123456789ab.tar
  run_host bash "$BUILD" && builds_tag
}

# check ENV...: the environment check, built in $T/check as the image builds it, run with ENV only.
check() { run_host "$@" node "$T/check/scripts/deploy/env-check.js"; }

test_environment_check_accepts_the_app_keys_and_names_invalid_fields_without_values() {
  (cd "$REPO" && run_host sh scripts/deploy/env-check-build.sh "$T/check" && same "$rc" 0 "the check's build ($(cat "$T/err"))") || exit 1
  ln -s "$REPO/node_modules" "$T/node_modules"
  # The formats of secrets init (design D6), made at run time from made-up text: 64 hex, 44 base64.
  run_host node -p 'const b = (s) => Buffer.from(s); `${b("made-up-password-4716-made-up-47").toString("hex")} ${b("made-up-secret-4713-made-up-4713").toString("base64")}`'
  local pw key && read -r pw key <"$T/out" && [ ${#pw} -eq 64 ] && [ ${#key} -eq 44 ] || fail "made-up values"
  local app=(NODE_ENV=production LOG_LEVEL=info "DATABASE_URL=postgres://mindsprout_app:$pw@db.example:5432/mindsprout") v
  local optional=(ADMIN_USERNAME= AI_PROVIDER= AI_MODEL= ANTHROPIC_BASE_URL= ANTHROPIC_API_KEY= OPENAI_BASE_URL=
    OPENAI_API_KEY= AI_CONTEXT_TOKENS= OTEL_EXPORTER_OTLP_ENDPOINT=)
  check "${app[@]}" "PROVIDER_KEY_ENCRYPTION_SECRET=$key" "${optional[@]}"
  same "$rc|$(cat "$T/out" "$T/err")" "0|" "a valid environment"
  check "${app[@]}" "PROVIDER_KEY_ENCRYPTION_SECRET=$key" AI_PROVIDER=openai-compatible OPENAI_API_KEY=made-up-value-4711
  refused OPENAI_BASE_URL && has "$T/err" AI_MODEL
  for v in made-up-value-4711 "$pw" "$key"; do lacks "$T/out" "$v" && lacks "$T/err" "$v"; done
  check "${app[@]}" PROVIDER_KEY_ENCRYPTION_SECRET=made-up-value-4714 AI_PROVIDER=anthropic \
    ANTHROPIC_API_KEY=made-up-value-4711 AI_MODEL=made-up-model ANTHROPIC_BASE_URL=made-up-value-4715
  refused PROVIDER_KEY_ENCRYPTION_SECRET && has "$T/err" ANTHROPIC_BASE_URL
  for v in made-up-value-4711 made-up-value-4714 made-up-value-4715 made-up-model "$pw"; do
    lacks "$T/out" "$v" && lacks "$T/err" "$v"
  done
}
