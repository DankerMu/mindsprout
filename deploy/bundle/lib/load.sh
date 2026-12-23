# deploy/bundle/lib/load.sh: the subcommand load of design D3 and D7.
# shellcheck shell=sh

# deploy_load: in this order, (1) the SHA-256 of the bundle's images.tar, as sha256sum prints it, is the
# IMAGES_SHA256 of MANIFEST, 64 lowercase hexadecimal characters, and APP_IMAGE, DB_IMAGE and PROXY_IMAGE
# of MANIFEST are one word each that does not start with -; (2) docker load reads images.tar; (3) the
# daemon lists the three references; (4) each of the three stack files of DEPLOY_DIR is absent or a
# regular file that is no symlink, and the bundle's are copied into a temporary directory there and
# renamed over them. Each docker call has the cleared environment, and none pulls or touches a
# container. Success prints nothing. A failed step prints one line that names it, with the tool's last
# line of output for a load, a copy or a rename, and exits 1; no temporary directory remains, and the
# stack files are those that were there, except when a rename fails after an earlier one: the files
# renamed before it are then the bundle's.
deploy_load() (
  sum=$(manifest IMAGES_SHA256) && case $sum in *[!0123456789abcdef]*) false ;; esac && [ ${#sum} -eq 64 ] ||
    { echo "deploy: images.tar is not loaded: MANIFEST holds no one IMAGES_SHA256 of 64 lowercase hexadecimal characters" >&2 && exit 1; }
  got=$({ sha256sum <"$BUNDLE_DIR/images.tar"; } 2>/dev/null) && [ "${got%% *}" = "$sum" ] ||
    { echo "deploy: images.tar is not loaded: its SHA-256 is not the IMAGES_SHA256 of MANIFEST" >&2 && exit 1; }
  set --
  for name in APP_IMAGE DB_IMAGE PROXY_IMAGE; do
    ref=$(manifest "$name") && case $ref in -* | *[[:space:]]*) false ;; esac ||
      { echo "deploy: images.tar is not loaded: MANIFEST holds no one $name that is one word not starting with -" >&2 && exit 1; }
    set -- "$@" "$ref"
  done
  out=$(docker_cleared -- load -i "$BUNDLE_DIR/images.tar" 2>&1) ||
    { echo "deploy: docker load of images.tar failed: $(printf '%s\n' "$out" | tail -n 1)" >&2 && exit 1; }
  for ref; do
    docker_cleared -- image inspect "$ref" >/dev/null 2>&1 ||
      { echo "deploy: the daemon does not list $ref after docker load" >&2 && exit 1; }
  done
  for f in compose.yaml compose.http.yaml Caddyfile; do
    [ ! -L "$DEPLOY_DIR/$f" ] && { [ ! -e "$DEPLOY_DIR/$f" ] || [ -f "$DEPLOY_DIR/$f" ]; } ||
      { echo "deploy: $f in the deployment directory is not a regular file; nothing is copied" >&2 && exit 1; }
  done
  tmp=$(mktemp -d "$DEPLOY_DIR/.load.XXXXXX" 2>/dev/null) ||
    { echo "deploy: cannot make a temporary directory in the deployment directory $DEPLOY_DIR" >&2 && exit 1; }
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  for f in compose.yaml compose.http.yaml Caddyfile; do
    out=$(cp "$BUNDLE_DIR/$f" "$tmp/$f" 2>&1) ||
      { echo "deploy: copying $f into the deployment directory failed: $(printf '%s\n' "$out" | tail -n 1)" >&2 && exit 1; }
  done
  for f in compose.yaml compose.http.yaml Caddyfile; do
    out=$(mv -f "$tmp/$f" "$DEPLOY_DIR/$f" 2>&1) ||
      { echo "deploy: renaming $f into place failed: $(printf '%s\n' "$out" | tail -n 1)" >&2 && exit 1; }
  done
)
