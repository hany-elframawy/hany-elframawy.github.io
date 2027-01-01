# Moving the site to its own domain

The site is plain static files served by GitHub Pages. Moving it to
`egyptospublishing.com` (or any other domain) is a rewrite plus a DNS record,
not a rebuild.

## The one file that holds the domain

`domain.conf` holds the site's base URL, one line:

```
https://hany-elframawy.github.io
```

Every absolute URL in the site is generated from that value: `canonical`,
`og:url`, `og:image`, `twitter:image`, the `@id` / `url` / `image` fields in
the JSON-LD, every `<loc>` in `sitemap.xml`, and the `Sitemap:` line in
`robots.txt`.

`tools/build_services.py`, the generator that writes the three services pages,
reads the same `domain.conf`, so it has no second copy of the domain to forget.
(It used to carry its own hardcoded `BASE`; that was removed on 30 Dec 2026.)

Nothing else needs editing. **No page links to another page by absolute URL** —
every `href` and `src` inside the site is relative, so pages keep working on any
domain untouched.

## Steps

1. In GitHub: **Settings → Pages → Custom domain**, enter the new domain, save.
   GitHub writes a `CNAME` file; `set-domain.py` writes the same file, so either
   order works.
2. At the DNS provider, point the domain at GitHub Pages:
   - apex `A` records → `185.199.108.153`, `185.199.109.153`,
     `185.199.110.153`, `185.199.111.153`
   - `www` → `CNAME` to `<user>.github.io`
   - wait for DNS, then tick **Enforce HTTPS** in Settings → Pages.
3. Run the rewrite from the repository root:

   ```
   python3 set-domain.py https://egyptospublishing.com
   ```

   It rewrites every absolute URL, updates `domain.conf`, writes `CNAME`, and
   prints a per-file count. Commit and push. Pages redeploys in about a minute.
4. Check: `curl -sI https://egyptospublishing.com/ | head -1`,
   then open `sitemap.xml` and `robots.txt` on the new domain and confirm the
   URLs changed.

## Outside the site — the part the script cannot do

- **Google Search Console**: add the new domain as a property, verify it, submit
  `https://<new-domain>/sitemap.xml`, and use **Settings → Change of address**
  on the old property so the old URLs hand over their ranking.
- **Umami** (analytics): add the new domain as a website in the dashboard; the
  tracking script is keyed to the site, not the domain, but reports are split
  per domain.
- **Payhip** (`payhip.com/EgyptosPublishing`): the store is a separate host and
  keeps working; update any "back to the site" link in the store's own settings
  if one exists.
- **Abjjad / Goodreads / Amazon author page**: update the author website URL in
  each profile. These are third-party pages, nothing in this repo controls them.
- **Share cards**: they carry no domain, so nothing to regenerate. If a card
  ever gains a URL line, regenerate it with `cards/gen.py` and `cards/gen2.py`.
- **Email signature / social bios**: the old `hany-elframawy.github.io` links
  should be replaced, or the old domain left redirecting. GitHub Pages does not
  redirect an old project domain to a new custom domain automatically — if the
  old address must keep working, add a redirect at the DNS/host level or keep
  the repository's Pages site on the new domain only.

## If the three services pages are ever regenerated

`services.html`, `en-services.html` and `es-services.html` are produced by a
local generator, not by hand. If they are rebuilt after a domain change, check
that the generator still writes the new base URL — it holds the base as a
constant. Everything else in the site is edited in place, so `set-domain.py`
covers it.
