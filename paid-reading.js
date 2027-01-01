/* قراءة بمقابل — الواجهة. كل رقم يُحسب في القاعدة عبر الدوال، والصفحة لا تحسب مالًا بنفسها. */
(function () {
  var U = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var K = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';

  function token() {
    try { return (window.SiteAuth && window.SiteAuth.token && window.SiteAuth.token()) || ''; } catch (e) { return ''; }
  }
  function signedIn() {
    try { return !!(window.SiteAuth && window.SiteAuth.signedIn && window.SiteAuth.signedIn()); } catch (e) { return false; }
  }
  function el(id) { return document.getElementById(id); }
  function egp(piasters) {
    var v = (Number(piasters) || 0) / 100;
    return v.toLocaleString('ar-EG', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + ' ج.م';
  }
  function post(path, body, auth) {
    var h = { apikey: K, 'Content-Type': 'application/json' };
    if (auth) h.Authorization = 'Bearer ' + auth;
    return fetch(U + path, { method: 'POST', headers: h, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.text().then(function (t) { return { ok: r.ok, status: r.status, text: t }; }); });
  }
  function say(node, kind, text) {
    node.hidden = false;
    node.className = 'pr-msg ' + kind;
    node.textContent = text;
  }
  var TRIAL = 'نحن في فترة تشغيل تجريبي نعتذر عن تقديم اي خدمات مدفوعة حاليا.';

  /* ---------- التبويبات ---------- */
  var tabs = [['tab-owner', 'panel-owner'], ['tab-reader', 'panel-reader']];
  tabs.forEach(function (pair) {
    el(pair[0]).addEventListener('click', function () {
      tabs.forEach(function (p) {
        var on = p[0] === pair[0];
        el(p[0]).setAttribute('aria-selected', on ? 'true' : 'false');
        el(p[1]).hidden = !on;
      });
    });
  });

  /* ---------- صاحب الكتاب: حساب من القاعدة ---------- */
  var quoteSeq = 0;
  var lastQuote = null;
  function refreshQuote() {
    var pages = parseInt(el('pr-pages').value, 10) || 0;
    var readers = parseInt(el('pr-readers').value, 10) || 0;
    var budgetEgp = parseFloat(el('pr-budget').value) || 0;
    if (pages < 1 || readers < 1) return;
    var seq = ++quoteSeq;
    post('/rest/v1/rpc/paid_reading_quote', {
      p_pages: pages, p_readers: readers, p_budget_piasters: Math.round(budgetEgp * 100)
    }).then(function (res) {
      if (seq !== quoteSeq || !res.ok) return;
      var q = JSON.parse(res.text);
      lastQuote = q;
      el('q-counted').textContent = q.pages_counted.toLocaleString('ar-EG') + ' صفحة (' + q.pages_each + ' لكل قارئ)';
      el('q-pagemoney').textContent = egp(q.page_money_piasters);
      el('q-fees').textContent = egp(q.fees_piasters);
      el('q-spent').textContent = egp(q.spent_piasters);
      el('q-site').textContent = egp(q.site_piasters);
      el('q-readers').textContent = egp(q.readers_piasters);
      var each = q.per_reader_piasters;
      el('q-each').textContent = (Math.round(each) === each)
        ? egp(each)
        : '≈ ' + (each / 100).toLocaleString('ar-EG', { maximumFractionDigits: 3 });
      if (q.min_days_for_pages) {
        var hint = el('pr-days-hint');
        if (hint) hint.textContent = '(' + q.min_days_for_pages.toLocaleString('ar-EG') + ' يوم على الأقل)';
        var daysInput = el('pr-days');
        if (daysInput) daysInput.min = q.min_days_for_pages;
      }
      el('q-unspent').textContent = egp(q.unspent_piasters);
    }).catch(function () {});
  }
  ['pr-pages', 'pr-readers', 'pr-budget'].forEach(function (id) {
    el(id).addEventListener('input', refreshQuote);
  });
  refreshQuote();

  el('pr-create').addEventListener('click', function () {
    var msg = el('pr-msg');
    var title = (el('pr-title').value || '').trim();
    var pages = parseInt(el('pr-pages').value, 10) || 0;
    var readers = parseInt(el('pr-readers').value, 10) || 0;
    var budget = Math.round((parseFloat(el('pr-budget').value) || 0) * 100);
    var days = parseInt(el('pr-days').value, 10) || 0;
    if (lastQuote && lastQuote.open === false) return say(msg, 'err', TRIAL);
    if (title.length < 2) return say(msg, 'err', 'اكتب اسم العمل أولًا.');
    if (pages < 1 || readers < 1 || budget < 1) return say(msg, 'err', 'راجع عدد الصفحات والقرّاء والميزانية.');
    var need = (lastQuote && lastQuote.min_days_for_pages) || 7;
    if (days < need) return say(msg, 'err', 'المدة ' + need + ' يوم على الأقل لهذا الكتاب.');
    if (!signedIn()) return say(msg, 'err', 'سجّل الدخول أولًا لتفتح العمل للقراءة.');
    var opts = Array.prototype.slice.call(el('pr-options').querySelectorAll('input:checked')).map(function (i) { return i.value; });
    post('/rest/v1/rpc/paid_reading_create', {
      p_title: title, p_pages: pages, p_readers: readers,
      p_budget_piasters: budget, p_days: days, p_options: opts
    }, token()).then(function (res) {
      if (res.ok) { say(msg, 'ok', 'الطلب وصل، وننتظر تأكيد الإدارة.'); return; }
      var t = res.text || '';
      if (/trial_closed/.test(t)) { say(msg, 'err', TRIAL); return; }
      if (/min_days/.test(t)) { say(msg, 'err', 'المدة سبعة أيام على الأقل.'); return; }
      if (/sign_in/.test(t)) { say(msg, 'err', 'سجّل الدخول أولًا لتفتح العمل للقراءة.'); return; }
      say(msg, 'err', 'تعذّر فتح العمل الآن. حاول مرة أخرى.');
    }).catch(function () { say(msg, 'err', 'تعذّر الاتصال. حاول مرة أخرى.'); });
  });

  /* ---------- القارئ: الكتب المفتوحة والعدّاد ---------- */
  function loadBooks() {
    var box = el('pr-books'), sel = el('pr-book');
    if (!signedIn()) {
      box.innerHTML = '<p class="pr-empty">سجّل الدخول لتظهر لك الكتب المفتوحة للقراءة المدفوعة.</p>';
      sel.innerHTML = '<option value="">—</option>';
      return;
    }
    fetch(U + '/rest/v1/paid_reading_books?select=id,title,pages,readers_wanted,days,ends_at&status=eq.open&order=created_at.desc', {
      headers: { apikey: K, Authorization: 'Bearer ' + token() }
    }).then(function (r) { return r.json(); }).then(function (rows) {
      if (!Array.isArray(rows) || !rows.length) {
        box.innerHTML = '<p class="pr-empty">لا كتاب مفتوح للقراءة المدفوعة الآن.</p>';
        sel.innerHTML = '<option value="">—</option>';
        return;
      }
      box.innerHTML = rows.map(function (b) {
        return '<div class="pr-book"><h4>' + b.title + '</h4>' +
          '<p>' + b.pages + ' صفحة · ' + b.readers_wanted + ' قارئ · ' + b.days + ' يومًا</p>' +
          '<button class="pr-btn" data-join="' + b.id + '">اطلب القراءة</button> ' +
          '<button class="pr-btn" data-read="' + b.id + '" style="background:#3d5a3d">اقرأ</button></div>';
      }).join('');
      sel.innerHTML = rows.map(function (b) { return '<option value="' + b.id + '">' + b.title + ' — ' + b.pages + ' صفحة</option>'; }).join('');
    }).catch(function () { box.innerHTML = '<p class="pr-empty">تعذّر تحميل القائمة.</p>'; });
  }
  document.addEventListener('click', function (e) {
    var up = e.target.closest('[data-upload]');
    if (up) {
      var inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = '.txt,text/plain';
      inp.onchange = function () {
        var f = inp.files && inp.files[0];
        if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
          post('/rest/v1/rpc/paid_reading_set_text', { p_book: up.getAttribute('data-upload'), p_text: String(fr.result) }, token())
            .then(function (res) {
              var note = up.parentNode.querySelector('.pr-upnote');
              if (!note) { note = document.createElement('p'); note.className = 'pr-note pr-upnote'; up.parentNode.appendChild(note); }
              if (res.ok) {
                var j = JSON.parse(res.text);
                note.textContent = 'النصّ اتقسم على ' + j.pages.toLocaleString('ar-EG') + ' صفحة، ' + j.words.toLocaleString('ar-EG') + ' كلمة.';
                loadMine();
              } else if (/has_reads/.test(res.text)) {
                note.textContent = 'النصّ مرفوع خلاص، وفيه قراءة بدأت.';
              } else if (/empty/.test(res.text)) {
                note.textContent = 'الملف فاضي.';
              } else {
                note.textContent = 'تعذّر رفع النصّ.';
              }
            }).catch(function () {});
        };
        fr.readAsText(f, 'utf-8');
      };
      inp.click();
      return;
    }
    var b = e.target.closest('[data-join]');
    if (!b) return;
    post('/rest/v1/rpc/paid_reading_join', { p_book: b.getAttribute('data-join') }, token())
      .then(function (res) { b.textContent = res.ok ? 'تم، الكتاب في قائمتك' : 'تعذّر الآن'; b.disabled = true; });
  });

  el('pr-mark').addEventListener('click', function () {
    var msg = el('pr-mark-msg');
    var book = el('pr-book').value;
    var from = parseInt(el('pr-from').value, 10) || 0;
    var to = parseInt(el('pr-to').value, 10) || 0;
    if (!book) return say(msg, 'err', 'اختر الكتاب أولًا.');
    if (from < 1 || to < from) return say(msg, 'err', 'راجع أرقام الصفحات.');
    if (to - from > 400) return say(msg, 'err', 'سجّل ما قرأته على دفعات، ٤٠٠ صفحة في المرة.');
    var pages = [];
    for (var p = from; p <= to; p++) pages.push(p);
    post('/rest/v1/rpc/paid_reading_mark_read', { p_book: book, p_pages: pages }, token())
      .then(function (res) {
        if (!res.ok) {
          if (/not_joined/.test(res.text)) return say(msg, 'err', 'اطلب القراءة أولًا من القائمة.');
          if (/page_out_of_range/.test(res.text)) return say(msg, 'err', 'فيه صفحة خارج عدد صفحات الكتاب.');
          return say(msg, 'err', 'تعذّر تسجيل الصفحات الآن.');
        }
        var j = JSON.parse(res.text);
        say(msg, 'ok', 'اتسجل ' + j.added + ' صفحة جديدة. إجمالي ما قرأته: ' + j.pages_read + ' من ' + j.book_pages + '.');
      }).catch(function () { say(msg, 'err', 'تعذّر الاتصال.'); });
  });


  /* ---------- شاشة القراءة: ٧٠ ثانية للصفحة، والموضع محفوظ ---------- */
  var R = { book: null, page: 1, pages: 0, seconds: 0, need: 70, timer: null, credited: false };

  function readerMsg(txt) { var n = el('pr-reader-timer'); if (n) n.textContent = txt; }
  function readerBar(pct) { var b = el('pr-reader-bar'); if (b) b.style.width = Math.max(0, Math.min(100, pct)) + '%'; }
  function readerPos() {
    var n = el('pr-reader-pos');
    if (n) n.textContent = 'أنت عند صفحة ' + R.page.toLocaleString('ar-EG') + ' من ' + R.pages.toLocaleString('ar-EG') +
      ' · الصفحات المحسوبة لك: ' + (R.read || 0).toLocaleString('ar-EG');
  }

  function showPage() {
    var pg = el('pr-reader-page');
    if (!pg || !R.book) return;
    pg.scrollTop = 0;
    pg.innerHTML = '<p class="pr-empty">جارٍ فتح الصفحة…</p>';
    post('/rest/v1/rpc/paid_reading_page_text', { p_book: R.book, p_page: R.page }, token())
      .then(function (res) {
        if (!res.ok) { pg.innerHTML = '<p class="pr-empty">تعذّر فتح الصفحة.</p>'; return; }
        var j = JSON.parse(res.text);
        if (!j.has_text || !j.body) {
          pg.innerHTML = '<p class="pr-empty">صفحة ' + R.page.toLocaleString('ar-EG') + ' من ' + R.pages.toLocaleString('ar-EG') + '</p>';
          return;
        }
        pg.textContent = '';
        j.body.split(/\n{2,}/).forEach(function (t) {
          var par = document.createElement('p');
          par.textContent = t;
          pg.appendChild(par);
        });
        var num = document.createElement('p');
        num.className = 'pr-pagenum';
        num.textContent = '— ' + j.page_no.toLocaleString('ar-EG') + ' —';
        pg.appendChild(num);
      })
      .catch(function () { pg.innerHTML = '<p class="pr-empty">تعذّر الاتصال.</p>'; });
  }
  function stopTimer() { if (R.timer) { clearInterval(R.timer); R.timer = null; } }

  function startTimer() {
    stopTimer();
    R.seconds = 0; R.credited = false;
    readerMsg('باقي ' + R.need.toLocaleString('ar-EG') + ' ثانية لتُحسب الصفحة.');
    readerBar(0);
    R.timer = setInterval(function () {
      R.seconds += 1;
      var left = R.need - R.seconds;
      if (left > 0) {
        readerMsg('باقي ' + left.toLocaleString('ar-EG') + ' ثانية لتُحسب الصفحة.');
        readerBar(R.seconds / R.need * 100);
      } else if (!R.credited) {
        R.credited = true;
        stopTimer();
        readerBar(100);
        creditPage();
      }
    }, 1000);
  }

  function creditPage() {
    post('/rest/v1/rpc/paid_reading_page_seen', { p_book: R.book, p_page: R.page, p_seconds: R.seconds }, token())
      .then(function (res) {
        if (!res.ok) { readerMsg('تعذّر تسجيل الصفحة الآن.'); return; }
        var j = JSON.parse(res.text);
        R.read = j.pages_read; R.pages = j.pages;
        if (j.counted) readerMsg('الصفحة اتحسبت.');
        else if (j.already) readerMsg('الصفحة دي كانت محسوبة قبل كده.');
        else readerMsg('الصفحة ما اتحسبتش.');
        readerPos();
      }).catch(function () { readerMsg('تعذّر الاتصال.'); });
  }

  function openReader(bookId) {
    if (!signedIn()) { say(el('pr-msg'), 'err', 'سجّل الدخول الأول.'); return; }
    post('/rest/v1/rpc/paid_reading_reader_state', { p_book: bookId }, token()).then(function (res) {
      if (!res.ok) { say(el('pr-msg'), 'err', 'تعذّر فتح الكتاب.'); return; }
      var s = JSON.parse(res.text);
      if (!s.joined) { say(el('pr-msg'), 'err', 'اطلب القراءة الأول من القائمة.'); return; }
      R.book = s.book_id; R.page = s.last_page || 1; R.pages = s.pages; R.read = s.pages_read || 0; R.need = s.page_seconds || 70;
      el('pr-reader-card').hidden = false;
      el('pr-reader-title').textContent = s.title;
      readerPos();
      showPage();
      el('pr-reader-card').scrollIntoView({ block: 'center' });
      startTimer();
    }).catch(function () { say(el('pr-msg'), 'err', 'تعذّر الاتصال.'); });
  }

  function savePos() {
    if (!R.book) return;
    post('/rest/v1/rpc/paid_reading_save_position', { p_book: R.book, p_page: R.page }, token()).catch(function () {});
  }

  function turn(dir) {
    if (!R.book) return;
    savePos();
    var next = Math.min(Math.max(1, R.page + dir), R.pages);
    if (next === R.page) { readerMsg('دي آخر صفحة في الكتاب.'); return; }
    R.page = next;
    readerPos();
    showPage();
    startTimer();
  }

  document.addEventListener('click', function (e) {
    var r = e.target.closest('[data-read]');
    if (r) { openReader(r.getAttribute('data-read')); return; }
    if (e.target.id === 'pr-prev') return turn(-1);
    if (e.target.id === 'pr-next') return turn(1);
    if (e.target.id === 'pr-close-reader') { savePos(); stopTimer(); el('pr-reader-card').hidden = true; }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && R.book) { savePos(); stopTimer(); }
    else if (!document.hidden && R.book && !R.credited) { startTimer(); }
  });
  window.addEventListener('beforeunload', savePos);

  /* ---------- لوحة صاحب الكتاب: أرقام حيّة ---------- */
  function loadMine() {
    var box = el('pr-mybooks');
    if (!box) return;
    if (!signedIn()) { box.innerHTML = '<p class="pr-empty">سجّل الدخول لتشوف كتبك وأرقامها.</p>'; return; }
    fetch(U + '/rest/v1/rpc/paid_reading_owner_books', {
      method: 'POST',
      headers: { apikey: K, Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' },
      body: '{}'
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (rows) {
      if (!Array.isArray(rows)) { box.innerHTML = '<p class="pr-empty">تعذّر تحميل كتبك.</p>'; return; }
      if (!rows.length) { box.innerHTML = '<p class="pr-empty">لا كتاب لك في البرنامج بعد.</p>'; return; }
      box.innerHTML = rows.map(function (b) {
        return '<div class="pr-book" data-book="' + b.id + '">' +
          '<h4>' + b.title + '</h4>' +
          '<p class="pr-note">قرّاء الآن: <b class="pr-egp" data-f="readers">' + b.readers_now + '</b> · صفحات اتقرت: <b class="pr-egp" data-f="pages">' + b.pages_read + '</b> من ' + b.pages + '</p>' +
          '<p class="pr-note">خلّصوا وقيّموا: <b class="pr-egp" data-f="completed">' + b.completed + '</b> · رسوم الإتمام: <b class="pr-egp" data-f="fees">' + egp(b.fees_piasters) + '</b> · الموقع أخذ: <b class="pr-egp" data-f="site">' + egp(b.site_piasters) + '</b></p>' +
          '<p class="pr-note">الميزانية: <b class="pr-egp" data-f="budget">' + egp(b.budget_piasters) + '</b> · المحجوز: <b class="pr-egp" data-f="reserved">' + egp(b.reserved_piasters) + '</b> · المصروف: <b class="pr-egp" data-f="spent">' + egp(b.spent_piasters) + '</b> · الباقي لك: <b class="pr-egp" data-f="remaining">' + egp(b.remaining_piasters) + '</b></p>' +
          (b.stop_unlocks_at ? '<p class="pr-note">مقفول لحد ' + new Date(b.stop_unlocks_at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }) + '، وبعدها تقدر توقف القراءة.</p>' : '') +
          '<button class="pr-btn" type="button" data-upload="' + b.id + '" style="margin-top:.5rem">ارفع نصّ العمل (.txt)</button>' +
          '</div>';
      }).join('');
    }).catch(function () { box.innerHTML = '<p class="pr-empty">تعذّر تحميل كتبك.</p>'; });
  }
  loadMine();
  setInterval(loadMine, 20000);

  if (window.SiteAuth) loadBooks();
})();
