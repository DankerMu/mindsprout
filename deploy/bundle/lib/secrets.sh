# deploy/bundle/lib/secrets.sh: the subcommands secrets init, set and list of design D6 and D7.
# shellcheck shell=sh
B64=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/

# random_value hex|base64: 32 bytes of /dev/urandom as 64 lowercase hexadecimal characters, or as 44 characters of
# padded standard base64. The bytes pass through pipes only. A value of another shape, from a failed or missing od
# or awk or a short read, is not printed, and the status is non-zero.
random_value() (
  unset hex b64 # an exported name keeps its export when assigned: tr and awk would get the value
  hex=$(LC_ALL=C od -A n -N 32 -t x1 -v /dev/urandom 2>/dev/null) && hex=$(printf '%s' "$hex" | LC_ALL=C tr -d ' \n') &&
    case $hex in *[!0123456789abcdef]*) false ;; esac && [ ${#hex} -eq 64 ] || exit 1
  [ "$1" = base64 ] || { printf '%s' "$hex" && exit 0; }
  # Three bytes make four characters; the last two bytes make three and one =.
  b64=$(printf '%s\n' "$hex" | LC_ALL=C awk -v a="$B64" '{ h = "0123456789abcdef"
    for (i = 1; i < length($0); i += 2) b[n++] = index(h, substr($0, i, 1)) * 16 + index(h, substr($0, i + 1, 1)) - 17
    for (i = 0; i < n; i += 3) { v = b[i] * 65536 + b[i + 1] * 256 + b[i + 2]
      s = s substr(a, int(v / 262144) + 1, 1) substr(a, int(v / 4096) % 64 + 1, 1)
      s = s (i + 1 < n ? substr(a, int(v / 64) % 64 + 1, 1) : "=") (i + 2 < n ? substr(a, v % 64 + 1, 1) : "=") }
    print s }' 2>/dev/null) && [ ${#b64} -eq 44 ] && [ "${b64%=}=" = "$b64" ] && case ${b64%=} in *[!$B64]*) false ;; esac &&
    printf '%s' "$b64"
)

# init and up share these D6 identities. Both callers keep pg, ap and value unexported.
database_url() {
  case $1 in
    DATABASE_URL) value=postgres://mindsprout_app:$ap@db:5432/mindsprout ;;
    MIGRATION_DATABASE_URL) value=postgres://mindsprout:$pg@db:5432/mindsprout ;;
  esac
}

