# scripts/deploy/ship.test.sh: ship the real output of bundle.sh, with synthetic image bytes.
SHIP=$REPO/scripts/deploy/ship.sh

ship_fixture() {
  bundle_repo && run_host bash "$BUNDLE"
  same "${rc:?}" 0 "bundle fixture"
  fresh A && echo 'TAG=aaaaaaaaaaaa' >"$TARGET/bundle/MANIFEST" &&
    touch "$TARGET/bundle/lib/obsolete.sh" && chmod 751 "$TARGET" || fail "previous deployment"
  rm -f "$CALLS"/docker.*
  : >"$T/record.args"
  tool_recorder args && record_tools
  stand_in tar "printf '%s\n' \"\$@\" >>'$T/record.args'" ": >'$T/tar.called'" 'exec "$real" "$@"'
  before=$(state)
}

ship_run() {
  local f
  : >"$T/record.args"
  run_host DEPLOY_SECRET_OPENAI_API_KEY="$SECRET" bash "$SHIP" "$@"
  no_leak
  [ -s "$T/record.args" ] || fail "no recorded child arguments"
  lacks "$T/record.args" made-up-value
  same "$(calls docker)|$(calls curl)" "0|0" "no service or image operations"
  for f in "$CALLS"/ssh.*.args; do
    [ -e "$f" ] || continue
    same "$(head -n 2 "$f")" "$(printf '%s\n' -- ops@acceptance.example)" "destination"
    lacks "${f%.args}.env" DEPLOY_SECRET_
  done
}

