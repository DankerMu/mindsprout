# scripts/deploy/target.test.sh: the target file of design D7.

# refuse_case NAME [LINE...]: with that target file, or none, the wrapper prints one line naming NAME
# (the file itself names no key) and runs nothing on any host. With stderr closed, read_target returns 1,
# for a missing file before it sets a default, and the wrapper prints nothing and runs nothing.
refuse_case() {
  rm -rf deploy "$T/record.args" "${CALLS:?}"/*
  [ $# -eq 1 ] || target "${@:2}"
  run DEPLOY_SSH=made-up@elsewhere.example bash "$WRAPPER" status
  refused "$1"
  [ "$1" != deploy/target.conf ] || lacks "$T/err" DEPLOY_
  same "$(calls ssh)" 0 "$1: ssh calls"
  [ ! -e "$T/record.args" ] || fail "$1: a bundle command ran"
  quiet_dev_refusal -c '. "$1" && read_target' _ "$REPO/scripts/deploy/target.sh"
  run_err closed DEPLOY_SSH=made-up@elsewhere.example bash -c \
    '. "$1"; read_target; echo "$?|$DEPLOY_DIR|$DEPLOY_TRANSPORT|$DEPLOY_TUNNEL_PORT"' _ "$REPO/scripts/deploy/target.sh"
  [[ $(cat "$T/out") == 1\|* ]] || fail "$1: read_target with stderr closed: $(cat "$T/out")"
  [ $# -gt 1 ] || same "$(cat "$T/out")" "1|||" "a missing file with stderr closed: status and settings"
  run_err closed DEPLOY_SSH=made-up@elsewhere.example bash "$WRAPPER" status
  same "$([ "$rc" -ne 0 ] && echo refused)|$(cat "$T/out")|$(calls ssh)" "refused||0" "$1: the wrapper with stderr closed"
  [ ! -e "$T/record.args" ] || fail "$1: a bundle command ran with stderr closed"
}

test_target_refusals_name_the_file_or_the_key() {
  recording_bundle
  local ssh=DEPLOY_SSH=ops@acceptance.example port
  refuse_case deploy/target.conf
  refuse_case DEPLOY_SSH "DEPLOY_DIR=$TARGET"
  refuse_case DEPLOY_SSH DEPLOY_SSH= "DEPLOY_DIR=$TARGET"
  refuse_case DEPLOY_PORT $ssh "DEPLOY_DIR=$TARGET" DEPLOY_PORT=2222
  refuse_case DEPLOY_DIR DEPLOY_TRANSPORT=local DEPLOY_DIR=rel
  refuse_case DEPLOY_TRANSPORT $ssh "DEPLOY_DIR=$TARGET" DEPLOY_TRANSPORT=rsync
  for port in https 443 65536 1023 08443 '8443 x'; do
    refuse_case DEPLOY_TUNNEL_PORT $ssh "DEPLOY_DIR=$TARGET" "DEPLOY_TUNNEL_PORT=$port"
  done
  refuse_case deploy/target.conf $ssh "DEPLOY_DIR=$TARGET" ops@acceptance.example
  refuse_case deploy/target.conf "DEPLOY_DIR=$TARGET" "DEPLOY_SSH = ops@acceptance.example"
}

# read_target_prints: read_target from a shell that exports other values for the four keys.
read_target_prints() {
  run DEPLOY_SSH=made-up@elsewhere.example DEPLOY_DIR=/made-up/elsewhere DEPLOY_TRANSPORT=local DEPLOY_TUNNEL_PORT=9999 bash -c \
    '. "$1" && read_target && echo "$DEPLOY_SSH|$DEPLOY_DIR|$DEPLOY_TRANSPORT|$DEPLOY_TUNNEL_PORT"' \
    _ "$REPO/scripts/deploy/target.sh"
  same "$rc" 0 "read_target exit ($(cat "$T/err"))"
  same "$(cat "$T/out")" "$1" "the target"
}

test_target_defaults_and_accepted_values() {
  target DEPLOY_SSH=ops@acceptance.example
  read_target_prints "ops@acceptance.example|/opt/mindsprout|ssh|8443"
  for port in 1024 65535; do
    target DEPLOY_SSH=ops@acceptance.example "DEPLOY_TUNNEL_PORT=$port"
    read_target_prints "ops@acceptance.example|/opt/mindsprout|ssh|$port"
  done
  target DEPLOY_TRANSPORT=local DEPLOY_DIR=/made-up/target
  read_target_prints "|/made-up/target|local|8443"
  cp "$REPO/deploy/target.conf.example" deploy/target.conf
  read_target_prints "ops@acceptance.example|/opt/mindsprout|ssh|8443"
}
