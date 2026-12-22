# deploy/bundle/lib/common.sh: what every subcommand of the bundle command reads (design D6, D7).
# shellcheck shell=sh
DEPLOY_DIR=${DEPLOY_DIR:-/opt/mindsprout}
SECRETS_FILE=$DEPLOY_DIR/secrets.env

# deploy_setting LISTEN|SITE_ADDRESS: prints that setting of the secrets file, nothing when the file or
# the key is absent. It reads no other key: no command prints a value of a secret key.
deploy_setting() {
  case $1 in
    LISTEN | SITE_ADDRESS) ;;
    *) echo "deploy: $1 is not a setting the commands read" >&2 && return 2 ;;
  esac
  [ ! -e "$SECRETS_FILE" ] || sed -n "s/^$1='\(.*\)'\$/\1/p" "$SECRETS_FILE"
}

# docker_cleared [NAME...] -- ARG...: runs `docker ARG...` with the cleared environment of design D6:
# PATH, HOME, the DOCKER_* variables and the variables NAME... the step set. Every other variable is
# removed by name, so no value, a key read from the secrets file included, is ever an argument.
docker_cleared() (
  set -f
  keep=" PATH HOME "
  while [ $# -gt 0 ] && [ "$1" != -- ]; do export "${1?}" && keep="$keep$1 " && shift; done
  [ $# -gt 0 ] || { echo "deploy: docker_cleared takes -- before the docker arguments" >&2 && exit 2; }
  shift && set -- docker "$@"
  # Listed in the byte locale, where sed takes any value, one name per line; a failed listing starts nothing.
  { names=$(env | LC_ALL=C sed -n 's/^\([^=]*\)=.*/\1/p') && [ -n "$names" ]; } || { echo "deploy: cannot list the environment" >&2 && exit 2; }
  # One name per line from a here-document: no global IFS, and no pipeline subshell, so `set --`
  # accumulates in this shell. An empty line (a value line starting with =) names nothing.
  while IFS= read -r name; do
    case "$keep" in *" $name "*) continue ;; esac
    case $name in '' | DOCKER_*) continue ;; esac
    set -- -u "$name" "$@"
  done <<EOF
$names
EOF
  exec env "$@"
)

# deploy_compose [NAME...] -- ARG...: runs `docker compose ARG...` as every bundle command runs Compose
# (design D1, D6), through docker_cleared with the variables NAME... the step set. From LISTEN of the
# secrets file it sets the published address HTTPS_PUBLISH and chooses the compose files of the
# deployment directory; the secrets file is the --env-file:
#   LISTEN absent           HTTPS_PUBLISH=443, every interface   -f compose.yaml -f compose.http.yaml
#   LISTEN=loopback:<port>  HTTPS_PUBLISH=127.0.0.1:<port>       -f compose.yaml
# secrets set writes no LISTEN of another shape and no empty one; either is refused with one line, and
# nothing runs.
deploy_compose() (
  set -f
  names=
  while [ $# -gt 0 ] && [ "$1" != -- ]; do names="$names $1" && shift; done
  [ $# -gt 0 ] || { echo "deploy: deploy_compose takes -- before the compose arguments" >&2 && exit 2; }
  shift && set -- --env-file "$SECRETS_FILE" "$@"
  listen=$(deploy_setting LISTEN) || exit 2
  # A line whose text before its first #, = or : holds LISTEN in any case, read as bytes, must be the
  # one line deploy_setting read, with a value: export, blanks, a BOM, quotes, a colon or a key that
  # merely holds the word are refused below. A comment line and another key's value are not seen.
  named=
  [ ! -e "$SECRETS_FILE" ] || named=$(LC_ALL=C sed -n '/^[^#=:]*[Ll][Ii][Ss][Tt][Ee][Nn]/p' "$SECRETS_FILE") || exit 2
  [ -z "$named" ] || { [ -n "$listen" ] && [ "$named" = "LISTEN='$listen'" ]; } || listen=unread
  if [ -z "$listen" ]; then
    HTTPS_PUBLISH=443 && set -- -f "$DEPLOY_DIR/compose.http.yaml" "$@"
  else
    port=${listen#loopback:}
    case $port in '' | *[!0-9]* | 0* | ??????*) port=0 ;; esac
    [ "$listen" = "loopback:$port" ] && [ "$port" -ge 1024 ] && [ "$port" -le 65535 ] ||
      { echo "deploy: LISTEN is not 'loopback:<port>', single-quoted, with a port from 1024 to 65535" >&2 && exit 2; }
    HTTPS_PUBLISH=127.0.0.1:$port
  fi
  # NAME... are variable names, one word each: split unquoted, with globbing off.
  docker_cleared HTTPS_PUBLISH $names -- compose -f "$DEPLOY_DIR/compose.yaml" "$@"
)
