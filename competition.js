(function () {
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var PENDING = 'بانتظار قرار الإدارة';
  var nf = new Intl.NumberFormat('ar-EG');

  function row(place, amount, currency) {
    var val = (typeof amount === 'number' && amount > 0)
      ? nf.format(amount) + ' ' + (currency === 'EGP' ? 'جنيهًا' : currency)
      : '<span class="prize-mask" aria-label="قيمة مخفية">•••••</span>';
    return '<div class="prize-row"><span>المركز ' + place + '</span><strong>' + val + '</strong></div>';
  }

  function render(s) {
    var box = document.getElementById('comp-prizes');
    if (!box) return;
    var places = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'];
    var hidden = s.prizes_hidden !== false;
    var out = '';
    for (var i = 0; i < 5; i++) {
      var v = s['prize_' + (i + 1)];
      if (hidden) out += row(places[i], null, s.currency);
      else if (typeof v === 'number' && v > 0) out += row(places[i], v, s.currency);
    }
    box.innerHTML = out
      ? out + (hidden ? '<p class="hint">قيم الجوائز مخفية حاليًا، وتُعلن قبل إغلاق التقديم.</p>' : '')
      : '<p class="hint">' + PENDING + '</p>';
    var st = document.getElementById('comp-stages');
    if (st) {
      var L1 = (typeof s.stage_long === 'number' ? s.stage_long : 25);
      var L2 = (typeof s.stage_short === 'number' ? s.stage_short : 10);
      var L3 = (typeof s.stage_final === 'number' ? s.stage_final : 5);
      st.innerHTML =
        '<div><span class="comp-label">المرحلة الأولى — القائمة الطويلة</span><strong>' + nf.format(L1) + ' رواية</strong></div>' +
        '<div><span class="comp-label">المرحلة الثانية — القائمة القصيرة</span><strong>' + nf.format(L2) + ' رواية</strong></div>' +
        '<div><span class="comp-label">المرحلة الثالثة — النهائي</span><strong>' + nf.format(L3) + ' روايات</strong></div>';
    }
    var cm = document.getElementById('comp-committee');
    if (cm) cm.textContent = (s.committee_text || '').trim() || 'لجنة شعبية من القراء، ولجنة تحكيم متخصصة من خمسة أعضاء.';
    var w = document.getElementById('comp-weight');
    if (w) {
      var wr = (typeof s.weight_readers === 'number' ? s.weight_readers : 60);
      var wj = (typeof s.weight_judges === 'number' ? s.weight_judges : 40);
      w.innerHTML =
        '<span style="display:block">تقييم القراء <strong>' + nf.format(wr) + '٪</strong></span>' +
        '<span style="display:block">لجنة التحكيم <strong>' + nf.format(wj) + '٪</strong></span>';
    }

    var tl = document.getElementById('comp-timeline');
    if (tl) {
      var sm = (typeof s.submission_months === 'number' ? s.submission_months : 2);
      var em = (typeof s.evaluation_months === 'number' ? s.evaluation_months : 10);
      var lm = (typeof s.longlist_month === 'number' ? s.longlist_month : 6);
      var shm = (typeof s.shortlist_month === 'number' ? s.shortlist_month : 8);
      var fm = (typeof s.final_month === 'number' ? s.final_month : 10);
      tl.innerHTML =
        '<div><span class="comp-label">التقديم</span><strong>' + nf.format(sm) + ' شهرًا</strong></div>' +
        '<div><span class="comp-label">القائمة الطويلة</span><strong>الشهر ' + nf.format(lm) + '</strong></div>' +
        '<div><span class="comp-label">القائمة القصيرة</span><strong>الشهر ' + nf.format(shm) + '</strong></div>' +
        '<div><span class="comp-label">النتيجة النهائية</span><strong>الشهر ' + nf.format(fm) + '</strong></div>' +
        '<div><span class="comp-label">التقييم كله</span><strong>' + nf.format(em) + ' أشهر</strong></div>';
    }
    var rr = document.getElementById('comp-report-rule');
    if (rr) {
      var mn = (typeof s.judge_report_min_words === 'number' ? s.judge_report_min_words : 300);
      var mx = (typeof s.judge_report_max_words === 'number' ? s.judge_report_max_words : 500);
      rr.textContent = 'ولا تُحتسب درجة الحكم دون تقرير مكتوب عن العمل من ' + nf.format(mn) + ' إلى ' + nf.format(mx) + ' كلمة.';
    }
    var d = document.getElementById('comp-deadline');
    var j = document.getElementById('comp-judges');
    if (d) d.textContent = (s.deadline_text || '').trim() || PENDING;
    if (j) j.textContent = (s.judges_text || '').trim() || PENDING;
    var state = document.getElementById('comp-state');
    var form = document.getElementById('comp-form');
    if (s.uploads_open) {
      if (state) { state.hidden = true; }
      if (form) { form.hidden = false; }
    }
  }


  function fillList(id, items) {
    var el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = items.map(function (c) {
      return '<li>' + c.name + ' <span class="hint">(' + nf.format(c.min_score) + '–' + nf.format(c.max_score) + ')</span></li>';
    }).join('');
  }

  fetch(URL + '/rest/v1/competition_criteria?select=kind,name,min_score,max_score,position&order=kind,position', {
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY }
  }).then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
    fillList('comp-crit-reader', rows.filter(function (c) { return c.kind === 'reader'; }));
    fillList('comp-crit-judge', rows.filter(function (c) { return c.kind === 'judge'; }));
  }).catch(function () {});

  fetch(URL + '/rest/v1/competition_categories?select=name,position&order=position', {
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY }
  }).then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
    var sel = document.getElementById('comp-category');
    if (!sel) return;
    sel.innerHTML = rows.map(function (c) { return '<option>' + c.name + '</option>'; }).join('');
  }).catch(function () {});

  /* إعدادات المسابقة بقت بتتقرأ من دالة بتحجب قيم الجوائز وهي مخفية. */
  fetch(URL + '/rest/v1/rpc/competition_settings_public', {
    method: 'POST',
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
    body: '{}'
  }).then(function (r) { return r.ok ? r.json() : null; })
    .then(function (s) { if (s) render(s); })
    .catch(function () {});
})();

