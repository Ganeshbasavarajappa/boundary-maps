#!/usr/bin/env bash
# Fetch the label font (Noto Sans Regular glyph ranges, SIL OFL) into web/fonts so map labels never depend
# on a third-party font server. Source: github.com/protomaps/basemaps-assets
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f "web/fonts/Noto Sans Regular/0-255.pbf" ]; then echo "fonts already present"; exit 0; fi
tmp=$(mktemp -d)
git clone -q --depth 1 --filter=blob:none --sparse https://github.com/protomaps/basemaps-assets.git "$tmp/pba"
git -C "$tmp/pba" sparse-checkout set --no-cone "fonts/Noto Sans Regular/*" "fonts/OFL.txt"
mkdir -p web/fonts
cp -r "$tmp/pba/fonts/Noto Sans Regular" web/fonts/
cp "$tmp/pba/fonts/OFL.txt" web/fonts/
rm -rf "$tmp"
echo "fonts: $(ls "web/fonts/Noto Sans Regular" | wc -l) glyph files"
