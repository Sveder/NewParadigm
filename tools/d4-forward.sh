#!/bin/bash
# D4 forward by look: replay in /sim/ (Family -> Work, then a shake cancel) and save screenshots.
# Usage: tools/d4-forward.sh <outdir>   (needs the dev server and puppeteer on NODE_PATH)
cd "$(dirname "$0")/.."
node tools/simshot.cjs "${1:-/tmp/d4}" "$(cat tools/d4-forward-steps.json)" 2>&1 | grep -E "carry|forwarded|cancelled|pageerror"
