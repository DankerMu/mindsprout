# deploy/bundle/lib/secrets.sh: the subcommand secrets init of design D6 and D7.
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
deploy_secrets_init() (
  umask 077
  unset have old new pg ap nl line key value url out tmp
  [ ! -L "$SECRETS_FILE" ] || refuse 2 "the secrets file is a symlink; nothing is written"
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
  holds() { case $have in *" $1 "*) ;; *) return 1 ;; esac; }
  for url in DATABASE_URL:APP_DB_PASSWORD MIGRATION_DATABASE_URL:POSTGRES_PASSWORD; do
    ! holds "${url%:*}" || holds "${url#*:}" ||
      refuse 1 "the secrets file holds ${url%:*} and not ${url#*:}, which a new password would not match; nothing is written"
  done
  for key in POSTGRES_PASSWORD APP_DB_PASSWORD DATABASE_URL MIGRATION_DATABASE_URL PROVIDER_KEY_ENCRYPTION_SECRET NODE_ENV LOG_LEVEL; do
    ! holds "$key" || continue
    case $key in
      POSTGRES_PASSWORD) pg=$(random_value hex) && value=$pg ;;
      APP_DB_PASSWORD) ap=$(random_value hex) && value=$ap ;;
      DATABASE_URL) value=postgres://mindsprout_app:$ap@db:5432/mindsprout ;;
      MIGRATION_DATABASE_URL) value=postgres://mindsprout:$pg@db:5432/mindsprout ;;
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
  [ -d "$DEPLOY_DIR" ] || out=$(mkdir "$DEPLOY_DIR" 2>&1) ||
    refuse 1 "cannot create the deployment directory $DEPLOY_DIR: $(printf '%s\n' "$out" | tail -n 1)"
  # Set before mktemp; tmp names a file to remove only once it holds a path of the template, not mktemp's message.
  tmp='' && trap 'case $tmp in "$DEPLOY_DIR"/.secrets.?*) rm -f "$tmp" ;; esac' EXIT && trap 'exit 1' HUP INT TERM
  tmp=$(mktemp "$DEPLOY_DIR/.secrets.XXXXXX" 2>&1) ||
    refuse 1 "cannot make a temporary file in the deployment directory $DEPLOY_DIR: $(printf '%s\n' "$tmp" | tail -n 1)"
  out=$({ printf '%s%s' "$old" "$new" >"$tmp"; } 2>&1) ||
    refuse 1 "writing the secrets file failed: $(printf '%s\n' "$out" | tail -n 1)"
  out=$(mv -f "$tmp" "$SECRETS_FILE" 2>&1) || refuse 1 "renaming the secrets file into place failed: $(printf '%s\n' "$out" | tail -n 1)"
)
