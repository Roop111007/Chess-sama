#!/usr/bin/env bash
set -euo pipefail

# Pin the full Stockfish.js release so website and Android builds use the same engine.
VERSION="19.0.2"
BASE_URL="https://github.com/nmrugg/stockfish.js/releases/download/v${VERSION}"
DEST="Player_app/stockfish"
mkdir -p "${DEST}"

# Remove the superseded Lite engine so builds cannot accidentally ship both variants.
rm -f "${DEST}/stockfish-19-lite-single.js" "${DEST}/stockfish-19-lite-single.wasm"

curl --fail --location --retry 3 --retry-all-errors \
  "${BASE_URL}/stockfish-19-single.js" \
  --output "${DEST}/stockfish-19-single.js"
curl --fail --location --retry 3 --retry-all-errors \
  "${BASE_URL}/stockfish-19-single.wasm" \
  --output "${DEST}/stockfish-19-single.wasm"

test -s "${DEST}/stockfish-19-single.js"
test -s "${DEST}/stockfish-19-single.wasm"

WASM_SIZE=$(wc -c < "${DEST}/stockfish-19-single.wasm" | tr -d ' ')
if [ "${WASM_SIZE}" -lt 90000000 ]; then
  echo "Full Stockfish WASM is unexpectedly small (${WASM_SIZE} bytes); refusing to build with Lite or a truncated file."
  exit 1
fi

if ! grep -q "Stockfish.js 19" "${DEST}/stockfish-19-single.js"; then
  echo "Unexpected Stockfish worker file."
  exit 1
fi

echo "Prepared Stockfish.js ${VERSION} Full single-threaded (${WASM_SIZE} WASM bytes)."
