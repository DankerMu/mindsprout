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
  mkdir -p "$T/repo/deploy/bundle/lib" "$T/repo/scripts/deploy" && cd "$T/repo" || fail "no repository directory"
  cp "$REPO"/scripts/deploy/{build,bundle,commit}.sh scripts/deploy/ &&
    cp "$REPO/deploy/bundle/lib/images.sh" deploy/bundle/lib/ || fail 'missing image reader'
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
  local at=@ upper cases ref service image
  upper=$(printf '%s' "$CADDY_DIGEST" | tr a-f A-F)
  cases=("db|postgres:16" "db|mindsprout-caddy:sha256-$PG_DIGEST" "proxy|caddy${at}sha256:$CADDY_DIGEST"
    "proxy|registry.example/mindsprout-caddy:sha256-$CADDY_DIGEST" "proxy|mindsprout-caddy:sha256-${CADDY_DIGEST:1}"
    "proxy|mindsprout-caddy:sha256-${CADDY_DIGEST}0" "proxy|mindsprout-caddy:sha256-$upper")
  for ref in "${cases[@]}"; do
    sed -E "/^  ${ref%%|*}:/,/^    image:/ s#^    image: .*#    image: ${ref#*|}#" "$REPO/deploy/compose.yaml" >deploy/compose.yaml
    commit && run_host bash "$BUILD" && refused "${ref#*|}"
    service=${ref%%|*} image=mindsprout-postgres
    [ "$service" != proxy ] || image=mindsprout-caddy
    same "$(cat "$T/err")" "deploy:build: the $service image of deploy/compose.yaml is not $image:sha256-<digest>: ${ref#*|}" "invalid pin"
    same "$(calls docker)" 0 "docker calls for ${ref#*|}"
    run_err closed CMD=deploy:build bash -c '. "$1" && pinned "$2" "$3"' _ "$REPO/deploy/bundle/lib/images.sh" "$image" "$service"
    same "$rc|$(cat "$T/out")" "1|" "pinned ${ref#*|} with stderr closed"
  done
}

# Replace one service image with a moving tag, leaving a nested or earlier digest as bait.
decoy_pin() {
  local ref=postgres:16
  [ "$1" != proxy ] || ref=caddy:2
  compose_with_pins | awk -v service="$1" -v kind="$2" -v ref="$ref" '
    $0 == "  " service ":" { found=1 }
    found && /^    image:/ && kind != "document" {
      if (kind == "quoted") print "    \"image\": " ref
      if (kind == "space") print "    image : " ref
      if (kind == "merge") print "    <<: {image: \"" ref "\"}"
      print "    x-pin:\n  " $0; found=0; next
    }
    { print }
    END { if (kind == "document") print "---\nservices: {" service ": {image: \"" ref "\"}}" }'
}

# A second document invalidates the whole stack, regardless of which image is read first.
decoy_error() {
  if [ "$2" = document ]; then echo 'deploy/compose.yaml contains multiple documents'
  else echo "expected one plain $1 image in deploy/compose.yaml"; fi
}

test_build_refuses_decoy_pins_without_contacting_docker() {
  repo
  local service kind
  for service in db proxy; do
    for kind in quoted space document merge; do
      decoy_pin "$service" "$kind" >deploy/compose.yaml && commit || fail 'no decoy'
      run_host bash "$BUILD"
      refused 'deploy:build:'
      same "$(cat "$T/err")" "deploy:build: $(decoy_error "$service" "$kind")" "$service $kind error"
      same "$(calls docker)" 0 "$service $kind: Docker calls"
    done
  done
}

test_build_reports_unsupported_stack_structure_without_blaming_one_service() {
  repo
  local line
  for line in '---' 'services:' 'include: [other.yaml]'; do
    { echo "$line" && compose_with_pins; } >deploy/compose.yaml && commit || fail 'no stack'
    run_host bash "$BUILD"
    refused 'deploy:build:'
    same "$(cat "$T/err")" 'deploy:build: deploy/compose.yaml must have one services block without includes or document markers' "$line"
    same "$(calls docker)" 0 "Docker calls for $line"
  done
}

