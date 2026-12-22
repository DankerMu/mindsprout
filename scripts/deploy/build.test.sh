# scripts/deploy/build.test.sh: pnpm deploy:build and the environment check of design D2, run on the
# development machine (run_host): git for the tree, node for the check, the docker stub for the build.
BUILD=$REPO/scripts/deploy/build.sh

# repo [PINS...]: a committed repository in $T/repo, the current directory from then on, with the tree's
# .gitignore and a .tool-versions of made-up pins (nodejs 9.8.7, pnpm 6.5.4 unless PINS are given).
repo() {
  mkdir "$T/repo" && cd "$T/repo" || fail "no repository directory"
  local git=(git -c user.name=made-up -c user.email=made-up@build.example)
  [ $# -gt 0 ] || set -- 'nodejs 9.8.7' 'pnpm 6.5.4'
  cp "$REPO/.gitignore" .gitignore && printf '%s\n' "$@" >.tool-versions && printf 'x\n' >README
  run_host "${git[@]}" init -q && run_host "${git[@]}" add -A && run_host "${git[@]}" commit -qm made-up
  same "$rc" 0 "committing the repository ($(cat "$T/err"))"
}

# builds_tag: the last run exited 0 after one docker call that built the commit's tag for linux/amd64.
builds_tag() {
  local commit
  same "$rc" 0 "deploy:build exit ($(cat "$T/err"))"
  run_host git rev-parse HEAD && commit=$(cat "$T/out")
  same "$(calls docker)" 1 "docker calls"
  same "$(cat "$CALLS/docker.1.args")" "$(printf '%s\n' buildx build --platform linux/amd64 --provenance=false \
    --build-arg NODE_VERSION=9.8.7 --build-arg PNPM_VERSION=6.5.4 --tag "mindsprout-app:${commit:0:12}" --load .)" "docker arguments"
}

test_build_refuses_a_modified_tracked_file_and_an_untracked_file() {
  repo
  printf 'y\n' >>README
  run_host bash "$BUILD" && refused "working tree is not clean"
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
}

test_build_tags_the_commit_for_amd64_without_a_target_and_with_the_ignored_target_and_bundle() {
  repo
  run_host bash "$BUILD" && builds_tag
  rm "$CALLS"/docker.*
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
