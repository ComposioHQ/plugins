#!/usr/bin/env bash
set -euo pipefail

# The workflow passes the verified release artifact and checks out its source commit.
tree=$(cd "${1:?Pass the verified plugin-only directory}" && pwd)
version=$(jq -er '.version | select(test("^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$"))' "$tree/package.json")
name=$(jq -er '.name' "$tree/package.json")
tag="v$version"
sha=$(git rev-parse HEAD)
remote_tag=$(git ls-remote --refs origin "refs/tags/$tag" | cut -f1)

ensure_release() {
  gh release view "$tag" >/dev/null 2>&1 || gh release create "$tag" --verify-tag --title "$tag" --generate-notes
}

if [[ -n "$remote_tag" ]]; then
  if [[ "$remote_tag" == "$sha" ]]; then ensure_release; fi
  echo "$tag already exists. Skipping publication."
  exit 0
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
previous=$(git ls-remote --heads origin refs/heads/release | cut -f1)
parents=()
if [[ -n "$previous" ]]; then
  git fetch --no-tags origin "$previous"
  previous_version=$(git show "$previous:package.json" | jq -er '.version')
  if ! bun -e 'process.exit(Bun.semver.order(process.argv[1], process.argv[2]) > 0 ? 0 : 1)' "$version" "$previous_version"; then
    echo "$version does not advance release $previous_version." >&2
    exit 1
  fi
  parents=(-p "$previous")
fi

# An npm publish can succeed before a Git push fails. Resume only for identical bytes.
(cd "$tree" && npm pack --ignore-scripts --json --pack-destination "$work") >"$work/pack.json"
integrity=$(jq -er '.[] | .integrity' "$work/pack.json")
tarball="$work/$(jq -er '.[] | .filename' "$work/pack.json")"
if npm view "$name@$version" dist.integrity --json >"$work/integrity" 2>"$work/error"; then
  if [[ "$(jq -er 'if type == "array" then .[0] else . end' "$work/integrity")" != "$integrity" ]]; then
    echo "$name@$version exists on npm with different contents." >&2
    exit 1
  fi
elif grep -q 'E404' "$work/error" "$work/integrity"; then
  npm publish "$tarball" --ignore-scripts --access public
else
  cat "$work/error" >&2
  exit 1
fi

gitdir=$(git rev-parse --absolute-git-dir)
(
  cd "$tree"
  export GIT_DIR="$gitdir" GIT_WORK_TREE="$tree" GIT_INDEX_FILE="$work/index"
  git add --force -- .
  git -c user.name=github-actions -c 'user.email=41898282+github-actions[bot]@users.noreply.github.com' \
    commit-tree "$(git write-tree)" ${parents[@]+"${parents[@]}"} -m "Release $tag" >"$work/commit"
)
commit=$(cat "$work/commit")
git push --atomic --force-with-lease="refs/heads/release:$previous" origin \
  "$commit:refs/heads/release" "$sha:refs/tags/$tag"
ensure_release
