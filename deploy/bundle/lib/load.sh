# deploy/bundle/lib/load.sh: the subcommand load of design D3 and D7.
# shellcheck shell=sh

# Only a direct child matching the mktemp template is safe to use or remove, even on a failed mktemp.
load_staging_path() {
  [ "${1%/*}" = "$DEPLOY_DIR" ] && case ${1##*/} in .load.??????) ;; *) return 1 ;; esac
}

# deploy_load: in this order, (1) the SHA-256 of the bundle's images.tar, as sha256sum prints it, is the
# IMAGES_SHA256 of MANIFEST, 64 lowercase hexadecimal characters, and APP_IMAGE, DB_IMAGE and PROXY_IMAGE
# of MANIFEST contain only ASCII image reference characters and do not start with -; (2) docker load
# reads images.tar; (3) the daemon lists the three references; (4) each stack file of DEPLOY_DIR is absent or a
# regular file that is no symlink, and the bundle's are copied into a temporary directory there and
# renamed over them. Each docker call has the cleared environment, and none pulls or touches a
# container. Only rm can print a cleanup warning on success. A failed step prints one line (refuse), with the
# tool's last line of output for a load, a copy or a rename, and exits 1 there, whether stderr is open,
# closed, full or a pipe whose reader is gone. Cleanup is best effort. The stack files are
# those that were there, except when a rename fails after an earlier one: the files renamed before it are
# then the bundle's.
deploy_load() (
  LC_ALL=C # Match image reference ranges as ASCII bytes in the shell.
  sum=$(manifest IMAGES_SHA256) && case $sum in *[!0123456789abcdef]*) false ;; esac && [ ${#sum} -eq 64 ] ||
    refuse 1 "images.tar is not loaded: MANIFEST holds no one IMAGES_SHA256 of 64 lowercase hexadecimal characters"
  got=$({ sha256sum <"$BUNDLE_DIR/images.tar"; } 2>/dev/null) && [ "${got%% *}" = "$sum" ] ||
    refuse 1 "images.tar is not loaded: its SHA-256 is not the IMAGES_SHA256 of MANIFEST"
  set --
  for name in APP_IMAGE DB_IMAGE PROXY_IMAGE; do
    ref=$(manifest "$name") && case $ref in -* | *[!A-Za-z0-9._/:@-]*) false ;; esac ||
      refuse 1 "images.tar is not loaded: MANIFEST holds no one $name that is one word not starting with -"
    set -- "$@" "$ref"
  done
  # Keep field-specific errors above, then check the remaining bytes before starting Docker.
  manifest || refuse 1 "images.tar is not loaded: MANIFEST cannot be read or contains a NUL or carriage return"
  out=$(docker_cleared -- load -i "$BUNDLE_DIR/images.tar" 2>&1) ||
    refuse 1 "docker load of images.tar failed: $(printf '%s\n' "$out" | tail -n 1)"
  for ref; do
    docker_cleared -- image inspect "$ref" >/dev/null 2>&1 ||
      refuse 1 "the daemon does not list $ref after docker load"
  done
  for f in compose.yaml compose.http.yaml Caddyfile; do
    [ ! -L "$DEPLOY_DIR/$f" ] && { [ ! -e "$DEPLOY_DIR/$f" ] || [ -f "$DEPLOY_DIR/$f" ]; } ||
      refuse 1 "$f in the deployment directory is not a regular file; nothing is copied"
  done
  tmp=''
  # Preserve the step's status even if rm reports a cleanup failure.
  trap 'load_staging_path "$tmp" && rm -rf "$tmp" || :' EXIT
  trap 'exit 1' HUP INT TERM
  # exec keeps the shell that owns the traps the direct parent of each tool.
  tmp=$(exec mktemp -d "$DEPLOY_DIR/.load.XXXXXX" 2>/dev/null) && load_staging_path "$tmp" ||
    refuse 1 "cannot make a temporary directory in the deployment directory $DEPLOY_DIR"
  for f in compose.yaml compose.http.yaml Caddyfile; do
    out=$(exec cp "$BUNDLE_DIR/$f" "$tmp/$f" 2>&1) ||
      refuse 1 "copying $f into the deployment directory failed: $(printf '%s\n' "$out" | tail -n 1)"
  done
  for f in compose.yaml compose.http.yaml Caddyfile; do
    out=$(exec mv -f "$tmp/$f" "$DEPLOY_DIR/$f" 2>&1) ||
      refuse 1 "renaming $f into place failed: $(printf '%s\n' "$out" | tail -n 1)"
  done
)