# deploy_secrets_init: adds to the secrets file each of the seven keys of design D6 it lacks, in that order, as a line
# KEY='value' after the lines that are there, which stay byte for byte, each ended by a newline. The two passwords
# and the encryption secret come from random_value; each URL is built from the password of the file, there or just
# added. No value is replaced, and a file of the seven is not rewritten: it only gets mode 600. Otherwise the whole
# file is written to a temporary file, mode 600 from its creation, in the deployment directory, created with mode
# 700 when absent (its parent is not), and renamed into place. A value is no argument and no exported variable of any
# process: every name assigned here is unset first. Success prints nothing. A refusal is one line (refuse), and leaves
# the file as it was and no temporary file: status 2 for a symlink or a file secrets_checked refuses; 1 for a URL
# without its password key, which a new password would not match, a value random_value gives none of, and a failed
# mkdir (a missing parent among the causes), mktemp, write, rename or chmod, named with the tool's last line.
# No flush precedes the rename. A power loss just after init may require the operator's protected copy.
deploy_secrets_init() (
  umask 077
  unset have old new pg ap nl line key value url out
  secrets_path
  have=' ' old='' new='' pg='' ap='' nl='
'
  if [ -e "$SECRETS_FILE" ]; then
    secrets_checked || exit 2
    # A checked line is KEY='value'; the last one may lack its newline, which the rewrite adds.
    while IFS= read -r line || [ -n "$line" ]; do
      key=${line%%=*} value=${line#*=\'} && have="$have$key " old="$old$line$nl"
      case $key in POSTGRES_PASSWORD) pg=${value%\'} ;; APP_DB_PASSWORD) ap=${value%\'} ;; esac
    done <"$SECRETS_FILE"
  fi
  for url in DATABASE_URL:APP_DB_PASSWORD MIGRATION_DATABASE_URL:POSTGRES_PASSWORD; do
    ! listed "${url%:*}" "$have" || listed "${url#*:}" "$have" ||
      refuse 1 "the secrets file holds ${url%:*} and not ${url#*:}, which a new password would not match; nothing is written"
  done
  for key in $INIT_KEYS; do
    ! listed "$key" "$have" || continue
    case $key in
      POSTGRES_PASSWORD) pg=$(random_value hex) && value=$pg ;;
      APP_DB_PASSWORD) ap=$(random_value hex) && value=$ap ;;
      DATABASE_URL | MIGRATION_DATABASE_URL) database_url "$key" ;;
      PROVIDER_KEY_ENCRYPTION_SECRET) value=$(random_value base64) ;;
      NODE_ENV) value=production ;;
      LOG_LEVEL) value=info ;;
    esac || refuse 1 "cannot generate $key from the system's random source; nothing is written"
    new="$new$key='$value'$nl"
  done
  if [ -z "$new" ]; then
    out=$(chmod 600 "$SECRETS_FILE" 2>&1) || refuse 1 "giving the secrets file mode 600 failed: $(printf '%s\n' "$out" | tail -n 1)"
    exit 0
  fi
  # A parent default ACL can override the umask, so request a private directory at creation.
  [ -d "$DEPLOY_DIR" ] || out=$(mkdir -m 700 "$DEPLOY_DIR" 2>&1) ||
    refuse 1 "cannot create the deployment directory $DEPLOY_DIR: $(printf '%s\n' "$out" | tail -n 1)"
  secrets_replaced "$old$new"
)

