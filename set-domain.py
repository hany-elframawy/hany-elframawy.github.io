#!/usr/bin/env python3
"""Point the whole site at a different domain.

Usage:
    python3 set-domain.py https://egyptospublishing.com

What it does
------------
1. Reads the current base URL from domain.conf (the only place it is written by hand).
2. Rewrites every absolute occurrence of it in *.html, *.xml, *.txt, *.js and *.css
   in this folder, then writes the new base back into domain.conf.
3. Writes the CNAME file that GitHub Pages needs for a custom domain.

What it does not do: internal links. Every href and src inside the site is
already relative, so pages keep working on any domain without being touched.
"""
import pathlib, sys, re

ROOT = pathlib.Path(__file__).resolve().parent
CONF = ROOT / 'domain.conf'
EXT = {'.html', '.xml', '.txt', '.js', '.css', '.json', '.webmanifest'}

def main():
    if len(sys.argv) != 2 or not sys.argv[1].startswith('http'):
        sys.exit('usage: python3 set-domain.py https://new-domain.example')
    new = sys.argv[1].rstrip('/')
    old = CONF.read_text(encoding='utf-8').strip().rstrip('/')
    if new == old:
        sys.exit('domain.conf already says %s' % new)

    changed, total = 0, 0
    for p in sorted(ROOT.rglob('*')):
        if not p.is_file() or p.suffix.lower() not in EXT:
            continue
        if p.name == 'set-domain.py':
            continue
        s = p.read_text(encoding='utf-8', errors='surrogateescape')
        n = s.count(old)
        if not n:
            continue
        p.write_text(s.replace(old, new), encoding='utf-8', errors='surrogateescape')
        changed += 1
        total += n
        print('%-28s %d' % (p.relative_to(ROOT), n))

    CONF.write_text(new + '\n', encoding='utf-8')
    host = re.sub(r'^https?://', '', new).strip('/')
    (ROOT / 'CNAME').write_text(host + '\n', encoding='utf-8')
    print('\n%d files, %d URLs rewritten.' % (changed, total))
    print('domain.conf -> %s' % new)
    print('CNAME       -> %s' % host)
    print('\nStill to do by hand: see DOMAIN-MIGRATION.md')

if __name__ == '__main__':
    main()