# Check the tracked stack against a YAML parser independently of the POSIX
# reader. Keep Compose features that could supply another image out of both
# files. Only this development test needs the repository's YAML dependency.
check_stack_images() (
  local app db proxy CMD=deploy
  . "$REPO/deploy/bundle/lib/images.sh" || exit 1
  db=$(pinned mindsprout-postgres db "$1") && proxy=$(pinned mindsprout-caddy proxy "$1") || exit 1
  app=$(compose_image app "$1") && [ "$app" = 'mindsprout-app:${APP_TAG:-}' ] ||
    { echo 'deploy/compose.yaml: the app image must use APP_TAG'; exit 1; }
  cd "$REPO" && node - "$1" "$2" "$app" "$db" "$proxy" <<'CHECK'
const { readFileSync } = require('node:fs');
const { parseAllDocuments, visit, isPair, isAlias } = require('yaml');
const [base, overlay, app, db, proxy] = process.argv.slice(2);
function check(file, images) {
  const text = readFileSync(file, 'utf8');
  const docs = parseAllDocuments(text);
  if (docs.length > 1) throw Error('multiple documents');
  const [doc] = docs;
  if (!doc || doc.errors.length || doc.warnings.length || /^(?:---|\.\.\.)/m.test(text))
    throw Error('expected a single valid unmarked document');
  const expected = new Set();
  for (const [name, value] of Object.entries(images)) {
    const image = doc.getIn(['services', name, 'image'], true);
    if (image?.value !== value || image.type !== 'PLAIN')
      throw Error(name + ' image differs from the shell reader');
    expected.add(image);
  }
  visit(doc, (_, node, parents) => {
    const service = parents.find((p) => isPair(p) && ['db', 'proxy', 'app'].includes(p.key?.value));
    const where = service ? service.key.value + ': ' : '';
    if (isAlias(node) || node?.anchor || node?.tag) throw Error(where + 'unexpected YAML indirection');
    if (!isPair(node)) return;
    const { key, value } = node;
    if (key.type !== 'PLAIN' || ['<<', 'include', 'extends'].includes(key.value))
      throw Error(where + 'unexpected key or merge');
    if (key.value === 'image' && !expected.has(value)) throw Error(where + 'unexpected image declaration');
  });
  const services = Object.keys(doc.toJS().services).sort().join(' ');
  if (services !== (file === base ? 'app db proxy' : 'proxy')) throw Error('unexpected services');
}
let label = 'deploy/compose.yaml';
try {
  check(base, { app, db, proxy });
  label = 'deploy/compose.http.yaml';
  check(overlay, {});
} catch (error) {
  console.error(label + ': ' + error.message);
  process.exitCode = 1;
}
CHECK
)

test_tracked_stack_images_match_their_service_and_the_http_overlay_supplies_none() {
  local base=$REPO/deploy/compose.yaml http=$REPO/deploy/compose.http.yaml
  (cd "$REPO" && git ls-files --error-unmatch deploy/compose{,.http}.yaml) >/dev/null || fail 'missing tracked stack'
  check_stack_images "$base" "$http" || fail 'stack image check'
}

