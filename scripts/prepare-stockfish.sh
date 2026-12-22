#!/usr/bin/env bash
set -euo pipefail

# Pin the lightweight single-threaded Stockfish.js release for fast browser and Android startup.
VERSION="19.0.2"
BASE_URL="https://github.com/nmrugg/stockfish.js/releases/download/v${VERSION}"
DEST="Player_app/stockfish"
mkdir -p "${DEST}"

# Remove the superseded Lite engine so builds cannot accidentally ship both variants.
rm -f "${DEST}/stockfish-19-lite-single.js" "${DEST}/stockfish-19-lite-single.wasm"

curl --fail --location --retry 3 --retry-all-errors \
  "${BASE_URL}/stockfish-19-lite-single.js" \
  --output "${DEST}/stockfish-19-lite-single.js"
curl --fail --location --retry 3 --retry-all-errors \
  "${BASE_URL}/stockfish-19-lite-single.wasm" \
  --output "${DEST}/stockfish-19-lite-single.wasm"

test -s "${DEST}/stockfish-19-lite-single.js"
test -s "${DEST}/stockfish-19-lite-single.wasm"

WASM_SIZE=$(wc -c < "${DEST}/stockfish-19-lite-single.wasm" | tr -d ' ')
if [ "${WASM_SIZE}" -lt 1000000 ]; then
  echo "Lite Stockfish WASM is unexpectedly small (${WASM_SIZE} bytes); refusing to build with a missing or truncated file."
  exit 1
fi

if ! grep -q "Stockfish.js 19" "${DEST}/stockfish-19-lite-single.js"; then
  echo "Unexpected Stockfish worker file."
  exit 1
fi

echo "Prepared Stockfish.js ${VERSION} Lite single-threaded (${WASM_SIZE} WASM bytes)."
