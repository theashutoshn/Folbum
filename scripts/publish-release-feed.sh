#!/usr/bin/env bash
set -euo pipefail

tag=$GITHUB_REF_NAME
number='(0|[1-9][0-9]*)'
[[ $tag =~ ^v${number}\.${number}\.${number}$ ]] || exit 0

# Keep hand-written release notes when the maintainer already published them.
if draft=$(gh release view "$tag" --json isDraft --jq '.isDraft'); then
  if [[ $draft == true ]]; then
    echo "Publish the draft release for $tag before advertising it." >&2
    exit 1
  fi
elif [[ -f "releases/$tag.md" ]]; then
  gh release create "$tag" --verify-tag --notes-file "releases/$tag.md"
else
  gh release create "$tag" --verify-tag --generate-notes
fi

git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
for attempt in 1 2 3 4 5; do
  ref=$(git ls-remote --heads origin refs/heads/release-feed)
  if [[ -n $ref ]]; then
    git fetch --depth=1 origin refs/heads/release-feed
    git switch --detach FETCH_HEAD
    current=$(python -c 'import json; print(json.load(open("latest.json"))["version"])')
    newest=$(printf '%s\n' "$tag" "$current" | sort -V | tail -n 1)
    [[ $current != "$newest" ]] || exit 0
  else
    git switch --orphan "initial-feed-$attempt"
  fi

  printf '{\n  "version": "%s",\n  "release_url": "%s/releases/tag/%s"\n}\n' \
    "$tag" "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" "$tag" > latest.json
  git add latest.json
  git commit -m "Publish Folbum $tag update feed"
  # A concurrent release may win this push. Read its version before retrying.
  if git push origin HEAD:refs/heads/release-feed; then exit 0; fi
done
exit 1
