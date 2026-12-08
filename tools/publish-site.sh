#!/usr/bin/env bash
# Publishes a built site to a deploy branch that Render serves as-is.
#   tools/publish-site.sh <branch> <dist-dir> <subfolder>
# subfolder "" replaces the whole branch (main site); otherwise only that
# folder is replaced (one folder per preview branch), and folders whose
# branch no longer exists are removed. The deploy branch is always a single
# commit, so built files never pile up in history.
set -euo pipefail
BRANCH="$1"
DIST="$(cd "$2" && pwd)"
SUB="$3"
REPO="$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"

slugify() { tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9]/-/g; s/--*/-/g; s/^-//; s/-$//'; }

for attempt in 1 2 3 4; do
  rm -rf "$WORK/site" && mkdir -p "$WORK/site"
  lease=""
  if git -C "$REPO" fetch --quiet origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH" 2>/dev/null; then
    lease="$(git -C "$REPO" rev-parse "refs/remotes/origin/$BRANCH")"
    if [ -n "$SUB" ]; then
      git -C "$REPO" archive "$lease" | tar -x -C "$WORK/site"
    fi
  fi
  if [ -z "$SUB" ]; then
    cp -a "$DIST/." "$WORK/site/"
  else
    rm -rf "${WORK:?}/site/$SUB" && mkdir -p "$WORK/site/$SUB"
    cp -a "$DIST/." "$WORK/site/$SUB/"
    # Drop previews whose branch is gone.
    live="$(git -C "$REPO" ls-remote --heads origin | sed 's#.*refs/heads/##' | slugify)"
    for dir in "$WORK/site"/*/; do
      name="$(basename "$dir")"
      echo "$live" | grep -qx "$name" || rm -rf "$dir"
    done
    {
      echo '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
      echo '<title>Previews</title><h1>Previews</h1><ul>'
      for dir in "$WORK/site"/*/; do n="$(basename "$dir")"; echo "<li><a href=\"$n/\">$n</a></li>"; done
      echo '</ul>'
    } > "$WORK/site/index.html"
  fi
  touch "$WORK/site/.nojekyll"
  git -C "$WORK/site" init --quiet -b "$BRANCH"
  git -C "$WORK/site" add -A
  git -C "$WORK/site" -c user.name="web-build" -c user.email="web-build@users.noreply.github.com" \
    commit --quiet -m "Publish ${SUB:-main} from $(git -C "$REPO" rev-parse --short HEAD)"
  url="$(git -C "$REPO" remote get-url origin)"
  # actions/checkout keeps its credentials in the repository config.
  header="$(git -C "$REPO" config --get http.https://github.com/.extraheader || true)"
  if git -C "$WORK/site" ${header:+-c "http.https://github.com/.extraheader=$header"} \
      push --quiet --force-with-lease="$BRANCH:$lease" "$url" "HEAD:refs/heads/$BRANCH"; then
    echo "Published to $BRANCH${SUB:+/$SUB}"
    exit 0
  fi
  echo "Push rejected (attempt $attempt); retrying with the latest $BRANCH" >&2
  sleep $((attempt * 5))
done
echo "error: could not publish to $BRANCH" >&2
exit 1
