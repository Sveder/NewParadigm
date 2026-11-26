#!/bin/bash
# Desk cat: replay in /sim/ (3 looks wake it, nod = purr, shake = it walks off) and save screenshots.
# Usage: tools/cat-demo.sh <outdir>   (needs the dev server and puppeteer on NODE_PATH)
cd "$(dirname "$0")/.."
mkdir -p "${1:-/tmp/cat}"
node tools/simshot.cjs "${1:-/tmp/cat}" "$(cat tools/cat-steps.json)" 2>&1 | grep -E "cat:|pageerror"
