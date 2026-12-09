#!/usr/bin/env bash
set -euo pipefail

example_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo_dir=$(cd -- "$example_dir/../.." && pwd)
temp_dir=$(mktemp -d)
project="sqlc-smoke-$(basename "$temp_dir" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')"
compose=(docker compose --project-name "$project" --file "$example_dir/compose.yml")

cleanup() {
    status=$?
    if (( status != 0 )); then
        "${compose[@]}" logs --tail 50 >&2 || true
    fi
    "${compose[@]}" down --volumes || status=1
    rm -rf -- "$temp_dir"
    exit "$status"
}
trap cleanup EXIT

npm pack "$repo_dir" --pack-destination "$temp_dir" --quiet
cp "$example_dir/package.json" "$example_dir/scenario.js" "$temp_dir/"
(
    cd -- "$temp_dir"
    npm install --ignore-scripts --no-audit --no-fund ./*.tgz
)

"${compose[@]}" up --detach --wait --wait-timeout 120
test_status=0
for dialect in mysql postgres; do
    if [[ "$dialect" == mysql ]]; then
        internal_port=3306
    else
        internal_port=5432
    fi
    address=$("${compose[@]}" port "$dialect" "$internal_port")
    if ! (
        cd -- "$temp_dir" && SQLC_SMOKE_DIALECT="$dialect" SQLC_SMOKE_PORT="${address##*:}" npm test
    ); then
        test_status=1
    fi
done
exit "$test_status"
