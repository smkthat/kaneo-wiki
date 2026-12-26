#!/usr/bin/env bash
# One clean guest per job. The hypervisor operator owns isolation, network limits and destruction.
set -euo pipefail
cd -- "$(dirname -- "$0")/../../.."
read -r tag sha wiki extra
[[ -z $extra && -z ${GITHUB_ACTIONS:-} && -z ${GITHUB_TOKEN:-} && -z ${GH_TOKEN:-} ]] || exit 1
[[ -z ${DOCKER_HOST:-} && -z ${DOCKER_CONTEXT:-} ]] || exit 1
[[ $(id -un) = wiki-check ]] || exit 1
systemd-detect-virt --vm --quiet
[[ $(stat -c '%u:%a' /run/wiki-compatibility) = 0:444 ]] || exit 1
approved=$(cat /run/wiki-compatibility)
[[ $approved =~ ^[0-9a-f]{40}$ && $approved = "$(git rev-parse HEAD)" ]] || exit 1
changes=$(git status --porcelain --untracked-files=all)
[[ -z $changes && ! -e output/.worker-used ]] || exit 1
[[ $(docker context inspect --format '{{.Endpoints.docker.Host}}') = unix:///var/run/docker.sock ]] || exit 1
bash ops/host/check-engine.sh
if [[ $tag = probe && $sha = "$approved" && -z $wiki ]]; then
  echo ready
  exit 0
fi
[[ $wiki = "$approved" && $sha =~ ^[0-9a-f]{40}$ ]] || exit 1
[[ $tag =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || exit 1
mkdir -p output
work=$PWD/output/.worker-used
mkdir "$work"

# Only the fixed receipt leaves the guest on stdout. All candidate output stays in the VM.
exec 3>&1
exec > /dev/null 2>&1
read -r version digest < <(node --input-type=module -e '
  import {profile} from "./ops/checks/compatibility/monitor.mjs";
  console.log(profile.wikiVersion, profile.digest);
')
archive="$work/kaneo-plugin-wiki-$version.tgz"
curl --fail --silent --max-time 120 "https://registry.npmjs.org/kaneo-plugin-wiki/-/kaneo-plugin-wiki-$version.tgz" > "$archive"
[[ $(shasum -a 256 "$archive" | cut -d' ' -f1) = "$digest" ]] || exit 1

export GIT_TERMINAL_PROMPT=0
git init --bare "$work/source"
git -C "$work/source" fetch --no-tags --depth=1 https://github.com/usekaneo/kaneo.git "refs/tags/$tag"
[[ $(git -C "$work/source" rev-parse 'FETCH_HEAD^{commit}') = "$sha" ]] || exit 1
export WIKI_CHECK_HOST=1 CHECK_HOST_IMAGE="wiki-compatibility:$sha"
git -C "$work/source" archive "$sha" | docker build -f Dockerfile.kaneo --iidfile "$work/image" \
  --label "org.opencontainers.image.revision=$sha" -t "$CHECK_HOST_IMAGE" -
image=$(cat "$work/image")
[[ $image =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
source ops/checks/host/run-host.sh
unset WIKI_CHECK_FIXTURE WIKI_CHECK_PAUSE WIKI_CHECK_BROWSER
for mode in plain files; do
  read -r arch id revision < <(docker image inspect "$CHECK_HOST_IMAGE" \
    --format '{{.Os}}/{{.Architecture}} {{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}')
  [[ $arch =~ ^linux/(arm64|amd64)$ && $id = "$image" && $revision = "$sha" ]] || exit 1
  if [[ $mode = files ]]; then
    export WIKI_CHECK_BROWSER=1
    run_host published "$archive" --files
  else
    run_host published "$archive"
  fi
done
printf '%s %s\n' "$arch" "$image" >&3
