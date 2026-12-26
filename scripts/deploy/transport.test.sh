# scripts/deploy/transport.test.sh: the transport and the wrapper of design D7.
SECRET=made-up-value-4712 ODD_ARG="it's \$(id) \"x\""

# wrapper_runs_recorded VAR=value: from a shell exporting it and DEPLOY_SECRET_OPENAI_API_KEY the wrapper
# runs ./deploy in <DEPLOY_DIR>/bundle/, passes arguments, output and exit status, and leaks no value.
wrapper_runs_recorded() {
  recording_bundle
  run DEPLOY_SECRET_OPENAI_API_KEY=$SECRET "$1" bash "$WRAPPER" status --tag "$ODD_ARG"
  same "$rc|$(cat "$T/out")|$(cat "$T/err")" "7|recorded-out|recorded-err" "exit status, stdout and stderr"
  same "$(cat "$T/record.args")" "$(printf '%s\n' "$TARGET/bundle" status --tag "$ODD_ARG")" "directory and arguments"
  has "$T/record.env" "DEPLOY_DIR=$TARGET"
  lacks "$T/record.env" DEPLOY_SECRET_
  for f in "$T/out" "$T/err" "$T/record.args" "$T/record.env" "$CALLS"; do lacks "$f" "$SECRET"; done
}

test_ssh_transport_runs_the_command_in_the_bundle_directory_of_the_destination() {
  target DEPLOY_SSH=ops@acceptance.example "DEPLOY_DIR=$TARGET"
  wrapper_runs_recorded DEPLOY_EMULATED=1
  has "$T/record.env" DEPLOY_REQUIRE_LOOPBACK=1
  lacks "$T/record.env" DEPLOY_EMULATED
  same "$(calls ssh)" 1 "ssh calls"
  same "$(sed '3s/.*/CMD/' "$CALLS/ssh.1.args")" "$(printf '%s\n' -- ops@acceptance.example CMD)" "ssh arguments"
  lacks "$CALLS/ssh.1.env" DEPLOY_SECRET_
  lacks "$CALLS/ssh.1.env" DEPLOY_EMULATED
}

test_local_transport_runs_the_command_in_the_bundle_directory() {
  target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET"
  wrapper_runs_recorded DEPLOY_REQUIRE_LOOPBACK=1
  has "$T/record.env" DEPLOY_EMULATED=1
  lacks "$T/record.env" DEPLOY_REQUIRE_LOOPBACK
  same "$(calls ssh)" 0 "ssh calls"
}

test_wrapper_passes_a_refusal_of_the_bundle_command_on() {
  target DEPLOY_TRANSPORT=local "DEPLOY_DIR=$TARGET"
  run bash "$WRAPPER" frobnicate
  refused frobnicate
}

# The login-shell cleanup must not change the destination, working directory,
# command or quoting. The staged entry separately verifies its resulting environment.
expected_ssh_args() {
  local prefix='set +ax; { unset DEPLOY_EMULATED _ms && _ms=$(export -p) || exit 1; '
  prefix+='while [ "$_ms" != "${_ms#*DEPLOY_SECRET_}" ]; do _ms=${_ms#*DEPLOY_SECRET_}; '
  prefix+='unset "DEPLOY_SECRET_${_ms%%[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_]*}" || exit 1; done; unset _ms; } 2>/dev/null && '
  printf '%s\n' -- ops@acceptance.example "${prefix}cd '$TARGET/bundle' && DEPLOY_DIR='$TARGET' DEPLOY_REQUIRE_LOOPBACK=1 ./deploy $1"
}
