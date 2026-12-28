#!/usr/bin/env bash
set -euo pipefail

# Pin the full-strength, single-threaded Stockfish.js release (not the Lite build).
VERSION="19.0.2"
BASE_URL="https://github.com/nmrugg/stockfish.js/releases/download/v${VERSION}"
DEST="Player_app/stockfish"
mkdir -p "${DEST}"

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
if [ "${WASM_SIZE}" -lt 50000000 ]; then
  echo "Full Stockfish WASM is unexpectedly small (${WASM_SIZE} bytes); refusing to build with Lite, missing, or truncated engine."
  exit 1
fi

if ! grep -q "Stockfish.js 19" "${DEST}/stockfish-19-single.js"; then
  echo "Unexpected Stockfish worker file."
  exit 1
fi

echo "Prepared full Stockfish.js ${VERSION} single-threaded (${WASM_SIZE} WASM bytes)."
