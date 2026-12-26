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
diagnostic() { (trap '' PIPE; printf '%s\n' "$1") >&2 || :; }
refuse() {
  diagnostic "deploy: $2"
  exit "$1"
}

# listed WORD LIST: WORD is one of the words of LIST, which are separated by blanks.
listed() { case " $2 " in *" $1 "*) ;; *) return 1 ;; esac; }

# manifest NAME: prints the value of the one line NAME=<value> of the bundle's MANIFEST. With no MANIFEST,
# no such line, two of them, an empty value, CR or NUL, it fails silently so the caller can name its step.
# Without NAME, check for CR and NUL anywhere, including fields load does not use.
manifest() (
  unset lines # An inherited export must not put the manifest in a child process's environment.
  # Some awks stop at NUL. Check tr's status before parsing the five-line manifest.
  lines=$(env LC_ALL=C tr '\000' '\r' <"$BUNDLE_DIR/MANIFEST") || return 1
  if [ "$#" -eq 0 ]; then
    case $lines in *"$(printf '\r')"*) return 1 ;; *) return 0 ;; esac
  fi
  printf '%s\n' "$lines" | env LC_ALL=C awk -v k="$1=" 'index($0, k) == 1 { n++; v = substr($0, length(k) + 1) }
    END { if (n != 1 || v == "" || index(v, "\r")) exit 1; print v }'
) 2>/dev/null

# secrets_checked: each KEY='value' uses a listed key once and a nonempty literal value
# without single quotes, backslashes, CR or NUL (D6). Refuse with status 2 and one line:
# cannot read the file, cannot run the check, or the first invalid line number
# (and the original line number for a duplicate). Never include the input.
secrets_checked() (
  [ -f "$SECRETS_FILE" ] && [ -r "$SECRETS_FILE" ] || refuse 2 "cannot read the secrets file"
  # Some awks stop at NUL, so map it to forbidden CR. POSIX pipelines report only
  # awk's status. A successful tr writes a prefix outside the data stream on fd 3
  # before awk sees EOF, even when the last line has no newline.
  why=$({
    { env LC_ALL=C tr '\000' '\r' <"$SECRETS_FILE" && printf 'read ' >&3; } |
      env LC_ALL=C awk -v q="'" -v keys=" $INIT_KEYS $PLAIN_KEYS $API_KEYS " '
        BEGIN { re = "^[A-Z_][A-Z0-9_]*=" q "[^" q "\\\\]+" q "$" }
        error { next }
        {
          k = substr($0, 1, index($0, "=") - 1)
          line = "line " NR " of the secrets file "
          if (index($0, "\r") || $0 !~ re) error = line "is not KEY=" q "value" q
          else if (!index(keys, " " k " ")) error = line "has an unknown key"
          else if (k in seen) error = line "repeats the key of line " seen[k]
          else seen[k] = NR
        }
        END { print error ? error : "valid" }'
  } 3>&1 2>/dev/null) || refuse 2 "cannot check the secrets file"
  case $why in
    'read valid') ;;
    'read line '*) refuse 2 "${why#read }" ;;
    *) refuse 2 "cannot check the secrets file" ;;
  esac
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

# docker_cleared [NAME...|--migration-url|--until EPOCH] -- ARG...: runs Docker with the cleared environment of D6:
# PATH, HOME, the DOCKER_* variables and the variables NAME... the step set. Every other variable is
# removed by name, so no value, a key read from the secrets file included, is ever an argument.
docker_cleared() (
  set -f
  keep=" PATH HOME " until_epoch=''
  if [ "${1:-}" = --until ]; then until_epoch=$2; shift 2; fi
  if [ "${1:-}" = --migration-url ] && [ "${2:-}" = -- ]; then
    # Read only after env removed the caller's variables. Docker takes the name alone.
    shift 2
    set -- sh -c 'IFS= read -r MIGRATION_DATABASE_URL && export MIGRATION_DATABASE_URL && exec docker "$@"' sh "$@"
  else
    while [ $# -gt 0 ] && [ "$1" != -- ]; do export "${1?}" && keep="$keep$1 " && shift; done
    [ $# -gt 0 ] || refuse 2 "docker_cleared takes -- before the docker arguments"
    shift && set -- docker "$@"
  fi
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
  [ -n "$until_epoch" ] || exec env "$@"
  # POSIX sh has no timed wait. Supervise env directly: it execs Docker in the
  # same PID, so a stalled client cannot outlive the health probe's deadline.
  now=$(date +%s) || exit 1
  remaining=$((until_epoch - now))
  [ "$remaining" -gt 0 ] || exit 1
  env "$@" &
  reader=$!
  (
    trap 'if [ -n "${!:-}" ]; then kill -KILL "$!" || :; wait "$!" || :; fi; exit' TERM
    sleep "$remaining" &
    wait "$!" || :
    kill -KILL "$reader"
  ) </dev/null >/dev/null 2>&1 &
  timer=$!
  trap 'kill -TERM "$timer" 2>/dev/null || :; wait "$timer" 2>/dev/null || :' EXIT
  trap 'kill -KILL "$reader" || :; wait "$reader" || :; exit 1' HUP INT TERM
  result=0
  wait "$reader" || result=$?
  trap - HUP INT TERM
  exit "$result"
)

# The same loopback-only address for set and Compose (D1, D6).
loopback_listen() (
  port=${1#loopback:}
  case $port in '' | *[!0-9]* | 0* | ??????*) exit 1 ;; esac
  [ "$1" = "loopback:$port" ] && [ "$port" -ge 1024 ] && [ "$port" -le 65535 ]
)

# Caddy substitutes raw text. Accept ASCII host labels or four decimal octets, never a scheme or port.
site_address() (
  LC_ALL=C v=$1
  case $v in '' | *[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-]* | [.-]* | *[.-] | *..* | *.-* | *-.*) exit 1 ;; esac
  [ ${#v} -le 253 ] || exit 1
  case $v in *[!0123456789.]*) octets='' ;; *) octets=4 ;; esac
  while [ -n "$v" ]; do
    l=${v%%.*} && v=${v#"$l"} && v=${v#.} && [ ${#l} -le 63 ] || exit 1
    [ -n "$octets" ] || continue
    case $l in [0-9] | [1-9][0-9] | 1[0-9][0-9] | 2[0-4][0-9] | 25[0-5]) octets=$((octets-1)) ;; *) exit 1 ;; esac
  done
  [ "${octets:-0}" -eq 0 ]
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
  listen=$(deploy_setting LISTEN) || exit 2
  compose_for "$listen" "$@"
)

# The parser check uses the same publication mode with its own isolated files.
compose_for() (
  set -f
  listen=$1 && shift
  names=
  while [ $# -gt 0 ] && [ "$1" != -- ]; do names="$names $1" && shift; done
  [ $# -gt 0 ] || refuse 2 "deploy_compose takes -- before the compose arguments"
  shift && set -- --env-file "$SECRETS_FILE" "$@"
  if [ -z "$listen" ]; then
    HTTPS_PUBLISH=443 && set -- -f "$DEPLOY_DIR/compose.http.yaml" "$@"
  else
    loopback_listen "$listen" || refuse 2 "LISTEN is not 'loopback:<port>', single-quoted, with a port from 1024 to 65535"
    HTTPS_PUBLISH=127.0.0.1:${listen#loopback:}
  fi
  # NAME... are variable names, one word each: split unquoted, with globbing off.
  docker_cleared HTTPS_PUBLISH $names -- compose -f "$DEPLOY_DIR/compose.yaml" "$@"
)
