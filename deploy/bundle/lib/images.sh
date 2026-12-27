# deploy/bundle/lib/images.sh: one reader of the stack's image declarations for build, bundle and up.
# shellcheck shell=sh
# Only the simple block form checked against YAML in build.test.sh is supported.
# Read through EOF before emitting a reference. A second document can replace it.
compose_image() {
  LC_ALL=C awk -v s="  $1:" '
    /^[[:space:]]*(#|$)/ { next }
    /^(---|\.\.\.|include:)/ { bad=1 }
    /^[^[:space:]]/ { in_s = ($0 == "services:"); sections += in_s; svc=""; next }
    in_s && /^  [^[:space:]]/ { svc=$0; if (svc == s) blocks++ }
    in_s && svc == s && $1 == "image:" {
      if ($0 != "    image: " $2) bad=1
      ref=$2; images++
    }
    END { if (bad || sections != 1 || blocks != 1 || images != 1) exit 1; print ref }
  ' "${2:-deploy/compose.yaml}"
}

# pinned NAME SERVICE [FILE]: require the local tag of that service's digest.
pinned() (
  ref=$(compose_image "$2" "${3:-deploy/compose.yaml}") || ref='invalid db/proxy stack'
  digest=${ref#"$1:sha256-"} &&
    [ "$digest" != "$ref" ] && [ ${#digest} -eq 64 ] && case $digest in *[!0123456789abcdef]*) false ;; esac ||
    { printf '%s\n' "${CMD:-deploy}: the $2 image of deploy/compose.yaml is not $1:sha256-<digest>: ${ref:-none}" >&2; exit 1; }
  printf '%s\n' "$ref"
)
