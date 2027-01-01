#!/usr/bin/env python3
"""Per-novel pages for the readers shelf.

Writes, from the live catalogue:
  reviews/<slug>.html     one real page per novel: own title, description,
                          canonical, og/twitter tags and Book structured data
  catalogue.html          the full list, for a visitor or crawler without JS
  catalogue-list.html     the same list as a fragment, fetched only when the
                          shelf's own data call fails
  sitemap-novels.xml      every novel page, for search engines

No rating is invented: aggregateRating is written only for a novel that has
approved reviews.

Run from the site root:  python3 build_novel_pages.py
"""
import html, json, pathlib, sys, urllib.parse, urllib.request

SITE = pathlib.Path(__file__).resolve().parent
_dom = SITE / 'domain.conf'
BASE = ((_dom.read_text(encoding='utf-8').strip().rstrip('/') + '/') if _dom.exists()
        else 'https://hany-elframawy.github.io/')
API = 'https://yjvwpdsirrdfumobttne.supabase.co/rest/v1'
KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J'
OUT = SITE / 'reviews'
COLS = 'slug,title,title_en,author,cover_url,publisher,pub_date,blurb,buy_url,review_count,avg_rating,has_cover'


def get_page(start, size=1000):
    req = urllib.request.Request(
        f'{API}/novel_public?select={COLS}&order=sort_order.asc,title.asc&limit={size}&offset={start}',
        headers={'apikey': KEY, 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


def all_novels():
    out, start = [], 0
    while True:
        rows = get_page(start)
        out += rows
        if len(rows) < 1000:
            return out
        start += 1000


def url_for(slug):
    return f'{BASE}reviews/{urllib.parse.quote(slug)}.html'


def short_title(b):
    """Under 60 characters: title, then author only if it still fits."""
    t = b['title'].strip()
    a = (b.get('author') or '').strip()
    if a and len(t) + 3 + len(a) <= 58:
        return f'{t} — {a}'
    return t[:58]


def description(b):
    blurb = (b.get('blurb') or '').strip()
    if blurb:
        return blurb[:155]
    a = (b.get('author') or '').strip()
    return f'رواية {b["title"]}' + (f' لـ{a}' if a else '') + ' على رفّ القراء: اقرأ عنها، قيّمها بالنجوم، وشارك رأيك.'


def render(b):
    t = b['title'].strip()
    a = (b.get('author') or '').strip()
    page = url_for(b['slug'])
    cover = b.get('cover_url') or ''
    rc = int(b.get('review_count') or 0)
    avg = float(b.get('avg_rating') or 0)

    ld = {'@context': 'https://schema.org', '@type': 'Book', 'name': t, 'url': page, 'inLanguage': 'ar'}
    if a:
        ld['author'] = {'@type': 'Person', 'name': a}
    if cover:
        ld['image'] = cover
    if (b.get('blurb') or '').strip():
        ld['description'] = b['blurb'].strip()[:500]
    if b.get('publisher'):
        ld['publisher'] = {'@type': 'Organization', 'name': b['publisher']}
    if b.get('pub_date'):
        ld['datePublished'] = str(b['pub_date'])[:10]
    if b.get('isbn'):
        ld['isbn'] = b['isbn']
    if rc > 0 and avg > 0:
        ld['aggregateRating'] = {'@type': 'AggregateRating', 'ratingValue': round(avg, 2),
                                 'reviewCount': rc, 'bestRating': 5, 'worstRating': 1}

    meta = []
    if b.get('publisher'):
        meta.append(html.escape(b['publisher']))
    if b.get('pub_date'):
        meta.append(html.escape(str(b['pub_date'])[:4]))
    rating = (f'{rc} مراجعة · {round(avg, 1)} من ٥' if rc else 'لا مراجعات بعد — كن أول من يقيّمها')

    return f'''<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(short_title(b))}</title>
<meta name="description" content="{html.escape(description(b))}">
<link rel="canonical" href="{page}">
<meta property="og:type" content="book">
<meta property="og:site_name" content="Egyptos Publishing and Writing Services">
<meta property="og:locale" content="ar_AR">
<meta property="og:title" content="{html.escape(short_title(b))}">
<meta property="og:description" content="{html.escape(description(b))}">
<meta property="og:url" content="{page}">
<meta property="og:image" content="{html.escape(cover or BASE + 'share-home.jpg')}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{html.escape(short_title(b))}">
<meta name="twitter:description" content="{html.escape(description(b))}">
<meta name="twitter:image" content="{html.escape(cover or BASE + 'share-home.jpg')}">
<link rel="icon" href="../favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="../icon-32.png">
<link rel="apple-touch-icon" href="../apple-touch-icon.png">
<link rel="stylesheet" href="../style.css">
<script type="application/ld+json">
{json.dumps(ld, ensure_ascii=False, indent=1)}
</script>
</head>
<body>
<main class="wrap">
  <p><a href="../reviews.html">رفّ القراء</a></p>
  <h1>{html.escape(t)}</h1>
  <p class="author">{html.escape(a)}</p>
  {'<p><img src="' + html.escape(cover) + '" alt="غلاف ' + html.escape(t) + '" width="160" loading="lazy"></p>' if cover else ''}
  {'<p class="meta">' + ' · '.join(meta) + '</p>' if meta else ''}
  <p class="rating">{rating}</p>
  {('<p>' + html.escape(b['blurb'].strip()) + '</p>') if (b.get('blurb') or '').strip() else ''}
  <p><a class="btn" href="../reviews.html?novel={urllib.parse.quote(b['slug'])}">قيّم الرواية واكتب مراجعتك</a></p>
  {'<p><a href="' + html.escape(b['buy_url']) + '" rel="nofollow noopener">اقرأ على المصدر</a></p>' if b.get('buy_url') else ''}
</main>
</body>
</html>
'''


def build():
    novels = all_novels()
    print('novels:', len(novels))
    OUT.mkdir(exist_ok=True)
    items, frag = [], []
    for b in novels:
        (OUT / f"{b['slug']}.html").write_text(render(b), encoding='utf-8')
        link = url_for(b['slug'])
        items.append(f'<li><a href="{html.escape(link)}">{html.escape(b["title"])}</a>'
                     f' <span>{html.escape(b.get("author") or "")}</span></li>')
        frag.append(f'<li><a href="{html.escape("../" + "reviews/" + urllib.parse.quote(b["slug"]) + ".html")}">'
                    f'{html.escape(b["title"])}</a> <span>{html.escape(b.get("author") or "")}</span></li>')
    print('pages written:', len(novels))

    (SITE / 'catalogue-list.html').write_text('\n'.join(frag) + '\n', encoding='utf-8')

    (SITE / 'catalogue.html').write_text(f'''<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>كل الروايات في الكتالوج</title>
<meta name="description" content="قائمة كاملة بكل رواية على رفّ القراء: العنوان والمؤلف، ولكل رواية صفحتها.">
<link rel="canonical" href="{BASE}catalogue.html">
<link rel="stylesheet" href="style.css">
</head>
<body>
<main class="wrap">
  <p><a href="reviews.html">رفّ القراء</a></p>
  <h1>كل الروايات في الكتالوج</h1>
  <p class="hint">{len(novels)} رواية. لكل رواية صفحتها.</p>
  <ul class="cat-all-list">
{chr(10).join(items)}
  </ul>
</main>
</body>
</html>
''', encoding='utf-8')

    urls = '\n'.join(f'  <url><loc>{html.escape(url_for(b["slug"]))}</loc></url>' for b in novels)
    (SITE / 'sitemap-novels.xml').write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + urls + '\n</urlset>\n', encoding='utf-8')
    print('done')
    return 0


if __name__ == '__main__':
    sys.exit(build())
