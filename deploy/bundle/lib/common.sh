# deploy/bundle/lib/common.sh: what every subcommand of the bundle command reads (design D6, D7).
# shellcheck shell=sh
DEPLOY_DIR=${DEPLOY_DIR:-/opt/mindsprout}
SECRETS_FILE=$DEPLOY_DIR/secrets.env
BUNDLE_DIR=${BUNDLE_DIR:-.} # set by deploy, the unpacked bundle: deploy, lib/, images.tar, the stack files, MANIFEST
# The keys of the secrets file (design D6), the one list every subcommand reads: init writes INIT_KEYS, in that order;
# set writes the ten plain settings and the two API keys, which are secret keys like the five values init generates.
INIT_KEYS='POSTGRES_PASSWORD APP_DB_PASSWORD DATABASE_URL MIGRATION_DATABASE_URL PROVIDER_KEY_ENCRYPTION_SECRET NODE_ENV LOG_LEVEL'
PLAIN_KEYS='SITE_ADDRESS LISTEN ADMIN_USERNAME AI_PROVIDER AI_MODEL ANTHROPIC_BASE_URL OPENAI_BASE_URL AI_CONTEXT_TOKENS LOG_LEVEL OTEL_EXPORTER_OTLP_ENDPOINT'
API_KEYS='ANTHROPIC_API_KEY OPENAI_API_KEY'

# refuse STATUS TEXT: writes the line "deploy: TEXT" on stderr, TEXT literal in every shell, and exits with
# STATUS. The exit does not depend on the write: with stderr closed, full or a pipe whose reader is gone,
# the status is STATUS too and nothing goes to stdout. A subshell makes the write with SIGPIPE ignored, so
# every command the caller starts finds SIGPIPE as the caller found it. The subshell's stdout is stderr:
# bash 3.2 writes the line of a printf whose write failed once more, later, on the stdout it then holds.
refuse() {
  (trap '' PIPE; printf 'deploy: %s\n' "$2") >&2 || :
  exit "$1"
}

# listed WORD LIST: WORD is one of the words of LIST, which are separated by blanks.
listed() { case " $2 " in *" $1 "*) ;; *) return 1 ;; esac; }

# manifest NAME: prints the value of the one line NAME=<value> of the bundle's MANIFEST. With no MANIFEST,
# no such line, two of them or an empty value it prints nothing and returns non-zero: the caller names its step.
manifest() {
  LC_ALL=C awk -v k="$1=" 'index($0, k) == 1 { n++; v = substr($0, length(k) + 1) }
    END { if (n != 1 || v == "") exit 1; print v }' "$BUNDLE_DIR/MANIFEST" 2>/dev/null
}

# secrets_checked: the secrets file, read as bytes, is in the one dialect of design D6, in which Compose
# reads what the commands read. Every line is KEY='value', the value not empty and without a single quote
# or a backslash; there is no other line, no carriage return, no NUL and no key twice. Otherwise one line
# names the number of the first line that is not, and nothing of its content, and the status is 2.
secrets_checked() (
  [ -f "$SECRETS_FILE" ] && [ -r "$SECRETS_FILE" ] || refuse 2 "cannot read the secrets file"
  # Some awks end a line at a NUL, so tr makes it a carriage return; a failed tr leaves one at the end.
  why=$({ LC_ALL=C tr '\000' '\r' <"$SECRETS_FILE" 2>/dev/null || printf '\r'; } | LC_ALL=C awk -v q="'" '
    BEGIN { re = "^[A-Z_][A-Z0-9_]*=" q "[^" q "\\\\]+" q "$" }
    index($0, "\r") || $0 !~ re { print "line " NR " of the secrets file is not KEY=" q "value" q; exit 1 }
    { k = substr($0, 1, index($0, "=") - 1) }
    k in seen { print "line " NR " of the secrets file repeats the key of line " seen[k]; exit 1 }
    { seen[k] = NR }') && exit 0
  refuse 2 "${why:-cannot check the secrets file}"
)

# deploy_setting LISTEN|SITE_ADDRESS: prints that setting of the secrets file, nothing when the file or
# the key is absent. It reads no other key: no command prints a value of a secret key. A file that
# secrets_checked refuses is not read. Any other NAME is refused: the shell that calls it exits 2.
deploy_setting() {
  case $1 in
    LISTEN | SITE_ADDRESS) ;;
    *) refuse 2 "$1 is not a setting the commands read" ;;
  esac
  [ ! -e "$SECRETS_FILE" ] || { secrets_checked && LC_ALL=C sed -n "s/^$1='\(.*\)'\$/\1/p" "$SECRETS_FILE"; }
}

