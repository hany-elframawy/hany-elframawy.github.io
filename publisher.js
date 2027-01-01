/* صفحة الناشر — كل كتب ناشر واحد على الرفّ */
(function () {
  var S = window.Shelf;
  var el = function (id) { return document.getElementById(id); };
  var FIELDS = 'novel_id,slug,title,author,author_latin,translator,cover_url,publisher,review_count,avg_rating,forthcoming';
  var params = new URLSearchParams(location.search);
  var pub = (params.get('p') || '').trim();

  function card(n) {
    var href = 'reviews.html?novel=' + encodeURIComponent(n.slug);
    var rating = n.review_count
      ? S.stars(Number(n.avg_rating)) + '<span>' + S.arDec(Number(n.avg_rating)) + '</span><span class="rate-count">· ' + S.ar(n.review_count) + ' مراجعة</span>'
      : '<span class="none">لا مراجعات بعد</span>';
    var meta = '';
    if (n.translator) meta += '<p class="tr">ترجمة: ' + S.esc(n.translator) + '</p>';
    if (n.author_latin && S.norm(n.author_latin) !== S.norm(n.author)) meta += '<p class="lat" dir="ltr">' + S.esc(n.author_latin) + '</p>';
    return '<li class="shelf-card">' +
      '<a href="' + href + '">' + S.cover(n.cover_url, n.title) + '</a>' +
      '<a href="' + href + '" style="border:0"><p class="t">' + S.esc(n.title) + '</p></a>' +
      '<p class="a">' + S.esc(S.hideAuthor(n.author)) + '</p>' + meta +
      '<div class="r">' + rating + '</div>' +
      '</li>';
  }

  async function allRows(path) {
    var out = [], off = 0, chunk;
    do {
      chunk = await S.get(path + '&limit=1000&offset=' + off);
      out = out.concat(chunk);
      off += 1000;
    } while (chunk.length === 1000);
    return out;
  }

  function renderIndex(rows) {
    var counts = {};
    rows.forEach(function (n) {
      var p = (n.publisher || '').trim();
      if (p) counts[p] = (counts[p] || 0) + 1;
    });
    var list = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b, 'ar'); });
    el('pub-heading').textContent = 'الناشرون';
    el('pub-count').textContent = list.length ? S.ar(list.length) + ' ناشرًا' : '';
    el('pub-empty').hidden = list.length > 0;
    el('pub-empty').textContent = 'لا ناشر مسجّل على الرفّ بعد.';
    el('pub-grid').innerHTML = list.map(function (p) {
      return '<li class="pub-card"><a href="publisher.html?p=' + encodeURIComponent(p) + '">' + S.esc(p) + '</a>' +
        '<span class="rate-count">' + S.ar(counts[p]) + (counts[p] === 1 ? ' رواية' : ' روايات') + '</span></li>';
    }).join('');
  }

  async function renderPublisher() {
    document.title = pub + ' — كتب الناشر على رفّ القراء';
    el('pub-title').textContent = pub;
    el('pub-heading').textContent = 'كتب ' + pub;
    el('pub-lede').textContent = 'كل ما على الرفّ من كتب هذا الناشر.';
    var rows = await allRows('novel_public?select=' + FIELDS + '&publisher=eq.' + encodeURIComponent(pub) + '&order=sort_order.asc,title.asc');
    el('pub-count').textContent = rows.length ? S.ar(rows.length) + (rows.length === 1 ? ' رواية' : ' روايات') : '';
    el('pub-empty').hidden = rows.length > 0;
    el('pub-grid').innerHTML = rows.map(card).join('');
    S.coverFallbacks(el('pub-grid'));
    if (rows.length) {
      var tag = document.getElementById('ld-pub');
      if (!tag) { tag = document.createElement('script'); tag.type = 'application/ld+json'; tag.id = 'ld-pub'; document.head.appendChild(tag); }
      tag.textContent = JSON.stringify({
        '@context': 'https://schema.org', '@type': 'CollectionPage',
        name: 'كتب ' + pub + ' على رفّ القراء',
        url: 'https://hany-elframawy.github.io/publisher.html?p=' + encodeURIComponent(pub),
        inLanguage: 'ar',
        mainEntity: { '@type': 'Organization', name: pub },
        hasPart: rows.slice(0, 100).map(function (n) {
          return { '@type': 'Book', name: n.title, author: { '@type': 'Person', name: n.author }, url: 'https://hany-elframawy.github.io/reviews.html?novel=' + encodeURIComponent(n.slug) };
        })
      });
    }
  }

  (async function () {
    try {
      if (pub) { await renderPublisher(); return; }
      var rows = await allRows('novel_public?select=publisher&publisher=not.is.null');
      renderIndex(rows);
    } catch (e) {
      var box = el('pub-empty');
      if (box) {
        box.hidden = false;
        box.textContent = 'تعذّر تحميل بيانات الناشر الآن.';
      }
    }
  })();
})();