# Check the path on both write and cleanup, including a failed mktemp that printed
# a path. A refusal can run the EXIT trap with its own arguments, so keep the
# names that already matched the template in a variable local to the writer.
secrets_temporary_file() {
  [ "${tmp%/*}" = "$DEPLOY_DIR" ] && [ -f "$tmp" ] && [ ! -L "$tmp" ] || return 1
  case ${tmp##*/} in .secrets.??????) ;; *) return 1 ;; esac
  ! listed "${tmp##*/}" "$existing"
}

# secrets_replaced TEXT: write a private file and rename it over the secrets file.
# An interruption before the rename leaves the old file. After it, the new file is in place.
secrets_replaced() (
  unset tmp out prior existing GLOBIGNORE # exported names keep their export when assigned
  set +f
  [ -z "${BASH_VERSION:-}" ] || shopt -u failglob # A first write has no matching file.
  tmp='' existing=''
  for prior in "$DEPLOY_DIR"/.secrets.??????; do existing="$existing ${prior##*/}"; done
  trap 'secrets_temporary_file && rm -f "$tmp" || :' EXIT
  trap 'exit 1' HUP INT TERM
  # Only the path travels on fd 3. Keep stderr for a refusal, even if mktemp
  # also wrote a path. exec makes each tool's parent unambiguous under sh.
  tmp=$({
    out=$(exec mktemp "$DEPLOY_DIR/.secrets.XXXXXX" 2>&1 >&3) ||
      refuse 1 "cannot make a temporary file in the deployment directory $DEPLOY_DIR: $(printf '%s\n' "$out" | tail -n 1)"
  } 3>&1) || exit 1
  secrets_temporary_file || refuse 1 "mktemp did not return a new file in the deployment directory"
  out=$({ printf '%s' "$1" >"$tmp"; } 2>&1) ||
    refuse 1 "writing the secrets file failed: $(printf '%s\n' "$out" | tail -n 1)"
  out=$(exec mv -f "$tmp" "$SECRETS_FILE" 2>&1) || refuse 1 "renaming the secrets file into place failed: $(printf '%s\n' "$out" | tail -n 1)"
  trap - EXIT
)

# secrets_path [list|set [KEY]]: check before touching any value or starting a tool.
secrets_path() {
  [ ! -L "$SECRETS_FILE" ] || refuse 2 "the secrets file is a symlink; nothing is written"
  [ $# -eq 0 ] || [ -e "$SECRETS_FILE" ] || refuse 1 "${2:+$2: }there is no secrets file in the deployment directory: run secrets init first"
}

# D6: write one key from a plain argument, its prefixed variable or the first line of standard input.
deploy_secrets_set() (
  umask 077
  LC_ALL=C
  unset key secret value saved line new found out nl cr
  case ${1:-} in [ABCDEFGHIJKLMNOPQRSTUVWXYZ_]*) ;; *) false ;; esac && [ $# -le 2 ] &&
    case $1 in *[!ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_]*) false ;; esac ||
    refuse 2 "secrets set takes a key of capital letters, digits and underscores and, for a plain setting, a value"
  key=$1
  listed "$key" "$PLAIN_KEYS $API_KEYS" || refuse 2 "$key is not a key secrets set writes"
  [ $# -eq 1 ] || ! listed "$key" "$API_KEYS" || refuse 2 "$key is a secret key, whose value is never an argument; nothing is read"
  secrets_path set "$key"
  [ $# -eq 2 ] || eval "secret=\${DEPLOY_SECRET_$key-}" # KEY is one of the twelve
  # Every DEPLOY_SECRET_ name of the builtin export -p, up to a character that ends a name, is unset before a process starts.
  out=$(export -p)
  while :; do
    case $out in *DEPLOY_SECRET_*) out=${out#*DEPLOY_SECRET_} ;; *) break ;; esac
    unset "DEPLOY_SECRET_${out%%[!ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_]*}"
  done
  secrets_checked || exit 2
  nl='
' cr=$(printf '\r') saved='' value=''
  if [ $# -eq 2 ]; then value=$2
  elif [ -n "$secret" ]; then value=$secret
  else
    if [ -t 0 ]; then
      trap '[ -z "$saved" ] || stty "$saved"' EXIT && trap 'exit 1' HUP INT PIPE TERM
      saved=$(stty -g) && stty -echo || refuse 2 "cannot turn the echo of the terminal off: $key is not read"
      printf 'value of %s: ' "$key" >&2 || :
    fi
    # read loses NUL. Read exactly one byte at a time to leave the next line in the pipe.
    # Map NUL to forbidden CR and append a dot so command substitution preserves LF.
    while :; do
      line=$({ dd bs=1 count=1 2>/dev/null || printf '!!'; } | LC_ALL=C tr '\000' '\r' 2>/dev/null && printf .) || refuse 2 "cannot read $key"
      case $line in . | "$nl".) break ;; ?.) value=$value${line%.} ;; *) refuse 2 "cannot read $key" ;; esac
    done
    [ -z "$saved" ] || printf '\n' >&2 || :
  fi
  [ -n "$value" ] || [ $# -eq 2 ] || refuse 2 "no value for $key: no value argument, no DEPLOY_SECRET_$key and no line on standard input"
  case $value in '' | *"'"* | *\\* | *"$cr"* | *"$nl"*)
    refuse 2 "the value of $key is empty or holds a single quote, a backslash, a NUL, a carriage return or a line break" ;;
  esac
  case $key in
    SITE_ADDRESS) site_address "$value" || refuse 2 "SITE_ADDRESS is not a host name or a dotted IPv4 address" ;;
    LISTEN) loopback_listen "$value" || refuse 2 "LISTEN is not 'loopback:<port>' with a port from 1024 to 65535" ;;
  esac
  new='' found=''
  while IFS= read -r line || [ -n "$line" ]; do
    case $line in "$key="*) line="$key='$value'" found=1 ;; esac
    new="$new$line$nl"
  done <"$SECRETS_FILE"
  [ -n "$found" ] || new="$new$key='$value'$nl"
  secrets_replaced "$new"
)

# deploy_secrets_list: print the names in file order, only after validating the entire file.
deploy_secrets_list() (
  unset line
  secrets_path list
  secrets_checked || exit 2
  while IFS= read -r line || [ -n "$line" ]; do printf '%s\n' "${line%%=*}"; done <"$SECRETS_FILE"
)