# docker_cleared [NAME...] -- ARG...: runs `docker ARG...` with the cleared environment of design D6:
# PATH, HOME, the DOCKER_* variables and the variables NAME... the step set. Every other variable is
# removed by name, so no value, a key read from the secrets file included, is ever an argument.
docker_cleared() (
  set -f
  keep=" PATH HOME "
  while [ $# -gt 0 ] && [ "$1" != -- ]; do export "${1?}" && keep="$keep$1 " && shift; done
  [ $# -gt 0 ] || refuse 2 "docker_cleared takes -- before the docker arguments"
  shift && set -- docker "$@"
  # Listed in the byte locale, where sed takes any value, one name per line; a failed listing starts nothing.
  { names=$(env | LC_ALL=C sed -n 's/^\([^=]*\)=.*/\1/p') && [ -n "$names" ]; } || refuse 2 "cannot list the environment"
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

# loopback_listen VALUE: VALUE is a LISTEN of the one shape secrets set writes and deploy_compose takes (design D1, D6):
# loopback:<port>, the port from 1024 to 65535 in digits without a leading zero. No process gets VALUE.
loopback_listen() (
  port=${1#loopback:}
  case $port in '' | *[!0-9]* | 0* | ??????*) exit 1 ;; esac
  [ "$1" = "loopback:$port" ] && [ "$port" -ge 1024 ] && [ "$port" -le 65535 ]
)

# site_address VALUE: VALUE is a SITE_ADDRESS secrets set writes, raw text of the Caddyfile (design D4, D6): four numbers
# from 0 to 255 without a leading zero joined by dots, or else, when it holds another byte than a digit or a dot, labels of
# ASCII letters, digits and inner hyphens, each at most 63 bytes, joined by dots, 253 bytes in all. No process gets VALUE.
site_address() (
  LC_ALL=C v=$1
  case $v in '' | *[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-]* | [.-]* | *[.-] | *..* | *.-* | *-.*) exit 1 ;; esac
  [ ${#v} -le 253 ] || exit 1
  case $v in *[!0123456789.]*) ;; *) set -f && IFS=. && set -- $v && [ $# -eq 4 ] || exit 1
    for n; do case $n in [0-9] | [1-9][0-9] | 1[0-9][0-9] | 2[0-4][0-9] | 25[0-5]) ;; *) exit 1 ;; esac; done && exit 0 ;; esac
  while [ -n "$v" ]; do l=${v%%.*} && v=${v#"$l"} && v=${v#.} && [ ${#l} -le 63 ] || exit 1; done
)

# deploy_compose [NAME...] -- ARG...: runs `docker compose ARG...` as every bundle command runs Compose
# (design D1, D6), through docker_cleared with the variables NAME... the step set. From LISTEN of the
# secrets file it sets the published address HTTPS_PUBLISH and chooses the compose files of the
# deployment directory; the secrets file is the --env-file:
#   LISTEN absent           HTTPS_PUBLISH=443, every interface   -f compose.yaml -f compose.http.yaml
#   LISTEN=loopback:<port>  HTTPS_PUBLISH=127.0.0.1:<port>       -f compose.yaml
# A secrets file that deploy_setting refuses and a LISTEN of another shape, which secrets set never
# writes, are refused with one line, and nothing runs.
deploy_compose() (
  set -f
  names=
  while [ $# -gt 0 ] && [ "$1" != -- ]; do names="$names $1" && shift; done
  [ $# -gt 0 ] || refuse 2 "deploy_compose takes -- before the compose arguments"
  shift && set -- --env-file "$SECRETS_FILE" "$@"
  listen=$(deploy_setting LISTEN) || exit 2
  if [ -z "$listen" ]; then
    HTTPS_PUBLISH=443 && set -- -f "$DEPLOY_DIR/compose.http.yaml" "$@"
  else
    loopback_listen "$listen" || refuse 2 "LISTEN is not 'loopback:<port>', single-quoted, with a port from 1024 to 65535"
    HTTPS_PUBLISH=127.0.0.1:${listen#loopback:}
  fi
  # NAME... are variable names, one word each: split unquoted, with globbing off.
  docker_cleared HTTPS_PUBLISH $names -- compose -f "$DEPLOY_DIR/compose.yaml" "$@"
)
