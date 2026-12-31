#!/usr/bin/env bash
set -euo pipefail

# Pin the full-strength, single-threaded Stockfish.js release (not the Lite build).
VERSION="19.0.2"
BASE_URL="https://github.com/nmrugg/stockfish.js/releases/download/v${VERSION}"
DEST="Player_app/stockfish"
mkdir -p "${DEST}"

# Keep the committed Lite single-threaded engine available as a fallback.

if curl --fail --location --retry 2 --retry-all-errors \
    "${BASE_URL}/stockfish-19-single.js" \
    --output "${DEST}/stockfish-19-single.js" && \
   curl --fail --location --retry 2 --retry-all-errors \
    "${BASE_URL}/stockfish-19-single.wasm" \
    --output "${DEST}/stockfish-19-single.wasm" && \
   test -s "${DEST}/stockfish-19-single.js" && \
   test -s "${DEST}/stockfish-19-single.wasm"; then
  WASM_SIZE=$(wc -c < "${DEST}/stockfish-19-single.wasm" | tr -d ' ')
  if [ "${WASM_SIZE}" -ge 50000000 ] && grep -q "Stockfish.js 19" "${DEST}/stockfish-19-single.js"; then
    echo "Prepared full Stockfish.js ${VERSION} single-threaded (${WASM_SIZE} WASM bytes)."
  else
    rm -f "${DEST}/stockfish-19-single.js" "${DEST}/stockfish-19-single.wasm"
    echo "Full Stockfish download was incomplete; deploying with the committed Lite fallback."
  fi
else
  rm -f "${DEST}/stockfish-19-single.js" "${DEST}/stockfish-19-single.wasm"
  echo "Full Stockfish download failed; deploying with the committed Lite fallback."
fi
