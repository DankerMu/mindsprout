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
