#!/usr/bin/env bash
# pnpm deploy:ship (D3, D7) ships the existing bundle of HEAD, even on a later run.
# Send the receiver as a POSIX shell command. Standard input holds only the tar bytes.
set +ax -u
shopt -u nocasematch
here=$(dirname "${BASH_SOURCE[0]}")
. "$here/commit.sh" && . "$here/target.sh" && . "$here/transport.sh" || exit 1
clear_transport_environment
export LC_ALL=C

ship_fail() { printf 'deploy:ship: %s\n' "$1" >&2; exit 1; }
[ "$#" -eq 0 ] || ship_fail 'takes no argument'
tag=$(commit_tag 2>/dev/null) && [[ $tag =~ ^[0-9a-f]{12}$ ]] || ship_fail 'cannot read the commit'
file=mindsprout-$tag.tar
out=deploy/out/$file
[ -f "$out" ] && [ ! -L "$out" ] || ship_fail 'no bundle for this commit; run pnpm deploy:bundle'
# Check the complete sidecar, including the filename, final newline and absence of trailing bytes.
sidecar=$out.sha256
[ -f "$sidecar" ] && [ ! -L "$sidecar" ] && IFS= read -r line 2>/dev/null <"$sidecar" &&
  sum=${line:0:64} && [[ $sum =~ ^[0-9a-f]{64}$ && $line == "$sum  $file" ]] &&
  [ "$(wc -c 2>/dev/null <"$sidecar")" -eq $((${#line} + 1)) ] 2>/dev/null ||
  ship_fail 'checksum file missing or invalid'
bytes=$(wc -c 2>/dev/null <"$out") || ship_fail 'copy: cannot measure bundle'
read_target || exit 1
receiver=$(<"$here/receive.sh") 2>/dev/null && [ -n "$receiver" ] || ship_fail 'copy: receiver missing'

deliver() {
  if [ "$DEPLOY_TRANSPORT" = local ]; then
    sh -c "$receiver" sh "$@"
  else
    local command arg
    command="sh -c $(quote "$receiver") sh"
    for arg in "$@"; do command+=" $(quote "$arg")"; done
    ssh -- "$DEPLOY_SSH" "$command"
  fi
}
# Do not repeat diagnostics from ssh, tar or a login shell. Only the receiver's exit
# codes identify a target-side failure; a transport error is a failed copy.
deliver "$DEPLOY_DIR" "$tag" "$sum" "$bytes" >/dev/null 2>&1 <"$out" && exit 0
case $? in
  10) ship_fail 'directory: cannot create or enter the deployment directory' ;;
  12) ship_fail 'checksum: cannot verify the copied bundle' ;;
  13) ship_fail 'unpack: cannot unpack the expected bundle' ;;
  14) ship_fail 'replace: cannot replace the previous bundle' ;;
  15) ship_fail 'replace: previous bundle retained in .ship/previous; check before retrying' ;;
  20) ship_fail 'cleanup failed after the new bundle was installed' ;;
  31) ship_fail 'copy failed and staging cleanup failed' ;;
  32) ship_fail 'checksum failed and staging cleanup failed' ;;
  33) ship_fail 'unpack failed and staging cleanup failed' ;;
  34) ship_fail 'replace failed and staging cleanup failed' ;;
  *) ship_fail 'copy: cannot deliver the bundle' ;;
esac