ship_local() { target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET" && ship_run "$@"; }
ship_ssh() { target DEPLOY_SSH=ops@acceptance.example "DEPLOY_DIR=$TARGET" && ship_run; }

shipped() {
  same "$rc|$(cat "$T/out" "$T/err")" '0|' "shipment"
  unpacked
  diff -r "$T/u" "$TARGET/bundle" || fail "wrong unpacked files"
  grep -qx 'TAG=0123456789ab' "$TARGET/bundle/MANIFEST" || fail "wrong tag"
  [ -x "$TARGET/bundle/deploy" ] || fail "deploy not executable"
}

ship_stopped() {
  refused "$1"
  has "$T/err" 'deploy:ship:'
  same "$(state)" "$before" "must retain previous deployment"
  if [ "$1" != unpack ] && [ "$1" != replace ]; then
    [ ! -e "$T/tar.called" ] || fail "ran tar before a verified copy"
  fi
}

test_ship_creates_a_private_directory_and_installs_only_the_eight_entries() {
  ship_fixture
  TARGET="$T/absent"
  target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET"
  umask 777
  ship_run
  umask 022
  shipped
  same "$(calls ssh)|$(ls -ld "$TARGET" | cut -c 1-10)|$(ls -A "$TARGET")" '0|drwx------|bundle' "fresh target"
  same "$(cd "$TARGET/bundle" && LC_ALL=C ls -A)" "$(printf '%s\n' Caddyfile DEPLOY.md MANIFEST compose.http.yaml compose.yaml deploy images.tar lib)" "entries"
  has "$REPO/package.json" '"deploy:ship": "bash scripts/deploy/ship.sh"'
}

test_ship_replaces_without_merging_or_changing_the_stack() {
  ship_fixture && ship_local && shipped
  same "$(state | grep -v './bundle')" "$(printf '%s\n' "$before" | grep -v './bundle')" "other files"
  same "$(calls ssh)|$(ls -ld "$TARGET" | cut -c 1-10)" '0|drwxr-x--x' "existing directory"
}

test_ship_ssh_quotes_the_directory_and_runs_only_at_the_configured_destination() {
  ship_fixture
  # Keep the developer's git, node and shasum off the remote PATH.
  ln -s "$(command -v tar)" "$HB/tar"
  printf '%s\n' '#!/bin/sh' 'shift 2' 'exec env -i PATH="${PATH#*:}" HOME="$HOME" sh -c "$*"' >"$CALLS/ssh.reply"
  chmod +x "$CALLS/ssh.reply"
  TARGET="$T/it's a target; : > SHOULD_NOT_EXIST"
  ship_ssh && shipped
  [ "$(calls ssh)" -gt 0 ] && [ ! -e SHOULD_NOT_EXIST ] || fail "remote delivery"
}

test_ship_needs_the_current_commit_before_any_target_work() {
  ship_fixture
  mv "$OUT" deploy/out/mindsprout-aaaaaaaaaaaa.tar
  mv "$OUT.sha256" deploy/out/mindsprout-aaaaaaaaaaaa.tar.sha256
  ship_ssh && ship_stopped 'pnpm deploy:bundle'
  same "$(calls ssh)" 0 "target contacted"
}

test_ship_needs_the_matching_checksum_file_before_contacting_the_target() {
  ship_fixture
  rm "$OUT.sha256"
  ship_ssh && ship_stopped checksum
  same "$(calls ssh)" 0 "target contacted"
}

test_ship_refuses_a_bad_sidecar_without_disclosing_it() {
  ship_fixture
  printf '%s  %s\n' "$(sha "$OUT")" "${OUT##*/}" >"$OUT.sha256"
  echo "$SECRET" >>"$OUT.sha256"
  ship_ssh && ship_stopped checksum
  same "$(calls ssh)" 0 "target contacted"
}

test_ship_refuses_arguments() { ship_fixture && ship_local extra && ship_stopped argument; }
test_ship_refuses_a_missing_parent_without_creating_it() {
  ship_fixture
  target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$T/missing/target" && ship_run && ship_stopped directory
  [ ! -e "$T/missing" ] || fail "created missing parent"
}

test_ship_stops_when_copy_fails_before_unpacking() {
  ship_fixture
  tool cat 'if [ "$#" = 0 ]; then echo partial; echo made-up-value-4770 >&2; exit 1; fi' 'exec "$real" "$@"'
  ship_local && ship_stopped copy
}

test_ship_ssh_failure_never_repeats_the_transport_diagnostic() {
  ship_fixture
  printf '%s\n' '#!/bin/sh' 'printf "made-up-%s\n" value-4770; echo error >&2; exit 255' >"$CALLS/ssh.reply" && chmod +x "$CALLS/ssh.reply"
  ship_ssh && ship_stopped copy
  same "$(calls ssh)" 1 "SSH calls"
}

test_ship_detects_a_short_copy_even_if_the_reader_exits_zero() {
  ship_fixture
  tool cat 'if [ "$#" = 0 ]; then head -c 10; exit 0; fi' 'exec "$real" "$@"'
  ship_ssh && ship_stopped copy
}

test_ship_checks_the_copy_and_not_just_the_source() {
  ship_fixture
  tool cat 'if [ "$#" = 0 ]; then LC_ALL=C tr a z; exit; fi' 'exec "$real" "$@"'
  ship_local && ship_stopped checksum
}

test_ship_stops_on_a_different_checksum_even_with_the_right_filename() {
  ship_fixture
  printf '%064d  %s\n' 0 "${OUT##*/}" >"$OUT.sha256"
  ship_ssh && ship_stopped checksum
}

test_ship_refuses_an_incomplete_archive_even_if_its_checksum_matches() {
  ship_fixture
  tar -cf "$OUT" README && printf '%s  %s\n' "$(sha "$OUT")" "${OUT##*/}" >"$OUT.sha256"
  ship_local && ship_stopped unpack
}

test_ship_preserves_the_previous_bundle_when_extraction_fails() {
  ship_fixture
  rm "$T/host/tar"
  ln -s "$(command -v tar)" "$T/host/tar"
  stand_in tar 'case "$1" in *x*) echo made-up-value-4770 >&2; exit 1 ;; esac' 'exec "$real" "$@"'
  ship_local && ship_stopped unpack
}

test_ship_rolls_back_if_the_second_rename_fails() {
  ship_fixture
  stand_in mv "[ ! -f '$T/first' ] || [ -f '$T/second' ] || { : >'$T/second'; exit 1; }" ": >'$T/first'" 'exec "$real" "$@"'
  ship_local && ship_stopped replace
}

ship_repacked() {
  (cd "$T/u" && tar -cf "$T/repo/$OUT" deploy lib images.tar compose.yaml compose.http.yaml Caddyfile MANIFEST DEPLOY.md) &&
    printf '%s  %s\n' "$(sha "$OUT")" "${OUT##*/}" >"$OUT.sha256" || fail "repacking the fixture"
  ship_local && ship_stopped unpack
}

test_ship_refuses_a_different_manifest_tag() {
  ship_fixture && unpacked
  echo TAG=aaaaaaaaaaaa >"$T/u/MANIFEST"
  ship_repacked
}

test_ship_refuses_archive_links_before_extraction() {
  ship_fixture && unpacked
  rm "$T/u/deploy" && ln -s "$T/elsewhere" "$T/u/deploy" || fail "no archive link"
  ship_repacked
  ! grep -qx -- '-xf' "$T/record.args" || fail "extraction started"
}

test_ship_excludes_an_overlapping_replacement() {
  ship_fixture
  mkdir "$TARGET/.ship" && echo 'other copy' >"$TARGET/.ship/partial"
  before=$(state)
  ship_local && ship_stopped copy
}

test_ship_checks_the_digest_with_shasum_on_a_mac_without_sha256sum() {
  ship_fixture && rm "$HB/sha256sum"
  ship_local && shipped
}

test_ship_restores_a_bundle_when_interrupted_between_renames() {
  ship_fixture
  stand_in mv 'if [ "$1" = bundle ]; then "$real" "$@" && kill -TERM "$PPID"; exit; fi' 'exec "$real" "$@"'
  ship_local && refused 'deploy:ship:'
  same "$(state)" "$before" "interrupted replacement"
}

test_ship_keeps_the_only_copy_when_even_the_rollback_move_fails() {
  ship_fixture
  stand_in mv '[ "$1" = bundle ] || exit 1' 'exec "$real" "$@"'
  ship_local && refused '.ship/previous'
  grep -qx 'TAG=aaaaaaaaaaaa' "$TARGET/.ship/previous/MANIFEST" || fail "lost prior bundle"
}

test_ship_rejects_links_and_keeps_their_destinations_intact() {
  ship_fixture
  mv "$TARGET/bundle" "$T/prior" && ln -s "$T/prior" "$TARGET/bundle"
  before=$(state)
  ship_local && ship_stopped replace
  [ -L "$TARGET/bundle" ] && grep -qx 'TAG=aaaaaaaaaaaa' "$T/prior/MANIFEST" || fail "changed prior bundle"
}

test_ship_private_modes_even_when_parent_acl_overrides_umask() {
  ship_fixture
  TARGET="$T/absent"
  # Simulate a default ACL allowing all permissions requested by mkdir.
  tool mkdir 'umask 000; "$real" "$@" || exit 1' 'for path; do :; done' \
    'ls -ld "$path" | cut -c 1-10 >>"$HOME/../modes"'
  ship_local && shipped
  same "$(cat "$T/modes")" "$(printf '%s\n' drwx------ drwx------ drwx------)" "target, staging and new bundle"
}

ship_cleanup_failure() {
  local tag=aaaaaaaaaaaa
  ship_fixture
  tool rm 'echo made-up-value-4770 >&2; exit 1'
  case $1 in
    copy) tool cat 'if [ "$#" = 0 ]; then exit 1; fi' 'exec "$real" "$@"' ;;
    checksum) printf '%064d  %s\n' 0 "${OUT##*/}" >"$OUT.sha256" ;;
    unpack) tar -cf "$OUT" README && printf '%s  %s\n' "$(sha "$OUT")" "${OUT##*/}" >"$OUT.sha256" ;;
    replace) stand_in mv 'exit 1' ;;
    installed) tag=0123456789ab ;;
  esac
  ship_local && refused "$1" && has "$T/err" cleanup
  grep -qx "TAG=$tag" "$TARGET/bundle/MANIFEST" || fail "wrong installed bundle after $1"
  [ -d "$TARGET/.ship" ] || fail "cleanup did not fail"
}

test_ship_cleanup_after_copy_failure() { ship_cleanup_failure copy; }
test_ship_cleanup_after_checksum_failure() { ship_cleanup_failure checksum; }
test_ship_cleanup_after_unpack_failure() { ship_cleanup_failure unpack; }
test_ship_cleanup_after_replace_failure() { ship_cleanup_failure replace; }
test_ship_cleanup_after_success() { ship_cleanup_failure installed; }
