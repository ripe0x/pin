#!/usr/bin/env bash
# Write the Premint ABIs to a directory and print their sha256.
# The output depends only on the sources and the pinned compiler settings in
# foundry.toml, so two checkouts of the same commit print the same hashes.
#
#   bash script/premint-abi.sh            writes to out/premint-abi
#   bash script/premint-abi.sh some/dir   writes to some/dir
set -euo pipefail

cd "$(dirname "$0")/.."
for tool in forge jq sha256sum; do
  command -v "$tool" >/dev/null || { echo "missing $tool" >&2; exit 1; }
done

OUT="${1:-out/premint-abi}"
mkdir -p "$OUT"
forge build --quiet src/premint
for name in Premint PremintRenderer PremintFactory; do
  # Sorted keys and fixed indentation, so the bytes do not depend on the
  # forge version that produced them.
  jq -S '.abi' "out/$name.sol/$name.json" >"$OUT/$name.abi.json"
done
(cd "$OUT" && sha256sum Premint.abi.json PremintRenderer.abi.json PremintFactory.abi.json)