/* ---------- تقديم العمل ---------- */
(function () {
  var form = document.getElementById('comp-form');
  if (!form) return;
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var msg = document.getElementById('comp-msg');
  var PDF = 'application/pdf';

  function say(text, bad) {
    if (!msg) return;
    msg.hidden = false;
    msg.textContent = text;
    msg.style.color = bad ? '#a33' : '';
  }

  function isPdf(file) {
    return file && (file.type === PDF || /\.pdf$/i.test(file.name || ''));
  }

  function countPages(file) {
    return file.arrayBuffer().then(function (buf) {
      var s = new TextDecoder('latin1').decode(new Uint8Array(buf));
      var m = s.match(/\/Type\s*\/Page[^s]/g);
      return m ? m.length : 0;
    });
  }

  function upload(path, file, token) {
    return fetch(URL + '/storage/v1/object/competition/' + path, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: 'Bearer ' + token, 'x-upsert': 'false', 'Content-Type': PDF },
      body: file
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error('رفع الملف (' + r.status + '): ' + t.slice(0, 120)); });
      return path;
    });
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var summary = document.getElementById('comp-summary').files[0];
    var work = document.getElementById('comp-work').files[0];
    if (!isPdf(summary)) return say('الملخص لازم يكون ملف PDF.', true);
    if (!isPdf(work)) return say('العمل نفسه لازم يكون ملف PDF.', true);
    var pages = 0;
    try { pages = await countPages(summary); } catch (err) { pages = 0; }
    if (!pages) return say('تعذّر قراءة عدد صفحات الملخص. أعد تصديره كملف PDF عادي وحاول تاني.', true);
    if (pages < 2 || pages > 10) return say('الملخص لازم يكون من صفحتين إلى عشر صفحات. ملفك ' + pages + ' صفحة.', true);
    var auth = null;
    try { auth = JSON.parse(localStorage.getItem('sb-yjvwpdsirrdfumobttne-auth-token') || 'null'); } catch (x) {}
    if (!auth || !auth.access_token || !auth.user || !auth.user.id) {
      return say('سجّل الدخول الأول، وبعدها ارجع قدّم عملك.', true);
    }
    var uid = auth.user.id;
    var stamp = Date.now();
    say('جارٍ الإرسال…');
    var sp, wp;
    try {
      sp = await upload(uid + '/summary-' + stamp + '.pdf', summary, auth.access_token);
    } catch (err) {
      return say('ما وصلش ملخص العمل: ' + err.message, true);
    }
    try {
      wp = await upload(uid + '/work-' + stamp + '.pdf', work, auth.access_token);
    } catch (err) {
      return say('ما وصلش العمل نفسه: ' + err.message, true);
    }
    var row = {
      user_id: uid,
      author_name: document.getElementById('comp-author').value.trim(),
      work_title: document.getElementById('comp-title').value.trim(),
      word_count: parseInt(document.getElementById('comp-words').value, 10) || null,
      category: document.getElementById('comp-category').value,
      summary_path: sp,
      work_path: wp,
      national_id: document.getElementById('comp-national').value.trim(),
      email: document.getElementById('comp-email').value.trim(),
      phone: document.getElementById('comp-phone').value.trim(),
      country: document.getElementById('comp-country').value
    };
    try {
      var r = await fetch(URL + '/rest/v1/competition_entries', {
        method: 'POST',
        headers: { apikey: KEY, Authorization: 'Bearer ' + auth.access_token, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(row)
      });
      if (!r.ok) {
        var body = await r.text();
        return say('الملفات وصلت لكن تسجيل العمل فشل (' + r.status + '): ' + body.slice(0, 160), true);
      }
    } catch (err) {
      return say('الملفات وصلت لكن تسجيل العمل فشل: ' + err.message, true);
    }
    form.reset();
    say('وصل عملك. مش هيظهر لأحد قبل اعتماد الإدارة. الإيميل اللي كتبته محفوظ عند الإدارة للتواصل.');
  });
})();
