# deploy/bundle/lib/images.sh: one reader of the stack's image declarations for build, bundle and up.
# shellcheck shell=sh
# Only the simple block form checked against YAML in build.test.sh is supported.
# Read through EOF before emitting a reference. A second document can replace it.
compose_image() {
  LC_ALL=C awk -v s="  $1:" '
    /^[[:space:]]*(#|$)/ { next }
    /^---([[:space:]]|$)/ { if (seen || marked) multiple=1; marked=1; next }
    { seen=1 }
    /^(\.\.\.|include:)/ { marked=1 }
    /^[^[:space:]]/ { in_s = ($0 == "services:"); sections += in_s; svc=""; next }
    in_s && /^  [^[:space:]]/ { svc=$0; if (svc == s) blocks++ }
    in_s && svc == s && $1 == "image:" {
      if ($0 != "    image: " $2) bad=1
      ref=$2; images++
    }
    END {
      if (multiple) exit 3
      if (marked || sections != 1) exit 4
      if (bad || blocks != 1 || images != 1) exit 1
      print ref
    }
  ' "${2:-deploy/compose.yaml}"
}

# Stack-wide failures take precedence over whichever service was read first.
compose_image_error() {
  case $1 in
    3) printf '%s\n' 'deploy/compose.yaml contains multiple documents' ;;
    4) printf '%s\n' 'deploy/compose.yaml must have one services block without includes or document markers' ;;
    *) printf 'expected one plain %s image in deploy/compose.yaml\n' "$2" ;;
  esac
}

# pinned NAME SERVICE [FILE]: require the local tag of that service's digest.
pinned() (
  if ref=$(compose_image "$2" "${3:-deploy/compose.yaml}"); then
    digest=${ref#"$1:sha256-"}
    if [ "$digest" != "$ref" ] && [ ${#digest} -eq 64 ] && case $digest in *[!0123456789abcdef]*) false ;; esac; then
      printf '%s\n' "$ref"
      exit $?
    fi
    reason="the $2 image of deploy/compose.yaml is not $1:sha256-<digest>: ${ref:-none}"
  else
    reason=$(compose_image_error "$?" "$2")
  fi
  (trap '' PIPE; printf '%s\n' "${CMD:-deploy}: $reason") >&2 || :
  exit 1
)
