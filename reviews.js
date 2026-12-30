/* رفّ القراء — الصفحة والكتالوج ونموذج المراجعة */
(function () {
  var S = window.Shelf;
  var novels = [];
  var selected = null;
  var rating = 0;
  var params = new URLSearchParams(location.search);
  var currentSlug = params.get('novel');

  var el = function (id) { return document.getElementById(id); };

  var FIELDS = 'novel_id,slug,title,title_en,author,cover_url,source_url,isbn,publisher,pub_date,format,buy_url,blurb,is_author,origin,sort_order,review_count,avg_rating,forthcoming,forthcoming_note,has_cover';

  var bySlug = {};
  function remember(n) {
    if (!n || !n.slug) return n;
    var known = bySlug[n.slug];
    if (!known) { bySlug[n.slug] = n; novels.push(n); return n; }
    for (var k in n) known[k] = n[k];
    return known;
  }

  /* رفّ المراجعات: الروايات التي لها مراجعات فقط */
  async function loadIndex() {
    var rows = await S.get('novel_ratings?select=' + FIELDS +
      '&review_count=gt.0&order=review_count.desc,avg_rating.desc&limit=300');
    rows.forEach(remember);
  }

  /* صفوف المقدمة: كتبه، ثم الروايات التي لها أغلفة */
  var leadCount = 0;

  async function loadAuthorRow() {
    var rows = await S.get('novel_ratings?select=' + FIELDS +
      '&is_author=eq.true&order=sort_order.asc&limit=12');
    rows.forEach(remember);
    leadCount += rows.length;
    el('grid-author').innerHTML = rows.map(card).join('');
    el('row-author').hidden = !rows.length;
    S.coverFallbacks(el('grid-author'));
  }

  async function loadCuratedRow() {
    var rows = await S.get('novel_ratings?select=' + FIELDS +
      '&origin=eq.curated&is_author=eq.false&order=sort_order.asc&limit=40');
    rows.forEach(remember);
    leadCount += rows.length;
    el('grid-covers').innerHTML = rows.map(card).join('');
    el('row-covers').hidden = !rows.length;
    S.coverFallbacks(el('grid-covers'));
  }

  /* الكتالوج: صفحات، والأغلفة الحقيقية أولًا */
  var CAT_PAGE = 24, catOffset = 0, catTotal = null, catLoading = false;
  async function loadCatalogue(reset) {
    if (catLoading) return;
    catLoading = true;
    if (reset) { catOffset = 0; catTotal = null; el('cat-grid').innerHTML = ''; }
    try {
      var page = await S.getPage('novel_ratings?select=' + FIELDS +
        '&origin=eq.catalogue&order=has_cover.desc,title.asc&limit=' + CAT_PAGE + '&offset=' + catOffset);
      if (page.total != null) catTotal = page.total;
      catOffset += page.rows.length;
      page.rows.forEach(remember);
      el('cat-grid').insertAdjacentHTML('beforeend', page.rows.map(card).join(''));
      S.coverFallbacks(el('cat-grid'));
      el('cat-count').textContent = S.ar((catTotal != null ? catTotal : catOffset) + leadCount) + ' رواية في الكتالوج';
      var more = el('cat-more');
      if (more) more.hidden = !page.rows.length || (catTotal != null && catOffset >= catTotal);
    } finally { catLoading = false; }
  }


  /* ---------- JSON-LD ---------- */
  var BASE = 'https://hany-elframawy.github.io/';
  var PAGE = BASE + 'reviews.html';

  function setJsonLd(id, obj) {
    var tag = document.getElementById(id);
    if (!tag) {
      tag = document.createElement('script');
      tag.type = 'application/ld+json';
      tag.id = id;
      document.head.appendChild(tag);
    }
    tag.textContent = JSON.stringify(obj);
  }

  function authorNode(n) {
    /* مرجع الكاتب يحمل اسمه أيضًا: صفحة الرواية لا تحتوي عقدة الشخص،
       فمرجع عارٍ يجعل الكتاب بلا مؤلف في نظر الزاحف */
    return n.is_author
      ? { '@type': 'Person', '@id': BASE + '#person', name: 'هاني الفرماوي' }
      : { '@type': 'Person', name: n.author };
  }

  function bookNode(n) {
    var b = {
      '@type': 'Book',
      '@id': PAGE + '?novel=' + encodeURIComponent(n.slug) + '#book',
      name: n.title,
      author: authorNode(n),
      url: PAGE + '?novel=' + encodeURIComponent(n.slug),
      inLanguage: 'ar'
    };
    if (n.cover_url) b.image = n.cover_url;
    if (n.isbn) b.isbn = n.isbn;
    if (n.publisher) b.publisher = { '@type': 'Organization', name: n.publisher };
    return b;
  }

  function breadcrumbs(items) {
    return {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: items.map(function (it, i) {
        return { '@type': 'ListItem', position: i + 1, name: it.name, item: it.url };
      })
    };
  }

  function revCount(n) {
    if (n === 1) return 'مراجعة واحدة';
    if (n === 2) return 'مراجعتان';
    if (n >= 3 && n <= 10) return S.ar(n) + ' مراجعات';
    return S.ar(n) + ' مراجعة';
  }

  function scoreLine(n) {
    if (n.forthcoming) {
      return '<span class="badge warn"><span class="dot"></span>لم تصدر بعد</span>' +
        '<span class="rate-count">' + S.esc(n.forthcoming_note || 'قادمة قريبًا') + ' — التقييم يفتح عند صدورها</span>';
    }
    if (!n.review_count) {
      return '<span class="none">لا مراجعات بعد — كن أول من يكتب مراجعة لهذه الرواية</span>';
    }
    return S.stars(Number(n.avg_rating), true) +
      '<span class="rate-avg">' + S.arDec(Number(n.avg_rating)) + '</span>' +
      '<span class="rate-count">من ٥ · ' + revCount(n.review_count) + '</span>';
  }

  function card(n) {
    var href = 'reviews.html?novel=' + encodeURIComponent(n.slug);
    var rating = n.forthcoming
      ? '<span class="badge warn"><span class="dot"></span>قادمة</span><span class="rate-count">' + S.esc(n.forthcoming_note || '') + '</span>'
      : n.review_count
      ? S.stars(Number(n.avg_rating)) + '<span>' + S.arDec(Number(n.avg_rating)) + '</span><span class="rate-count">· ' + S.ar(n.review_count) + ' مراجعة</span>'
      : '<span class="none">لا مراجعات بعد</span>';
    return '<li class="shelf-card">' +
      '<a href="' + href + '">' + S.cover(n.cover_url, n.title, n.author) + '</a>' +
      '<a href="' + href + '" style="border:0"><p class="t">' + S.esc(n.title) + '</p></a>' +
      '<p class="a">' + S.esc(n.author) + '</p>' +
      '<div class="r">' + rating + '</div>' +
      '</li>';
  }

  function renderIndex() {
    var withReviews = novels.filter(function (n) { return n.review_count > 0; })
      .sort(function (a, b) { return b.review_count - a.review_count || Number(b.avg_rating) - Number(a.avg_rating); });
    el('index-grid').innerHTML = withReviews.map(card).join('');
    el('index-empty').hidden = withReviews.length > 0;
    el('index-count').textContent = withReviews.length
      ? S.ar(withReviews.length) + ' رواية · ' + revCount(novels.reduce(function (s, n) { return s + n.review_count; }, 0))
      : '';
    S.coverFallbacks(el('index-grid'));

    if (!currentSlug) {
      if (withReviews.length) {
        setJsonLd('ld-list', {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: 'روايات لها مراجعات على رفّ القراء',
          numberOfItems: withReviews.length,
          itemListOrder: 'https://schema.org/ItemListOrderDescending',
          itemListElement: withReviews.map(function (n, i) {
            return {
              '@type': 'ListItem',
              position: i + 1,
              item: bookNode(n)
            };
          })
        });
      }
      setJsonLd('ld-crumbs', breadcrumbs([
        { name: 'الرئيسية', url: BASE },
        { name: 'رفّ القراء', url: PAGE }
      ]));
    }
  }

  async function renderCatalogue() {
    await loadCatalogue(true);
  }

  function renderReviews(list) {
    var box = el('novel-reviews');
    if (!list.length) {
      box.innerHTML = '<p class="empty-note">لا مراجعات بعد. كن أول من يكتب مراجعة لهذه الرواية.</p>';
      el('novel-reviews-count').textContent = '';
      return;
    }
    el('novel-reviews-count').textContent = revCount(list.length);
    box.innerHTML = '<ul class="review-list">' + list.map(function (r) {
      return '<li class="review">' +
        '<div class="review-head">' +
          '<span class="review-name">' + S.esc(r.reader_name) + '</span>' +
          S.stars(r.rating) +
          '<span class="review-date">' + S.fmtDate(r.created_at) + '</span>' +
        '</div>' +
        '<p>' + S.esc(r.body).replace(/\n/g, '<br>') + '</p>' +
        '</li>';
    }).join('') + '</ul>';
  }

  async function showNovel(slug) {
    var n = bySlug[slug];
    if (!n) {
      try {
        var found = await S.get('novel_ratings?select=' + FIELDS + '&slug=eq.' +
          encodeURIComponent(slug) + '&limit=1');
        if (found.length) n = remember(found[0]);
      } catch (e) { /* تبقى الصفحة على حال «غير موجودة» */ }
    }
    el('index').hidden = true;
    el('catalogue').hidden = true;
    var sec = el('novel');
    sec.hidden = false;
    if (!n) {
      el('novel-title').textContent = 'الرواية غير موجودة في الكتالوج';
      el('novel-cover').innerHTML = '';
      el('novel-author').textContent = '';
      el('novel-score').innerHTML = '<a href="reviews.html">عد إلى كل الروايات</a>';
      return;
    }
    document.title = n.title + ' — ' + n.author + ' | رفّ القراء';
    /* بيانات الكتاب المنظّمة تُكتب الآن، قبل أي طلب آخر، حتى يراها الزاحف */
    setJsonLd('ld-book', { '@context': 'https://schema.org', '@graph': [bookNode(n)] });
    setJsonLd('ld-crumbs', breadcrumbs([
      { name: 'الرئيسية', url: BASE },
      { name: 'رفّ القراء', url: PAGE },
      { name: n.title, url: PAGE + '?novel=' + encodeURIComponent(n.slug) }
    ]));
    el('novel-cover').innerHTML = S.cover(n.cover_url, n.title, n.author);
    el('novel-title').textContent = n.title;
    el('novel-author').textContent = 'رواية ' + n.author + (n.publisher ? ' · ' + n.publisher : '');
    el('novel-score').innerHTML = scoreLine(n);
    if (n.blurb) { el('novel-blurb').hidden = false; el('novel-blurb').textContent = n.blurb; }
    if (n.source_url) { el('novel-source').hidden = false; el('novel-source').href = n.source_url; }
    var addSec = el('add');
    if (addSec) addSec.hidden = !!n.forthcoming;
    var addBtn = el('novel-add-btn');
    if (addBtn) addBtn.hidden = !!n.forthcoming;
    S.coverFallbacks(sec);
    selectNovel(n, true);
    var list = await S.get('reviews_public?select=reader_name,rating,body,created_at&novel_slug=eq.' +
      encodeURIComponent(slug) + '&order=created_at.desc&limit=100');
    renderReviews(list);
    loadNovelQuotes(slug);

    /* التقييم يُقرأ من صف الرواية نفسه، وهو نفس الرقم المعروض على الصفحة،
       ولا يُحسب هنا من قائمة المراجعات لأن القائمة محدودة بـ100 والرقم لا.
       ولا يظهر شيء إذا لم تكن هناك مراجعة منشورة واحدة. */
    var book = bookNode(n);
    var rc = Number(n.review_count) || 0;
    var avg = (n.avg_rating === null || n.avg_rating === undefined) ? null : Number(n.avg_rating);
    if (rc > 0 && avg !== null && !n.forthcoming) {
      book.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: avg,
        reviewCount: rc,
        bestRating: 5,
        worstRating: 1
      };
      /* فقط المراجعات المعروضة فعلًا على الصفحة، واثنتان بالحد الأقصى */
      var shown = (list || []).filter(function (r) { return r && r.body; }).slice(0, 2);
      if (shown.length) {
        book.review = shown.map(function (r) {
          return {
            '@type': 'Review',
            author: { '@type': 'Person', name: r.reader_name },
            reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
            reviewBody: r.body,
            datePublished: String(r.created_at).slice(0, 10)
          };
        });
      }
    }
    setJsonLd('ld-book', { '@context': 'https://schema.org', '@graph': [book] });
    setJsonLd('ld-crumbs', breadcrumbs([
      { name: 'الرئيسية', url: BASE },
      { name: 'رفّ القراء', url: PAGE },
      { name: n.title, url: PAGE + '?novel=' + encodeURIComponent(n.slug) }
    ]));
  }


  async function loadNovelQuotes(slug) {
    var box = el('novel-quotes'), grid = el('novel-quotes-grid');
    try {
      var rows = await S.get('quotes_public?select=*&novel_slug=eq.' +
        encodeURIComponent(slug) + '&order=sort_order.asc&limit=40');
      if (!rows.length) { box.hidden = true; return; }
      box.hidden = false;
      el('novel-quotes-count').textContent = S.ar(rows.length) + (rows.length === 1 ? ' اقتباس' : ' اقتباسات');
      grid.innerHTML = rows.map(function (q) {
        return '<figure class="qcard">' +
          '<blockquote dir="auto">' + S.esc(q.text) + '</blockquote>' +
          '<figcaption>من «' + S.esc(q.source_label || '') + '»</figcaption>' +
          '</figure>';
      }).join('');
    } catch (e) {
      box.hidden = true;
    }
  }

  /* ---------- اختيار الرواية ---------- */
  function selectNovel(n, silent) {
    selected = n;
    el('f-novel').value = n.title;
    el('picked').hidden = false;
    el('picked-thumb').innerHTML = n.cover_url
      ? '<img src="' + S.esc(n.cover_url) + '" alt="">'
      : '';
    el('picked-title').textContent = n.title;
    el('picked-author').textContent = n.author;
    closeList();
    if (!silent) el('f-body').focus();
  }

  function clearSelection() {
    selected = null;
    el('picked').hidden = true;
    el('f-novel').value = '';
    el('f-novel').focus();
  }

  /* ---------- الإكمال التلقائي ---------- */
  var list = el('ac-list');
  var active = -1;
  var matches = [];

  function closeList() { list.hidden = true; el('f-novel').setAttribute('aria-expanded', 'false'); active = -1; }

  function localSearch(q) {
    var nq = S.norm(q);
    if (!nq) return [];
    var tokens = nq.split(' ');
    return novels.filter(function (n) { return !n.forthcoming; }).map(function (n) {
      var hay = S.norm(n.title + ' ' + (n.title_en || '') + ' ' + n.author);
      var hit = tokens.every(function (t) { return hay.indexOf(t) > -1; });
      if (!hit) return null;
      var titleN = S.norm(n.title);
      var score = 0;
      if (titleN.indexOf(nq) === 0) score += 6;
      else if (titleN.indexOf(nq) > -1) score += 4;
      else if (hay.indexOf(nq) > -1) score += 2;
      if (n.review_count > 0) score += 1;
      return { n: n, score: score };
    }).filter(Boolean)
      .sort(function (a, b) { return b.score - a.score || a.n.title.localeCompare(b.n.title, 'ar'); })
      .slice(0, 7)
      .map(function (x) { return x.n; });
  }

  function renderList() {
    if (!matches.length) {
      list.innerHTML = '<li class="ac-empty">لا رواية بهذا الاسم في الكتالوج بعد.</li>';
      list.hidden = false;
      el('f-novel').setAttribute('aria-expanded', 'true');
      return;
    }
    list.innerHTML = matches.map(function (n, i) {
      return '<li class="ac-item" role="option" id="ac-' + i + '" aria-selected="' + (i === active) + '" data-i="' + i + '">' +
        '<span class="thumb">' + (n.cover_url
          ? '<img src="' + S.esc(n.cover_url) + '" alt="">'
          : '<span class="thumb-ph" aria-hidden="true">' + S.esc((n.title || '').trim().charAt(0)) + '</span>') + '</span>' +
        '<span class="meta"><span class="tt">' + S.esc(n.title) + '</span><br><span class="aa">' + S.esc(n.author) + '</span></span>' +
        '</li>';
    }).join('');
    list.hidden = false;
    el('f-novel').setAttribute('aria-expanded', 'true');
    S.coverFallbacks(list);
  }

  var searchSeq = 0, searchTimer = null;

  async function runSearch(q) {
    var seq = ++searchSeq;
    var res = null;
    try {
      res = await S.rpc('search_novels', { p_q: q, p_limit: 7 });
    } catch (e) { res = null; }
    if (seq !== searchSeq) return;
    if (!res) res = localSearch(q);
    matches = res;
    active = matches.length ? 0 : -1;
    renderList();
  }

  el('f-novel').addEventListener('input', function () {
    var q = this.value;
    if (selected && S.norm(q) !== S.norm(selected.title)) { selected = null; el('picked').hidden = true; }
    clearTimeout(searchTimer);
    if (!q.trim()) { matches = []; closeList(); return; }
    searchTimer = setTimeout(function () { runSearch(q); }, 140);
  });

  el('f-novel').addEventListener('keydown', function (e) {
    if (list.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(active + 1, matches.length - 1); renderList(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(active - 1, 0); renderList(); }
    else if (e.key === 'Enter') {
      if (active > -1 && matches[active]) { e.preventDefault(); selectNovel(matches[active]); }
    } else if (e.key === 'Escape') { closeList(); }
  });

  list.addEventListener('click', function (e) {
    var li = e.target.closest('.ac-item');
    if (!li) return;
    var n = matches[+li.getAttribute('data-i')];
    if (n) selectNovel(n);
  });

  document.addEventListener('click', function (e) {
    if (!e.target.closest('.ac')) closeList();
  });

  el('picked-clear').addEventListener('click', clearSelection);

  /* ---------- النجوم ---------- */
  var rateLabels = { 1: 'نجمة واحدة', 2: 'نجمتان', 3: 'ثلاث نجوم', 4: 'أربع نجوم', 5: 'خمس نجوم' };
  document.querySelectorAll('input[name=rating]').forEach(function (input) {
    input.addEventListener('change', function () {
      rating = +this.value;
      el('rate-value').textContent = rateLabels[rating] || '';
    });
  });

  /* ---------- الإرسال ---------- */
  function showMsg(kind, text, html) {
    var ok = el('msg-ok'), err = el('msg-err');
    ok.hidden = err.hidden = true;
    var box = kind === 'ok' ? ok : err;
    if (html) box.innerHTML = text; else box.textContent = text;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  el('review-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var body = el('f-body').value.trim();
    var name = el('f-name').value.trim();
    var email = el('f-email').value.trim();
    var hp = el('f-website').value;

    if (!selected) return showMsg('err', 'اختر الرواية أولًا من قائمة العناوين.');
    if (!rating) return showMsg('err', 'اختر تقييمك من خمس نجوم.');
    if (body.length < 3) return showMsg('err', 'اكتب مراجعتك أولًا (٣ أحرف على الأقل).');
    if (name.length < 2) return showMsg('err', 'اكتب اسمك.');
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return showMsg('err', 'اكتب بريدًا إلكترونيًا صحيحًا.');

    var btn = el('submit-btn');
    btn.disabled = true;
    btn.textContent = 'جارٍ الإرسال…';
    try {
      await S.rpc('submit_review', {
        p_novel_id: selected.novel_id, p_rating: rating, p_body: body,
        p_name: name, p_email: email, p_honeypot: hp
      });
      showMsg('ok', 'وصلت مراجعتك إلى إدارة الموقع، وستظهر على صفحة الرواية بعد مراجعتها. شكرًا لك.', true);
      el('review-form').reset();
      el('picked').hidden = true;
      el('rate-value').textContent = '';
      selected = null; rating = 0;
      novels = []; bySlug = {};
      await loadIndex();
      renderIndex(); renderCatalogue();
      if (currentSlug) showNovel(currentSlug);
    } catch (err) {
      showMsg('err', err.message || 'تعذّر إرسال المراجعة. حاول مرة أخرى.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'أرسل مراجعتي';
    }
  });

  var moreBtn = el('cat-more');
  if (moreBtn) moreBtn.addEventListener('click', function () { loadCatalogue(false); });

  /* ---------- بدء ---------- */
  (async function init() {
    try {
      /* صفحة رواية: اجلب سجلها واكتب بياناتها المنظّمة أولًا، قبل أي عمل آخر،
         حتى يراها الزاحف في أول لحظة ممكنة */
      if (currentSlug) await showNovel(currentSlug);
      await loadIndex();
      renderIndex();
      await Promise.all([loadAuthorRow(), loadCuratedRow()]);
      renderCatalogue();
    } catch (err) {
      el('index-empty').hidden = false;
      el('index-empty').textContent = 'تعذّر تحميل الرفّ الآن: ' + err.message;
    }
  })();
})();
