#!/usr/bin/env bash
# Publishes a built site to a deploy branch that Cloudflare Pages serves as-is.
#   tools/publish-site.sh <deploy-branch> <dist-dir>
# main      -> site-main         (Cloudflare production: <project>.pages.dev)
# branch X  -> site-<slug of X>  (Cloudflare preview: site-<slug>.<project>.pages.dev)
# The deploy branch is always a single commit, so built files never pile up
# in history. Each deploy branch has its own stable address, and a browser
# keeps saves per address, so previews never touch production saves.
set -euo pipefail
BRANCH="$1"
DIST="$(cd "$2" && pwd)"
REPO="$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
cp -a "$DIST/." "$WORK/"
git -C "$WORK" init --quiet -b "$BRANCH"
git -C "$WORK" add -A
git -C "$WORK" -c user.name="web-build" -c user.email="web-build@users.noreply.github.com" \
  commit --quiet -m "Publish $(git -C "$REPO" rev-parse --short HEAD) from $(git -C "$REPO" rev-parse --abbrev-ref HEAD)"
url="$(git -C "$REPO" remote get-url origin)"
# actions/checkout keeps its credentials in the repository config.
header="$(git -C "$REPO" config --get http.https://github.com/.extraheader || true)"
for attempt in 1 2 3 4; do
  if git -C "$WORK" ${header:+-c "http.https://github.com/.extraheader=$header"} \
      push --quiet --force "$url" "HEAD:refs/heads/$BRANCH"; then
    echo "Published to $BRANCH"
    exit 0
  fi
  echo "Push failed (attempt $attempt); retrying" >&2
  sleep $((attempt * 5))
done
echo "error: could not publish to $BRANCH" >&2
exit 1
