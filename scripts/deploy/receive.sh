#!/bin/sh
# Receiver of ship.sh for both transports: DIR TAG SHA256 SIZE. No installed bundle is needed.
set +ax -u
unset CDPATH TAR_OPTIONS
export LC_ALL=C
umask 077
# An inherited default ACL can override the umask. Request private modes explicitly.
[ -d "$1" ] || mkdir -m 700 "$1" || exit 10
cd -P "$1" || exit 10
[ "$PWD" != / ] || exit 10
# Exclusive staging in the same directory keeps the final moves on one filesystem.
mkdir -m 700 .ship || exit 11
cleanup() {
  status=$?
  trap - 0
  trap '' HUP INT TERM
  # If interrupted between renames, restore the only copy instead of cleaning it up.
  if [ -d .ship/previous ] && [ ! -e bundle ]; then
    mv .ship/previous bundle || exit 15
  fi
  # Keep the original step code when cleanup also fails (decoded by ship.sh).
  rm -rf .ship || exit $((20 + status))
  exit "$status"
}
trap cleanup 0
trap 'exit 11' HUP INT TERM

cat >.ship/copy && [ "$(wc -c <.ship/copy)" -eq "$4" ] || exit 11
if command -v sha256sum >/dev/null; then
  digest=$(sha256sum <.ship/copy) || exit 12
else
  digest=$(shasum -a 256 <.ship/copy) || exit 12
fi
[ "${digest%% *}" = "$3" ] || exit 12

# Only the simple names and regular files of bundle.sh, and its one directory.
tar -tf .ship/copy >.ship/list && awk '
  seen[$0]++ { exit 1 }
  /^lib\/[a-z0-9-]+[.]sh$/ { libs++; next }
  /^(deploy|lib\/|images[.]tar|compose([.]http)?[.]yaml|Caddyfile|MANIFEST|DEPLOY[.]md)$/ { entries++; next }
  { exit 1 }
  END { if (entries != 8 || !libs) exit 1 }
' .ship/list || exit 13
tar -tvf .ship/copy >.ship/types && awk '!/^[-d]/ { exit 1 } END { if (!NR) exit 1 }' .ship/types || exit 13
mkdir -m 700 .ship/new && tar -xf .ship/copy -C .ship/new || exit 13
(
  cd .ship/new && [ -d lib ] && [ -x deploy ] || exit 1
  for file in deploy lib/*.sh images.tar compose.yaml compose.http.yaml Caddyfile MANIFEST DEPLOY.md; do
    [ -f "$file" ] || exit 1
  done
  awk -v tag="TAG=$2" '/^TAG=/{ n++; if ($0 == tag) ok=1 } END { exit (n != 1 || !ok) }' MANIFEST
) || exit 13

[ ! -L bundle ] || exit 14
if [ -e bundle ]; then
  [ -d bundle ] && mv bundle .ship/previous || exit 14
fi
mv .ship/new bundle || exit 14
