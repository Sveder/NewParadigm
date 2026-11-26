#!/bin/bash
# End-to-end smoke test of the browser simulator: tools/smoke.sh [outdir]
# Needs the dev server (systemd --user newparadigm-dev) and puppeteer (PUPPETEER_DIR or the default below).
cd "$(dirname "$0")/.."
NODE_PATH="${PUPPETEER_DIR:-node_modules}" node tools/smoke.cjs "${1:-/tmp/np-smoke}"
