#!/usr/bin/env python3
"""Per-book review pages with Review structured data.

A book gets its own static page — and therefore a Review snippet a crawler can
read — only when it has at least one APPROVED review: review_count > 0 in
novel_public and at least one row in reviews_public. No reviews, no page, no
snippet. Nothing here invents a rating.

The JS view at reviews.html?novel=<slug> stays as it is for navigation; this
script produces the crawlable page at reviews/<slug>.html.

Run from the site root:  python3 tools/build_reviews.py
"""
import html, json, os, pathlib, sys, urllib.request

SITE = pathlib.Path(__file__).resolve().parent
if not (SITE / 'index.html').exists():
    SITE = SITE.parent

_dom = SITE / 'domain.conf'
BASE = ((_dom.read_text(encoding='utf-8').strip().rstrip('/') + '/') if _dom.exists()
        else 'https://hany-elframawy.github.io/')

API = 'https://yjvwpdsirrdfumobttne.supabase.co/rest/v1'
KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J'
OUT = SITE / 'reviews'


def get(path):
    req = urllib.request.Request(API + path, headers={'apikey': KEY, 'Accept': 'application/json'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


def page_url(slug):
    return f'{BASE}reviews/{slug}.html'


def render(book, reviews):
    title = book['title']
    author = book.get('author') or ''
    ratings = [r['rating'] for r in reviews if r.get('rating')]
    ld = {
        '@context': 'https://schema.org',
        '@type': 'Book',
        'name': title,
        'author': {'@type': 'Person', 'name': author},
        'url': page_url(book['slug']),
        'inLanguage': 'ar',
    }
    if book.get('cover_url'):
        ld['image'] = book['cover_url']
    if book.get('blurb'):
        ld['description'] = book['blurb'][:500]
    ld['aggregateRating'] = {
        '@type': 'AggregateRating',
        'ratingValue': round(sum(ratings) / len(ratings), 2),
        'reviewCount': len(ratings),
        'bestRating': 5,
        'worstRating': 1,
    }
    ld['review'] = [
        {
            '@type': 'Review',
            'reviewRating': {'@type': 'Rating', 'ratingValue': r['rating'],
                             'bestRating': 5, 'worstRating': 1},
            'author': {'@type': 'Person', 'name': r.get('reader_name') or 'قارئ'},
            'datePublished': (r.get('created_at') or '')[:10],
            'reviewBody': (r.get('body') or '').strip()[:1200],
        }
        for r in reviews
    ]
    items = '\n'.join(
        '  <li>\n'
        f'    <p class="who">{html.escape(r.get("reader_name") or "قارئ")} · '
        f'{"★" * int(r["rating"])}{"☆" * (5 - int(r["rating"]))}</p>\n'
        f'    <p>{html.escape((r.get("body") or "").strip())}</p>\n'
        '  </li>'
        for r in reviews
    )
    return f'''<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} — مراجعات القراء | Egyptos Publishing</title>
<meta name="description" content="مراجعات القراء وتقييماتهم لرواية {html.escape(title)} — {html.escape(author)}.">
<link rel="canonical" href="{page_url(book['slug'])}">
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
  <h1>{html.escape(title)}</h1>
  <p class="author">{html.escape(author)}</p>
  <p class="rating">{len(ratings)} مراجعة · {round(sum(ratings) / len(ratings), 1)} من ٥</p>
  <ul class="review-list">
{items}
  </ul>
  <p><a href="../reviews.html?novel={book['slug']}">أضف تقييمك</a></p>
</main>
</body>
</html>
'''


def build():
    books = get('/novel_public?select=slug,title,author,review_count,cover_url,blurb'
                '&review_count=gt.0&limit=1000')
    reviews = get('/reviews_public?select=novel_slug,rating,reader_name,body,created_at&limit=5000')
    by_book = {}
    for r in reviews:
        if r.get('rating'):
            by_book.setdefault(r['novel_slug'], []).append(r)

    qualifying = [b for b in books if b.get('review_count', 0) > 0 and by_book.get(b['slug'])]
    print(f'{len(books)} books with review_count > 0, {len(qualifying)} with approved reviews')
    if not qualifying:
        print('nothing to write: no book has an approved review yet')
        return 0

    OUT.mkdir(exist_ok=True)
    for b in qualifying:
        rows = by_book[b['slug']]
        (OUT / f"{b['slug']}.html").write_text(render(b, rows), encoding='utf-8')
        print('wrote reviews/%s.html (%d reviews)' % (b['slug'], len(rows)))
    return len(qualifying)


if __name__ == '__main__':
    sys.exit(0 if build() >= 0 else 1)
