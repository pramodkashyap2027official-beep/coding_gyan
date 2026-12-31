#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
node --version >/dev/null 2>&1 || { echo 'Install Node.js 20 or newer first.'; exit 1; }
if [ ! -d node_modules ]; then npm install; fi
npm start
