/* الصفحة الرئيسية: صفّ مختارات الدار، والبحث في الكتالوج. */
(function () {
  var S = window.Shelf;
  if (!S) return;

  function card(n) {
    var slug = n.slug || '';
    var href = 'reviews.html?novel=' + encodeURIComponent(slug);
    var cover = n.cover_url
      ? '<img src="' + S.esc(n.cover_url) + '" alt="غلاف ' + S.esc(n.title) + '" loading="lazy">'
      : '<img src="egyptos-mark.png" alt="" width="26" height="26" loading="lazy">' +
        '<span class="ph-t">' + S.esc(n.title) + '</span>';
    var cls = n.cover_url ? 'bcover' : 'bcover is-ph';
    var meta = S.esc(n.author || '');
    if (n.title_en) meta += ' · ' + S.esc(n.title_en);
    var stars = n.review_count > 0
      ? '<p class="bstars">' + S.stars(n.avg_rating) + ' <span style="color:var(--muted)">(' + S.ar(n.review_count) + ')</span></p>'
      : '<p class="bslug">لا مراجعات بعد</p>';
    return '<li class="bcard">' +
      '<a class="' + cls + '" href="' + href + '" aria-label="' + S.esc(n.title) + '">' + cover + '</a>' +
      '<h3 class="btitle"><a href="' + href + '" style="border:0">' + S.esc(n.title) + '</a></h3>' +
      '<p class="bmeta">' + meta + '</p>' + stars +
      '</li>';
  }

  /* ---------- مختارات الدار ---------- */
  var row = document.getElementById('curated-row');
  if (row) {
    S.get('novel_ratings?select=slug,title,title_en,author,cover_url,review_count,avg_rating' +
          '&origin=eq.curated&is_author=eq.false&has_cover=is.true' +
          '&order=sort_order.asc&limit=8')
      .then(function (rows) {
        if (!rows || !rows.length) { document.getElementById('curated').hidden = true; return; }
        row.innerHTML = rows.map(card).join('');
        S.coverFallbacks(row);
      })
      .catch(function () {
        var sec = document.getElementById('curated');
        if (sec) sec.hidden = true;
      });
  }

  /* ---------- البحث ---------- */
  var form = document.getElementById('search-form');
  var input = document.getElementById('q');
  var box = document.getElementById('results');
  if (!form || !input || !box) return;

  var seq = 0, timer = null;

  function render(rows, q) {
    if (!rows || !rows.length) {
      box.innerHTML = '<p class="results-empty">لا رواية بهذا الاسم في الكتالوج. جرّب اسم المؤلف، أو افتح الرفّ كاملًا.</p>' +
        '<p class="results-empty"><a href="reviews.html">الرفّ كامل</a></p>';
      box.hidden = false;
      return;
    }
    box.innerHTML = '<div class="results-head"><h2>نتائج «' + S.esc(q) + '»</h2>' +
      '<button type="button" id="results-clear">إغلاق</button></div>' +
      '<ul class="brow">' + rows.map(card).join('') + '</ul>' +
      '<p class="search-note"><a href="reviews.html">افتح الرفّ كاملًا للبحث في كل الروايات</a></p>';
    box.hidden = false;
    S.coverFallbacks(box);
    var clear = document.getElementById('results-clear');
    if (clear) clear.addEventListener('click', function () { box.hidden = true; input.value = ''; });
  }

  async function run(q) {
    var mine = ++seq;
    try {
      var rows = await S.rpc('search_novels', { p_q: q, p_limit: 8 });
      if (mine !== seq) return;
      render(rows, q);
    } catch (e) {
      if (mine !== seq) return;
      box.innerHTML = '<p class="results-empty">تعذّر البحث الآن. <a href="reviews.html">افتح الرفّ كاملًا</a></p>';
      box.hidden = false;
    }
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var q = input.value.trim();
    if (q.length < 2) { box.hidden = true; return; }
    run(q);
  });

  input.addEventListener('input', function () {
    var q = this.value.trim();
    clearTimeout(timer);
    if (q.length < 2) { box.hidden = true; return; }
    timer = setTimeout(function () { run(q); }, 320);
  });

  if (input.value.trim().length >= 2) run(input.value.trim());
})();
