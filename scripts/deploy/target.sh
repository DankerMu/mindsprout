# scripts/deploy/target.sh: the target of design D7, sourced by the commands that reach it.
# Share the bundle's writer with the development commands. Keep common.sh's
# settings inside the diagnostic so they cannot change the target or the caller.
dev_diagnostic() (
  local dir=${BASH_SOURCE[0]%/*}
  [ "$dir" != "${BASH_SOURCE[0]}" ] || dir=.
  . "$dir/../../deploy/bundle/lib/common.sh" && diagnostic "$1"
)

# read_target: sets DEPLOY_SSH, DEPLOY_DIR, DEPLOY_TRANSPORT and DEPLOY_TUNNEL_PORT from deploy/target.conf
# of the current directory, read line by line and never sourced, or prints one line naming the file or the
# key and returns 1. Blank lines and lines starting with # are skipped; an empty value counts as absent.
read_target() {
  local file=deploy/target.conf line n=0
  DEPLOY_SSH='' DEPLOY_DIR='' DEPLOY_TRANSPORT='' DEPLOY_TUNNEL_PORT=''
  [ -f "$file" ] || { dev_diagnostic "$file: missing; copy $file.example and edit it"; return 1; }
  while IFS= read -r line || [ -n "$line" ]; do
    n=$((n + 1))
    case $line in '' | '#'*) continue ;; esac
    [[ $line =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || { dev_diagnostic "$file: line $n is not KEY=value"; return 1; }
    case ${BASH_REMATCH[1]} in
      DEPLOY_SSH | DEPLOY_DIR | DEPLOY_TRANSPORT | DEPLOY_TUNNEL_PORT) printf -v "${BASH_REMATCH[1]}" %s "${BASH_REMATCH[2]}" ;;
      *) dev_diagnostic "$file: unknown key ${BASH_REMATCH[1]}"; return 1 ;;
    esac
  done <"$file"
  : "${DEPLOY_DIR:=/opt/mindsprout}" "${DEPLOY_TRANSPORT:=ssh}" "${DEPLOY_TUNNEL_PORT:=8443}"
  [[ $DEPLOY_DIR == /* ]] || { dev_diagnostic "$file: DEPLOY_DIR must be an absolute path"; return 1; }
  case $DEPLOY_TRANSPORT in
    ssh | local) ;;
    *) dev_diagnostic "$file: DEPLOY_TRANSPORT must be ssh or local"; return 1 ;;
  esac
  if ! [[ $DEPLOY_TUNNEL_PORT =~ ^[1-9][0-9]{3,4}$ ]] || ((DEPLOY_TUNNEL_PORT < 1024 || DEPLOY_TUNNEL_PORT > 65535)); then
    dev_diagnostic "$file: DEPLOY_TUNNEL_PORT must be an integer from 1024 to 65535"; return 1
  fi
  [ "$DEPLOY_TRANSPORT" = local ] || [ -n "$DEPLOY_SSH" ] ||
    { dev_diagnostic "$file: DEPLOY_SSH is required for the ssh transport"; return 1; }
}
