#!/bin/sh
# Invoked by the native app with its own bundle path.
set -eu
action=$1
app=$2
root=$(cd "$app/.." && pwd -P)
cd "$root"
export GIT_TERMINAL_PROMPT=0 GIT_OPTIONAL_LOCKS=0
export GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o ConnectTimeout=10}"
git_cmd() {
    /usr/bin/git -c http.lowSpeedLimit=100 -c http.lowSpeedTime=20 "$@"
}
status() { printf '%s\t%s\n' "$1" "$2"; exit 0; }
fail() { printf '%s\n' "$1" >&2; exit 1; }

[ "$(cd "$app" && pwd -P)" = "$root/Portion.app" ] && [ -e .git ] && [ "$(git_cmd rev-parse --show-toplevel)" = "$root" ] &&
    git_cmd ls-files --error-unmatch -- Portion.app/Contents/Info.plist >/dev/null 2>&1 ||
    status unavailable 'To receive updates, build and open Portion.app inside a Git clone.'
branch=$(git_cmd symbolic-ref -q --short HEAD) || status blocked 'Check out a branch to receive updates.'
remote=$(git_cmd config --get "branch.$branch.remote") &&
    ref=$(git_cmd config --get "branch.$branch.merge") ||
    status blocked "No upstream branch is set for $root. Open Portion.app in the clone that tracks your Git remote."
case "$ref" in refs/heads/*) ;; *) status blocked 'Set the upstream to a remote branch.' ;; esac
[ "$remote" != . ] || status blocked 'Configure a remote repository for this branch.'
remote_url=$(git_cmd remote get-url -- "$remote")
case "$remote_url" in *.bundle) status unavailable 'This clone follows a static bundle. Point its remote at the shared Git repository to receive updates.' ;; esac

# Fetch precisely the tracked branch. FETCH_HEAD also works with single-branch clones.
git_cmd fetch --quiet --no-tags --no-recurse-submodules -- "$remote" "$ref" 2>/dev/null ||
    fail 'Could not fetch the tracked branch. Check the connection, remote and Git credentials.'
target=$(git_cmd rev-parse --verify 'FETCH_HEAD^{commit}')
head=$(git_cmd rev-parse HEAD)
installed=$(cat "$app/Contents/Resources/build-revision" 2>/dev/null || :)
if [ "$head" = "$target" ] && [ "$installed" = "$target" ]; then
    status current "Up to date on ${ref#refs/heads/}."
fi
if ! git_cmd merge-base --is-ancestor "$head" "$target"; then
    if git_cmd merge-base --is-ancestor "$target" "$head"; then
        status blocked 'This clone has local commits ahead of its upstream.'
    fi
    status blocked 'The branches have diverged. Reconcile them in Git before updating.'
fi
clean() { changes=$(git_cmd status --porcelain --untracked-files=normal) && [ -z "$changes" ]; }
clean || status blocked 'Save or commit local source changes in the clone before updating.'
if [ "$action" = check ]; then status available "$target"; fi
[ "$action" = install ] && [ "$target" = "${3:-}" ] ||
    fail 'The remote changed. Check for updates again.'

# Test the new build before moving the user's branch or replacing its executable.
stage=$(mktemp -d "$root/.portion-update.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM
mkdir "$stage/source"
git_cmd archive --format=tar --output="$stage/source.tar" "$target"
/usr/bin/tar -xf "$stage/source.tar" -C "$stage/source"
(cd "$stage/source" && PORTION_BUILD_REVISION="$target" ./build.command) >&2 ||
    fail 'The new version failed to build. Check the Command Line Tools installation and try again.'
candidate="$stage/source/Portion.app"
/usr/bin/codesign --verify --strict "$candidate"
[ "$(cat "$candidate/Contents/Resources/build-revision")" = "$target" ] ||
    fail 'The new build is missing its Git revision.'
[ "$(git_cmd symbolic-ref -q --short HEAD)" = "$branch" ] &&
    [ "$(git_cmd rev-parse HEAD)" = "$head" ] && clean ||
    fail 'The clone changed during the build. Check for updates again.'
# The tracked sources and UI arrive through Git. Install the already-signed build outputs.
git_cmd merge --quiet --ff-only --no-overwrite-ignore "$target" >&2 ||
    fail 'Git could not fast-forward the branch. Check the clone and retry.'
mv -f "$candidate/Contents/MacOS/Portion" "$app/Contents/MacOS/Portion"
mkdir -p "$app/Contents/_CodeSignature"
mv -f "$candidate/Contents/_CodeSignature/CodeResources" "$app/Contents/_CodeSignature/CodeResources"
# Publish the revision last. If installation is interrupted, the next check offers a retry.
mv -f "$candidate/Contents/Resources/build-revision" "$app/Contents/Resources/build-revision"
if ! /usr/bin/codesign --verify --strict "$app"; then
    rm -f "$app/Contents/Resources/build-revision"
    fail 'The installed app failed verification. Run build.command in the clone to repair it.'
fi
status installed 'Update installed. Restart Portion to use it.'