test_stack_guard_rejects_ambiguous_images_and_overrides() {
  local service kind row reason base=$REPO/deploy/compose.yaml http=$REPO/deploy/compose.http.yaml
  for service in db proxy; do
    for kind in quoted space document merge; do
      decoy_pin "$service" "$kind" >"$T/stack" || fail 'no decoy'
      ! check_stack_images "$T/stack" "$http" >"$T/reason" 2>&1 || fail "missing guard for $service $kind"
      printf 'deploy: %s\n' "$(decoy_error "$service" "$kind")" | cmp -s - "$T/reason" ||
        fail "wrong guard error for $service $kind: $(cat "$T/reason")"
    done
  done
  for row in '    image: caddy:2|proxy: unexpected image declaration' '    extends: other|proxy: unexpected key or merge' \
    'include: [other.yaml]|unexpected key or merge' 'services: {}|expected a single valid unmarked document' \
    '    x-hidden: {image: caddy:2}|proxy: unexpected image declaration' '    <<: {restart: always}|proxy: unexpected key or merge' \
    '    "image": caddy:2|proxy: unexpected key or merge' '    x-flag: &flag true|proxy: unexpected YAML indirection' \
    '    x-flag: !reset false|expected a single valid unmarked document' '  db: {}|unexpected services' \
    $'---\nservices: {}|multiple documents'; do
    kind=${row%|*} reason=${row#*|}
    { cat "$http" && printf '%s\n' "$kind"; } >"$T/http" || fail 'no overlay'
    ! check_stack_images "$base" "$T/http" >"$T/reason" 2>&1 || fail "unchecked HTTP overlay: $kind"
    printf 'deploy/compose.http.yaml: %s\n' "$reason" | cmp -s - "$T/reason" ||
      fail "wrong HTTP overlay error for $kind: $(cat "$T/reason")"
  done
}

test_stack_guard_rejects_unexpected_yaml_even_when_the_reader_finds_a_digest() {
  local kind row reason http=$REPO/deploy/compose.http.yaml
  for row in '      continued|db image differs from the shell reader' '    extends: other|db: unexpected key or merge' \
    '    x-flag: {image: other}|db: unexpected image declaration' '    "image": other|expected a single valid unmarked document'; do
    kind=${row%|*} reason=${row#*|}
    compose_with_pins | awk -v extra="$kind" '{print} /^    image: mindsprout-postgres:/ {print extra}' >"$T/stack"
    ! check_stack_images "$T/stack" "$http" >"$T/reason" 2>&1 || fail "unexpected YAML accepted: $kind"
    printf 'deploy/compose.yaml: %s\n' "$reason" | cmp -s - "$T/reason" ||
      fail "wrong stack error for $kind: $(cat "$T/reason")"
  done
}

# Simulate an older working-tree reader that ignores the input from Git.
hide_image_edits() {
  local reader=deploy/bundle/lib/images.sh
  run_host git update-index --skip-worktree deploy/compose.yaml "$reader"
  same "$rc" 0 "hiding reader and pins"
  cp "$reader" "$T/reader" && cp deploy/compose.yaml "$T/original" &&
    sed -E "s/[0-9a-f]{64}/$(printf '%064d' 7)/g" "$T/original" >deploy/compose.yaml || fail 'no hidden pins'
  cat >"$reader" <<'READER' || fail 'no hidden reader'
: >reader-ran
pinned() { awk -v key="$1:" '$1=="image:" && index($2, key)==1 {print $2}' deploy/compose.yaml; }
READER
}

test_build_uses_the_committed_reader_and_pins_even_when_both_are_hidden() {
  repo && hide_image_edits
  run_host bash scripts/deploy/build.sh
  [ ! -e reader-ran ] || fail 'sourced the hidden reader'
  builds_tag
}

test_build_and_bundle_refuse_a_commit_without_the_image_reader() {
  local cmd
  repo && rm deploy/bundle/lib/images.sh && commit || fail 'no fixture'
  for cmd in build bundle; do
    run_host bash "$REPO/scripts/deploy/$cmd.sh"
    refused "deploy:$cmd: cannot load the committed image reader"
    same "$(calls docker)" 0 "$cmd: no Docker without a committed reader"
    [ ! -e deploy/out ] || fail 'unexpected output directory'
  done
}

test_build_refuses_failed_git_reads_even_after_complete_output() {
  repo
  local path
  stand_in git '"$real" "$@" || exit 1' 'case $* in "cat-file blob "*:"$FAILED_PATH") exit 1 ;; esac'
  for path in deploy/bundle/lib/images.sh deploy/compose.yaml; do
    run_host "FAILED_PATH=$path" bash scripts/deploy/build.sh
    refused 'deploy:build: cannot load the committed'
    same "$(calls docker)" 0 "$path: Docker calls after a failed read"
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
