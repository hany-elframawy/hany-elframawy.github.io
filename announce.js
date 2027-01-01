/* روايتي — إعلان رواية جديدة مع التحقق من رقم ISBN */
(function () {
  var S = window.Shelf;
  var el = function (id) { return document.getElementById(id); };

  var FORMATS = { paperback: 'غلاف ورقي', hardcover: 'غلاف مقوّى', ebook: 'إلكتروني', audiobook: 'كتاب صوتي' };
  var SOURCES = { google_books: 'Google Books', open_library: 'Open Library' };

  /* ---------- خانة التحقق من ISBN ---------- */
  function clean(v) { return (v || '').toUpperCase().replace(/[^0-9X]/g, ''); }

  function isbn10ok(s) {
    if (!/^[0-9]{9}[0-9X]$/.test(s)) return false;
    var sum = 0;
    for (var i = 0; i < 10; i++) {
      var c = s[i];
      sum += (c === 'X' ? 10 : +c) * (10 - i);
    }
    return sum % 11 === 0;
  }

  function isbn13ok(s) {
    if (!/^[0-9]{13}$/.test(s)) return false;
    var sum = 0;
    for (var i = 0; i < 13; i++) sum += +s[i] * (i % 2 ? 3 : 1);
    return sum % 10 === 0;
  }

  function isbnState(raw) {
    var s = clean(raw);
    if (!s) return { state: 'empty', s: s };
    if (s.length === 13) return { state: isbn13ok(s) ? 'ok13' : 'bad13', s: s };
    if (s.length === 10) return { state: isbn10ok(s) ? 'ok10' : 'bad10', s: s };
    return { state: 'partial', s: s };
  }

  el('a-isbn').addEventListener('input', function () {
    var r = isbnState(this.value);
    var hint = el('isbn-hint');
    var map = {
      empty: '',
      partial: 'الرقم حتى الآن ' + S.ar(r.s.length) + ' خانة (' + (r.s.length < 10 ? 'ISBN-10 يحتاج ١٠' : 'ISBN-13 يحتاج ١٣') + ').',
      ok13: '✓ رقم ISBN-13 صحيح، وخانة التحقق سليمة.',
      ok10: '✓ رقم ISBN-10 صحيح، وخانة التحقق سليمة.',
      bad13: '✗ خانة التحقق في رقم ISBN-13 غير صحيحة. راجع الرقم.',
      bad10: '✗ خانة التحقق في رقم ISBN-10 غير صحيحة. راجع الرقم.'
    };
    hint.textContent = map[r.state];
    hint.style.color = (r.state === 'ok13' || r.state === 'ok10') ? '#2f4a2c' : (r.state.indexOf('bad') === 0 ? '#7a3220' : '');
  });


  /* ---------- JSON-LD ---------- */
  var BASE = 'https://hany-elframawy.github.io/';
  var PAGE = BASE + 'announce.html';
  var BOOKFORMAT = {
    paperback: 'https://schema.org/Paperback',
    hardcover: 'https://schema.org/Hardcover',
    ebook: 'https://schema.org/EBook',
    audiobook: 'https://schema.org/Audiobook'
  };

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

  /* ---------- عرض الإعلانات ---------- */
  function annCard(a) {
    var novelHref = 'reviews.html?novel=' + encodeURIComponent(a.novel_slug);
    var rating = a.review_count
      ? S.stars(Number(a.avg_rating)) + ' <span class="rate-count">' + S.arDec(Number(a.avg_rating)) + ' من ٥ · ' + S.ar(a.review_count) + ' مراجعة</span>'
      : '<span class="rate-count">لا مراجعات بعد — كن أول من يراجعها</span>';
    var facts = [];
    if (a.publisher) facts.push('<span><b>الناشر:</b> ' + S.esc(a.publisher) + '</span>');
    if (a.pub_date) facts.push('<span><b>النشر:</b> ' + S.fmtDate(a.pub_date) + '</span>');
    if (a.format && FORMATS[a.format]) facts.push('<span><b>الصيغة:</b> ' + FORMATS[a.format] + '</span>');
    facts.push('<span><b>ISBN:</b> <span dir="ltr">' + S.esc(a.isbn) + '</span></span>');

    var src = SOURCES[a.verify_method] || null;
    var badge = src
      ? '<span class="badge"><span class="dot"></span>الرقم مُوثّق — ' + src + '</span>'
      : '<span class="badge warn"><span class="dot"></span>الرقم مسجّل</span>';

    var verify = 'تحققنا من الرقم: ' + (a.verify_note ? S.esc(a.verify_note) : '') +
      (a.verified_title ? ' <b>السجل:</b> ' + S.esc(a.verified_title) + (a.verified_authors ? ' — ' + S.esc(a.verified_authors) : '') : '');

    return '<article class="ann-card">' +
      '<a href="' + novelHref + '" style="border:0">' + S.cover(a.cover_url, a.novel_title) + '</a>' +
      '<div>' +
        '<h3><a href="' + novelHref + '" style="border:0;color:inherit">' + S.esc(a.novel_title) + '</a></h3>' +
        '<p class="by">' + S.esc(S.hideAuthor(a.novel_author)) + '</p>' +
        (a.blurb ? '<p class="blurb">' + S.esc(a.blurb) + '</p>' : '') +
        '<div class="facts">' + facts.join('') + '</div>' +
        badge +
        '<p class="verify-line">' + verify + '</p>' +
        '<div class="foot" style="margin-top:14px">' +
          '<a class="btn ghost" href="' + novelHref + '">صفحة الرواية وتقييمها</a>' +
          (a.buy_url ? '<a class="btn ghost" href="' + S.esc(a.buy_url) + '" target="_blank" rel="noopener nofollow">شراء</a>' : '') +
          '<span class="rate-count">' + rating + '</span>' +
        '</div>' +
      '</div>' +
      '</article>';
  }

  async function loadList() {
    var rows = await S.get('announcements_public?select=*&order=created_at.desc&limit=60');
    var cnt = el('ann-count');
    if (cnt) cnt.textContent = rows.length ? S.ar(rows.length) + ' إعلان' : '';
    if (!rows.length) {
      var lb = el('ann-list');
      if (lb) lb.innerHTML = '<p class="empty-note">لا إعلانات بعد. كن أول من يعلن روايته هنا.</p>';
      return;
    }
    var lb2 = el('ann-list');
    if (!lb2) return;
    lb2.innerHTML = rows.map(annCard).join('');
    S.coverFallbacks(el('ann-list'));

    setJsonLd('ld-list', {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'روايات أُعلنت على روايتي',
      numberOfItems: rows.length,
      itemListOrder: 'https://schema.org/ItemListOrderDescending',
      itemListElement: rows.map(function (a, i) {
        var url = BASE + 'reviews.html?novel=' + encodeURIComponent(a.novel_slug);
        var book = {
          '@type': 'Book',
          '@id': url + '#book',
          name: a.novel_title,
          author: a.is_author ? { '@id': BASE + '#person' } : { '@type': 'Person', name: a.novel_author },
          url: url,
          inLanguage: 'ar',
          isbn: a.isbn
        };
        if (a.cover_url) book.image = a.cover_url;
        if (a.publisher) book.publisher = { '@type': 'Organization', name: a.publisher };
        if (a.pub_date) book.datePublished = String(a.pub_date).slice(0, 10);
        if (a.format && BOOKFORMAT[a.format]) book.bookFormat = BOOKFORMAT[a.format];
        return { '@type': 'ListItem', position: i + 1, item: book };
      })
    });
  }

  /* ---------- الإرسال ---------- */
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function showMsg(kind, html) {
    var ok = el('msg-ok'), err = el('msg-err');
    ok.hidden = err.hidden = true;
    var box = kind === 'ok' ? ok : err;
    box.innerHTML = html;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  el('announce-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var isbn = isbnState(el('a-isbn').value);
    var title = el('a-title').value.trim();
    var author = el('a-author').value.trim();
    var email = el('a-email').value.trim();

    if (title.length < 2) return showMsg('err', 'اكتب عنوان الرواية.');
    if (author.length < 2) return showMsg('err', 'اكتب اسم المؤلف.');
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)) return showMsg('err', 'اكتب بريدًا إلكترونيًا صحيحًا.');
    if (isbn.state !== 'ok13' && isbn.state !== 'ok10') {
      return showMsg('err', 'رقم ISBN غير صحيح: راجع خانة التحقق. لا ننشر إعلانًا بلا رقم صحيح.');
    }

    var btn = el('announce-btn');
    btn.disabled = true;
    btn.textContent = 'جارٍ التحقق من الرقم…';
    try {
      var started = await S.rpc('announce_start', {
        p_title: title, p_author: author, p_email: email, p_isbn: isbn.s,
        p_publisher: el('a-publisher').value.trim() || null,
        p_pub_date: el('a-date').value || null,
        p_format: el('a-format').value || null,
        p_cover: el('a-cover').value.trim() || null,
        p_blurb: el('a-blurb').value.trim() || null,
        p_buy: el('a-buy').value.trim() || null,
        p_honeypot: el('a-website').value
      });
      var row = Array.isArray(started) ? started[0] : started;
      var id = row && row.ann_id;

      /* التحقق يجري على الخادم؛ نسأل عنه كل ثانية ونصف حتى تصل النتيجة */
      for (var i = 0; i < 8 && id && row && row.verdict === 'checking'; i++) {
        await sleep(1500);
        var chk = await S.rpc('announce_check', { p_id: id });
        row = Array.isArray(chk) ? chk[0] : chk;
      }

      var verdict = row && row.verdict;

      if (verdict === 'published') {
        var href = row.novel_slug
          ? 'reviews.html?novel=' + encodeURIComponent(row.novel_slug)
          : 'reviews.html';
        showMsg('ok', 'نُشر إعلانك، والرقم مطابق للعنوان والمؤلف. ' +
          (row.note ? S.esc(row.note) + ' ' : '') +
          '<a href="' + href + '">صفحة الرواية على رفّ القراء</a>');
        el('announce-form').reset();
        el('isbn-hint').textContent = '';
        await loadList();
      } else if (verdict === 'checking') {
        showMsg('err', 'وصل إعلانك، والتحقق من الرقم لم ينتهِ بعد. ' +
          'لن يُنشر شيء قبل أن يكتمل التحقق؛ أعد تحميل الصفحة بعد قليل لتراه، أو ستراجعه إدارة الموقع.');
      } else {
        showMsg('err', 'وصل إعلانك، ولم يُنشر بعد. ' + S.esc(row && row.note ? row.note : '') +
          ' سيبقى في انتظار مراجعة إدارة الموقع، وسيظهر هنا إذا اعتُمد.');
      }
    } catch (err) {
      var msg = err.message || '';
      if (/timeout|57014|statement/i.test(msg)) {
        msg = 'تأخر التحقق من الرقم أكثر من المسموح. أعد المحاولة بعد لحظات، ولم يُنشر شيء.';
      }
      showMsg('err', 'تعذّر إرسال الإعلان: ' + S.esc(msg));
    } finally {
      btn.disabled = false;
      btn.textContent = 'أرسل الإعلان للتحقق';
    }
  });

  (async function init() {
    setJsonLd('ld-crumbs', {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: BASE },
        { '@type': 'ListItem', position: 2, name: 'روايتي', item: PAGE }
      ]
    });
    try { await loadList(); }
    catch (err) {
      var box = el('ann-list');
      if (box) box.innerHTML = '<p class="empty-note">تعذّر تحميل الإعلانات الآن: ' + S.esc(err.message) + '</p>';
    }
  })();
})();
