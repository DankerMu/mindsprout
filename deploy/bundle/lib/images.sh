# deploy/bundle/lib/images.sh: one reader of the stack's image declarations for build, bundle and up.
# shellcheck shell=sh
compose_image() {
  LC_ALL=C awk -v s="  $1:" '/^[^[:space:]#]/ { in_s = /^services:/ } in_s && /^  [^[:space:]#]/ { svc = $0 }
    in_s && svc == s && /^    image:/ { print $2 }' "${2:-deploy/compose.yaml}"
}

# pinned NAME SERVICE [FILE]: require the local tag of that service's digest.
pinned() (
  ref=$(compose_image "$2" "${3:-deploy/compose.yaml}") && digest=${ref#"$1:sha256-"} &&
    [ "$digest" != "$ref" ] && [ ${#digest} -eq 64 ] && case $digest in *[!0123456789abcdef]*) false ;; esac ||
    { printf '%s\n' "${CMD:-deploy}: the $2 image of deploy/compose.yaml is not $1:sha256-<digest>: ${ref:-none}" >&2; exit 1; }
  printf '%s\n' "$ref"
)
