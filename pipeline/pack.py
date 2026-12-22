"""Gzip the search and shape files in place, at deploy time, so the site stays under GitHub Pages' 1 GB limit.
The names stay *.json; the app recognises gzip by its first bytes (readJSON in web/app.js). Safe to run twice.

usage: python pipeline/pack.py [web]"""
import gzip
import sys
from pathlib import Path


def main(web: str = "web"):
    before = after = n = 0
    for d in ("search", "shapes"):
        for p in (Path(web) / d).rglob("*.json"):
            b = p.read_bytes()
            if b[:2] != b"\x1f\x8b":
                z = gzip.compress(b, 9, mtime=0)
                p.write_bytes(z)
                before, after, n = before + len(b), after + len(z), n + 1
    print(f"packed {n} files: {before / 1e6:.0f} MB -> {after / 1e6:.0f} MB")
    files = [f for f in Path(web).rglob("*") if f.is_file()]
    total = sum(f.stat().st_size for f in files)
    print(f"whole site: {total / 1e6:.0f} MB in {len(files)} files")
    if total > 1e9:
        sys.exit("::error::The site is over GitHub Pages' 1 GB limit: drop or shrink a layer")


if __name__ == "__main__":
    main(*sys.argv[1:])
