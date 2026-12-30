#!/bin/sh
# Stops changes to the wrong folder.
# Usage: check-ownership.sh BRANCH < list-of-changed-files
branch="$1"
bad=""

while IFS= read -r file; do
  [ -z "$file" ] && continue
  case "$branch" in
    adish|adish-*) case "$file" in drone/*) ;; *) bad="$bad
  $file" ;; esac ;;
    sara|sara-*) case "$file" in agent/*) ;; *) bad="$bad
  $file" ;; esac ;;
    shared/*) case "$file" in drone/*|agent/*) bad="$bad
  $file" ;; esac ;;
    *) bad="$bad
  $file" ;;
  esac
done

[ -z "$bad" ] && exit 0

echo "STOP: branch '$branch' can't change these files:$bad"
echo ""
echo "  adish  -> drone/ only"
echo "  sara   -> agent/ only"
echo "  shared/anything -> every other file"
echo ""
echo "See docs/GIT_WORKFLOW.md"
exit 1
