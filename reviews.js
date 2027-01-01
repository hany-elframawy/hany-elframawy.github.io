/* رفّ القراء — الصفحة والكتالوج ونموذج المراجعة */
(function () {
  var S = window.Shelf;
  var novels = [];
  var selected = null;
  var rating = 0;
  var params = new URLSearchParams(location.search);
  var currentSlug = params.get('novel');
  /* الكتالوج على صفحات: ١٠ في الصفحة، والصفحة في الرابط فتفضل بعد الريفريش. */
  var PER_PAGE = 24;
  var catPage = (function () { var p = parseInt(params.get('page') || '1', 10); return isNaN(p) || p < 1 ? 1 : p; })();
  var shown = PER_PAGE * catPage;

  var el = function (id) { return document.getElementById(id); };

  var FIELDS = 'novel_id,slug,title,title_en,author,author_latin,translator,cover_url,source_url,isbn,publisher,pub_date,format,buy_url,blurb,is_author,origin,sort_order,review_count,avg_rating,forthcoming,forthcoming_note';

  /* صورة تُعرض فعلًا: أغلفة أبجد لا تُسحب من CDN شركة أخرى، فلا تُستخدم في الواجهة ولا في البيانات المهيكلة. */
  function shownCover(n) {
    var u = n && n.cover_url;
    return (u && !S.thirdPartyCover(u)) ? u : '';
  }

  var ownerMap = {};

  async function loadNovels() {
    /* الكتالوج أكبر من حدّ PostgREST الافتراضي (1000 صف)، فنقرأه على صفحات. */
    var ORDER = '&order=has_cover.desc,sort_order.asc,title.asc,novel_id.asc';
    var PAGE = 1000, all = [], chunk;
    for (var off = 0; ; off += PAGE) {
      chunk = await S.get('novel_public?select=' + FIELDS + ORDER + '&limit=' + PAGE + '&offset=' + off);
      all = all.concat(chunk);
      if (chunk.length < PAGE) break;
    }
    novels = all;
    try {
      var own = await S.get('novels?select=slug,owner_id&owner_id=not.is.null');
      ownerMap = {};
      (own || []).forEach(function (r) { ownerMap[r.slug] = r.owner_id; });
    } catch (e) { ownerMap = {}; }
    /* الأغلفة التي يعرضها الموقع فعلًا أولًا: أغلفة أبجد لا تُسحب من CDN شركة أخرى،
       فما يظهر منها على الصفحة غلاف بديل، ولا يصح أن تتصدّر الشبكة. */
    var shown = [], rest = [];
    novels.forEach(function (n) {
      if (n.cover_url && !S.thirdPartyCover(n.cover_url)) shown.push(n); else rest.push(n);
    });
    novels = shown.concat(rest);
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
    return n.is_author ? { '@id': BASE + '#person' } : { '@type': 'Person', name: n.author };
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
    var cu = shownCover(n);
    if (cu) b.image = cu;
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

  /* سطر المترجم والمؤلف الأصلي والناشر: الناشر لينك لصفحته. */
  function cardMeta(n) {
    var out = '';
    if (n.translator) out += '<p class="tr">ترجمة: ' + S.esc(n.translator) + '</p>';
    if (n.author_latin && S.norm(n.author_latin) !== S.norm(n.author)) out += '<p class="lat" dir="ltr">' + S.esc(n.author_latin) + '</p>';
    if (n.publisher) out += '<p class="pub"><a href="publisher.html?p=' + encodeURIComponent(n.publisher) + '">' + S.esc(n.publisher) + '</a></p>';
    return out;
  }

  function card(n) {
    var href = 'reviews.html?novel=' + encodeURIComponent(n.slug);
    var rating = n.forthcoming
      ? '<span class="badge warn"><span class="dot"></span>قادمة</span><span class="rate-count">' + S.esc(n.forthcoming_note || '') + '</span>'
      : n.review_count
      ? S.stars(Number(n.avg_rating)) + '<span>' + S.arDec(Number(n.avg_rating)) + '</span><span class="rate-count">· ' + S.ar(n.review_count) + ' مراجعة</span>'
      : '<span class="none">لا مراجعات بعد</span>';
    return '<li class="shelf-card">' +
      '<a href="' + href + '">' + S.cover(n.cover_url, n.title) + '</a>' +
      '<a href="' + href + '" style="border:0"><p class="t">' + S.esc(n.title) + '</p></a>' +
      '<p class="a">' + (ownerMap[n.slug]
        ? '<span class="role-person" data-user="' + S.esc(ownerMap[n.slug]) + '" data-size="26"><span class="role-mark"></span><span class="role-person-txt"><span>' + S.esc(n.author) + '</span><span class="role-score" hidden></span></span></span>'
        : S.esc(n.author)) + '</p>' +
      cardMeta(n) +
      '<div class="r">' + rating + '</div>' +
      '</li>';
  }

  function renderIndex() {
    var withReviews = novels.filter(function (n) { return n.review_count > 0; })
      .sort(function (a, b) { return b.review_count - a.review_count || Number(b.avg_rating) - Number(a.avg_rating); });
    el('index-grid').innerHTML = withReviews.map(card).join('');
    if (window.SiteRole) window.SiteRole.paint(el('index-grid'));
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

  function catPages() { return Math.max(1, Math.ceil(novels.length / PER_PAGE)); }

  function renderCatalogue() {
    var ca = el('cat-all');
    if (ca) ca.hidden = true;
    if (shown > novels.length) shown = novels.length;
    if (shown < PER_PAGE) shown = Math.min(PER_PAGE, novels.length);
    el('cat-grid').innerHTML = novels.slice(0, shown).map(card).join('');
    if (window.SiteRole) window.SiteRole.paint(el('cat-grid'));
    el('cat-count').textContent = S.ar(novels.length) + ' رواية';
    var pager = el('cat-pager');
    if (pager) pager.hidden = true;
    var more = el('cat-more');
    if (!more) {
      more = document.createElement('button');
      more.type = 'button';
      more.className = 'btn ghost';
      more.id = 'cat-more';
      more.style.margin = '22px auto 0';
      more.style.display = 'block';
      more.addEventListener('click', function () {
        shown = Math.min(shown + PER_PAGE, novels.length);
        renderCatalogue();
      });
      var grid = el('cat-grid');
      grid.parentNode.insertBefore(more, grid.nextSibling);
    }
    var left = novels.length - shown;
    more.hidden = left <= 0;
    more.textContent = left > 0 ? ('حمّل المزيد — ' + S.ar(Math.min(PER_PAGE, left)) + ' من ' + S.ar(left) + ' رواية متبقية') : '';
    S.coverFallbacks(el('cat-grid'));
  }

  function goCatPage(n) {
    catPage = Math.min(Math.max(1, n), catPages());
    var u = new URL(location.href);
    if (catPage === 1) u.searchParams.delete('page'); else u.searchParams.set('page', catPage);
    history.replaceState(null, '', u.toString());
    renderCatalogue();
    var sec = el('catalogue');
    if (sec && sec.scrollIntoView) sec.scrollIntoView({ block: 'start' });
  }

  if (el('cat-prev')) el('cat-prev').addEventListener('click', function () { goCatPage(catPage - 1); });
  if (el('cat-next')) el('cat-next').addEventListener('click', function () { goCatPage(catPage + 1); });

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
          (r.user_id
            ? '<span class="role-person" data-user="' + S.esc(r.user_id) + '">' +
                '<span class="role-mark"></span>' +
                '<span class="role-person-txt">' +
                  '<span class="review-name">' + S.esc(r.reader_name) + '</span>' +
                  '<span class="role-score" hidden></span>' +
                '</span>' +
              '</span>'
            : '<span class="review-name">' + S.esc(r.reader_name) + '</span>') +
          S.stars(r.rating) +
          '<span class="review-date">' + S.fmtDate(r.created_at) + '</span>' +
        '</div>' +
        '<p>' + S.esc(r.body).replace(/\n/g, '<br>') + '</p>' +
        '</li>';
    }).join('') + '</ul>';
    if (window.SiteRole) window.SiteRole.paint(box);
  }


  /* الرابط الخارجي يُسمّى بما هو عليه: صفحة الكتاب على الموقع الآخر، لا شراء */
  function sourceLabel(url) {
    var host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch (e) { host = ''; }
    if (/abjjad\.com$/i.test(host)) return 'صفحة الكتاب على أبجد';
    if (/goodreads\.com$/i.test(host)) return 'صفحة الكتاب على جودريدز';
    if (/payhip\.com$/i.test(host)) return 'صفحة الشراء على Payhip';
    if (/amazon\./i.test(host)) return 'صفحة الكتاب على أمازون';
    if (/smashwords\.com$/i.test(host)) return 'صفحة الكتاب على Smashwords';
    return host ? ('صفحة الكتاب على ' + host) : 'صفحة الكتاب';
  }


  /* يحدّث وسم <meta> أو <link> في الهيد، ويضيفه لو مش موجود. */
  function setMeta(key, value, attr) {
    var a = attr || 'name';
    var sel = 'meta[' + a + '="' + key + '"]';
    var node = key === 'canonical' ? document.querySelector('link[rel="canonical"]') : document.querySelector(sel);
    if (!node) {
      if (key === 'canonical') {
        node = document.createElement('link');
        node.rel = 'canonical';
      } else {
        node = document.createElement('meta');
        node.setAttribute(a, key);
      }
      document.head.appendChild(node);
    }
    if (key === 'canonical') node.href = value; else node.setAttribute('content', value);
  }

  async function showNovel(slug) {
    var n = novels.filter(function (x) { return x.slug === slug; })[0];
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
    document.title = n.title + (n.author ? ' — ' + n.author : '') + ' | رفّ القراء';
    /* كل رواية ليها صفحتها الثابتة: الكانونيكال بيشاور عليها، والوصف والصور بيتبعوها. */
    var pageUrl = BASE + 'reviews/' + encodeURIComponent(n.slug) + '.html';
    var desc = (n.blurb || ('رواية ' + n.title + (n.author ? ' لـ' + n.author : '') + ' على رفّ القراء: اقرأ عنها، قيّمها بالنجوم، وشارك رأيك.')).slice(0, 155);
    setMeta('canonical', pageUrl);
    setMeta('description', desc);
    setMeta('og:title', document.title, 'property');
    setMeta('og:description', desc, 'property');
    setMeta('og:url', pageUrl, 'property');
    setMeta('og:image', n.cover_url || (BASE + 'share-home.jpg'), 'property');
    setMeta('twitter:title', document.title);
    setMeta('twitter:description', desc);
    setMeta('twitter:image', n.cover_url || (BASE + 'share-home.jpg'));
    el('novel-cover').innerHTML = S.cover(n.cover_url, n.title);
    el('novel-title').textContent = n.title;
    var by = 'رواية ' + S.esc(n.author);
    if (n.author_latin && S.norm(n.author_latin) !== S.norm(n.author)) by += ' · <span class="lat" dir="ltr">' + S.esc(n.author_latin) + '</span>';
    if (n.translator) by += ' · ترجمة ' + S.esc(n.translator);
    if (n.publisher) by += ' · <a href="publisher.html?p=' + encodeURIComponent(n.publisher) + '">' + S.esc(n.publisher) + '</a>';
    el('novel-author').innerHTML = by;
    el('novel-score').innerHTML = scoreLine(n);
    if (n.blurb) { el('novel-blurb').hidden = false; el('novel-blurb').textContent = n.blurb; }
    if (n.source_url) {
      var a = el('novel-source');
      a.hidden = false;
      a.href = n.source_url;
      a.textContent = sourceLabel(n.source_url);
    }
    var addSec = el('add');
    if (addSec) addSec.hidden = !!n.forthcoming;
    var addBtn = el('novel-add-btn');
    if (addBtn) addBtn.hidden = !!n.forthcoming;
    S.coverFallbacks(sec);
    selectNovel(n, true);
    var list = await S.get('reviews_public?select=reader_name,rating,body,created_at,user_id&novel_slug=eq.' +
      encodeURIComponent(slug) + '&order=created_at.desc&limit=100');
    renderReviews(list);
    loadNovelQuotes(slug);

    var book = bookNode(n);
    /* بيانات المراجعة المهيكلة: المراجعات اللي ليها تقييم حقيقي بس.
       مفيش تقييم من غير مراجعة، ومفيش مراجعة بتظهر لجوجل من غير النجوم اللي صاحبها حطها. */
    var rated = list.filter(function (r) { return r.rating != null && Number(r.rating) > 0; });
    if (rated.length) {
      var sum = rated.reduce(function (a, r) { return a + Number(r.rating); }, 0);
      book.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: Math.round((sum / rated.length) * 100) / 100,
        reviewCount: rated.length,
        bestRating: 5,
        worstRating: 1
      };
      book.review = rated.map(function (r) {
        return {
          '@type': 'Review',
          itemReviewed: { '@type': 'Book', '@id': book['@id'], name: n.title },
          author: { '@type': 'Person', name: r.reader_name },
          reviewRating: { '@type': 'Rating', ratingValue: Number(r.rating), bestRating: 5, worstRating: 1 },
          reviewBody: r.body || undefined,
          datePublished: String(r.created_at).slice(0, 10)
        };
      });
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
    var pu = shownCover(n);
    el('picked-thumb').innerHTML = pu
      ? '<img src="' + S.esc(pu) + '" alt="">'
      : '';
    el('picked-title').textContent = n.title;
    el('picked-author').textContent = n.author;
    closeList();
    if (!silent) el('f-body').focus();
    if (typeof loadMine === 'function') loadMine(n.novel_id);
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

  function closeList() {
    /* بعد ما بوابة الدخول تقفل الصفحة، عناصر النموذج مش موجودة — ما نكسرش الصفحة */
    if (list) list.hidden = true;
    var f = el('f-novel');
    if (f) f.setAttribute('aria-expanded', 'false');
    active = -1;
  }

  function search(q) {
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
        '<span class="thumb">' + (shownCover(n) ? '<img src="' + S.esc(shownCover(n)) + '" alt="">' : '') + '</span>' +
        '<span class="meta"><span class="tt">' + S.esc(n.title) + '</span><br><span class="aa">' + S.esc(n.author) + '</span></span>' +
        '</li>';
    }).join('');
    list.hidden = false;
    el('f-novel').setAttribute('aria-expanded', 'true');
    S.coverFallbacks(list);
  }

  el('f-novel').addEventListener('input', function () {
    var q = this.value;
    if (selected && S.norm(q) !== S.norm(selected.title)) { selected = null; el('picked').hidden = true; }
    matches = search(q);
    active = matches.length ? 0 : -1;
    if (!q.trim()) { closeList(); return; }
    renderList();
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
    if (window.__siteGateLocked) return;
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
    var hp = el('f-website').value;

    if (!signedIn()) return showMsg('err', 'سجّل الدخول الأول لتكتب مراجعتك.');
    if (!selected) return showMsg('err', 'اختر الرواية أولًا من قائمة العناوين.');
    if (!rating) return showMsg('err', 'اختر تقييمك من خمس نجوم.');
    if (body.length < 3) return showMsg('err', 'اكتب مراجعتك أولًا (٣ أحرف على الأقل).');

    var btn = el('submit-btn');
    btn.disabled = true;
    btn.textContent = 'جارٍ النشر…';
    try {
      await S.rpc('submit_review', {
        p_novel_id: selected.novel_id, p_rating: rating, p_body: body,
        p_name: null, p_email: null, p_honeypot: hp
      });
      var link = 'reviews.html?novel=' + encodeURIComponent(selected.slug);
      showMsg('ok', 'وصلت مراجعتك، وتظهر بعد مراجعة الإدارة. <a href="' + link + '">صفحة الرواية</a>', true);
      el('review-form').reset();
      el('picked').hidden = true;
      el('rate-value').textContent = '';
      selected = null; rating = 0;
      await loadNovels();
      renderIndex(); renderCatalogue();
      if (currentSlug) showNovel(currentSlug);
    } catch (err) {
      showMsg('err', err.message || 'تعذّر نشر المراجعة. حاول مرة أخرى.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'انشر مراجعتي';
    }
  });

  /* ---------- الدخول ومراجعة القارئ نفسها ---------- */
  var mine = null;

  function signedIn() {
    try { return !!(window.SiteAuth && window.SiteAuth.signedIn && window.SiteAuth.signedIn()); } catch (e) { return false; }
  }

  function gate() {
    var form = el('review-form');
    var note = el('signin-note');
    if (!signedIn()) {
      if (form) form.hidden = true;
      if (note) note.hidden = false;
      return false;
    }
    if (form) form.hidden = false;
    if (note) note.hidden = true;
    return true;
  }

  function setRating(v) {
    var r = document.querySelector('input[name=rating][value="' + v + '"]');
    if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
  }

  async function loadMine(novelId) {
    mine = null;
    var btn = el('submit-btn');
    if (!signedIn() || !novelId) { if (btn) btn.textContent = 'أرسل مراجعتي'; return; }
    try {
      var st = JSON.parse(localStorage.getItem('sb-yjvwpdsirrdfumobttne-auth-token') || 'null');
      var uid = st && st.user && st.user.id;
      if (!uid) return;
      var rows = await S.get('reviews?select=rating,body,status&novel_id=eq.' + novelId + '&user_id=eq.' + uid + '&limit=1');
      if (rows && rows.length) {
        mine = rows[0];
        setRating(mine.rating);
        el('f-body').value = mine.body;
        if (btn) btn.textContent = 'حدّث مراجعتي';
        showMsg('ok', mine.status === 'published' ? 'مراجعتك منشورة. تعديلها يعيدها للمراجعة.' : 'مراجعتك قيد المراجعة. تعديلها يعيد إرسالها.', true);
      } else if (btn) {
        btn.textContent = 'أرسل مراجعتي';
      }
    } catch (e) {}
  }

  /* لو الداتا ما وصلتش: نعرض القائمة المحفوظة في الصفحة نفسها بدل ما الزائر يشوف مكان فاضي */
  async function renderStaticFallback() {
    var list = document.getElementById('cat-all-list');
    if (!list) return;
    if (!list.children.length) {
      try {
        var r = await fetch('catalogue-list.html', { cache: 'force-cache' });
        if (r.ok) list.innerHTML = (await r.text()).replace(/<script[\s\S]*?<\/script>/gi, '');
      } catch (e) {}
    }
    if (!list.children.length) return;
    var grid = el('cat-grid');
    if (grid) grid.hidden = true;
    var pager = el('cat-pager');
    if (pager) pager.hidden = true;
    var more = el('cat-more');
    if (more) more.hidden = true;
    var all = el('cat-all');
    if (all) all.hidden = false;
    var catalogue = el('catalogue');
    if (catalogue) catalogue.hidden = false;
    var count = el('cat-count');
    if (count && S && S.ar) count.textContent = S.ar(list.children.length) + ' رواية';
  }

  /* ---------- بدء ---------- */
  (async function init() {
    gate();
    try {
      await loadNovels();
      renderIndex();
      renderCatalogue();
      if (currentSlug) await showNovel(currentSlug);
    } catch (err) {
      var empty = el('index-empty');
      if (empty) {
        empty.hidden = false;
        empty.textContent = 'تعذّر تحميل بيانات الرفّ الآن. يعرض الكتالوج القائمة المحفوظة في الصفحة.';
      }
      renderStaticFallback();
    }
  })();
})();
