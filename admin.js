/* إدارة رفّ القراء — رمز الإدارة يُخزَّن في جلسة المتصفح فقط */
(function () {
  var S = window.Shelf;
  var el = function (id) { return document.getElementById(id); };
  /* الجلسة بتتخزن مع refresh_token، وبتتجدد لوحدها قبل أي طلب.
     قبل كده كانت بتخزن access_token بس، وبعد ساعة كل طلب إداري كان بيرجع «not admin». */
  var auth = (function () {
    try { var s0 = JSON.parse(localStorage.getItem('sb-yjvwpdsirrdfumobttne-auth-token') || 'null'); if (s0 && s0.access_token) return s0; } catch (e) {}
    try { var v = JSON.parse(localStorage.getItem('shelf_jwt') || 'null'); if (v && v.access_token) return v; } catch (e) {}
    var t = localStorage.getItem('shelf_jwt') || '';
    return t ? { access_token: t, refresh_token: '', expires_at: 0 } : null;
  })();
  var session = auth ? auth.access_token : '';
  var reviewStatus = 'pending';
  var annStatus = 'pending';

  function msg(kind, text) {
    var box = el('adm-msg');
    box.className = 'adm-msg ' + kind;
    box.textContent = text;
    box.hidden = false;
    clearTimeout(msg.t);
    msg.t = setTimeout(function () { box.hidden = true; }, 6000);
  }

  function saveAuth(a) {
    auth = a;
    session = a ? a.access_token : '';
    if (a) localStorage.setItem('shelf_jwt', JSON.stringify(a)); else localStorage.removeItem('shelf_jwt');
  }

  async function ensureToken() {
    if (!auth) throw new Error('مفيش جلسة. ادخل بحساب الإدارة.');
    var now = Math.floor(Date.now() / 1000);
    if (auth.expires_at && auth.expires_at - 90 > now) return;
    if (!auth.refresh_token) throw new Error('انتهت الجلسة. سجّل الدخول من جديد.');
    var r = await fetch(S.url + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: S.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: auth.refresh_token })
    });
    var d = await r.json().catch(function () { return null; });
    if (!r.ok || !d || !d.access_token) throw new Error('انتهت الجلسة. سجّل الدخول من جديد.');
    saveAuth(d);
  }

  async function rpc(name, args) {
    await ensureToken();
    var r = await fetch(S.url + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: {
        apikey: S.key,
        Authorization: 'Bearer ' + session,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(args || {})
    });
    var text = await r.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!r.ok) {
      var msg = (data && (data.message || data.hint || data.details)) || ('تعذّر الطلب (' + r.status + ')');
      throw new Error(msg);
    }
    return data;
  }

  async function signIn(email, password) {
    var r = await fetch(S.url + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { apikey: S.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password })
    });
    var data = await r.json().catch(function () { return null; });
    if (!r.ok || !data || !data.access_token) {
      throw new Error((data && (data.error_description || data.msg)) || 'تعذّر الدخول.');
    }
    saveAuth(data);
  }

  /* البوابة بتتأكد إن الحساب إداري قبل ما تفتح اللوحة.
     حساب عادي كان بيفضل على «جارٍ التحميل…» للأبد لأن كل طلب بعده بيرجع مرفوض. */
  async function open() {
    var ok = false;
    try { ok = (await rpc('is_staff_admin')) === true; } catch (e) { ok = false; }
    if (!ok) {
      saveAuth(null);
      el('panel').hidden = true;
      el('gate').hidden = false;
      el('adm-forget').hidden = true;
      /* رسالة ثابتة، مش بتختفي بعد ثواني: الحساب مش هيعرف يعمل حاجة غير إنه يدخل بحساب إدارة */
      var box = el('adm-msg');
      box.className = 'adm-msg err';
      box.textContent = 'الحساب ده مش حساب إدارة.';
      box.hidden = false;
      return;
    }
    el('gate').hidden = true;
    el('panel').hidden = false;
    el('adm-forget').hidden = false;
    loadReviews();
    badges();
  }

  el('adm-enter').addEventListener('click', async function () {
    var email = el('adm-email').value.trim();
    var pass = el('adm-pass').value;
    if (!email || !pass) return msg('err', 'اكتب البريد وكلمة المرور.');
    try {
      await signIn(email, pass);
      el('adm-pass').value = '';
      await open();
      if (session) loadDash();
    } catch (e) {
      saveAuth(null);
      msg('err', e.message || 'البيانات غير صحيحة.');
    }
  });

  el('adm-pass').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') el('adm-enter').click();
  });

  /* لو فيه جلسة محفوظة، الصفحة بتفتح لوحدها بعد ما تتأكد إن التوكن سليم — بدل ما تطلب الدخول كل ريفريش. */
  if (auth) {
    ensureToken().then(open).catch(function () { saveAuth(null); });
  }

  el('adm-forget').addEventListener('click', function () {
    saveAuth(null);
    el('panel').hidden = true;
    el('gate').hidden = false;
    el('adm-forget').hidden = true;
  });

  /* ---------- التبويبات ---------- */
  document.querySelectorAll('[data-tab]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-tab]').forEach(function (x) { x.setAttribute('aria-selected', 'false'); });
      b.setAttribute('aria-selected', 'true');
      ['dash', 'reviews', 'announce', 'notes', 'novels', 'staff', 'comp', 'reading'].forEach(function (t) {
        el('tab-' + t).hidden = t !== b.getAttribute('data-tab');
      });
      if (b.getAttribute('data-tab') === 'dash') loadDash();
      if (b.getAttribute('data-tab') === 'staff') loadStaff();
      if (b.getAttribute('data-tab') === 'comp') loadComp();
      if (b.getAttribute('data-tab') === 'reading') loadReading();
    });
  });

  /* ---------- المراجعات ---------- */
  async function loadReviews() {
    var box = el('reviews-list');
    box.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    try {
      var rows = await rpc('admin_reviews', { p_status: reviewStatus, p_limit: 200 });
      if (!rows.length) { box.innerHTML = '<p class="hint">لا مراجعات في هذه الحالة.</p>'; return; }
      box.innerHTML = rows.map(function (r) {
        return '<article class="adm-row" data-id="' + S.esc(r.id) + '">' +
          '<div class="body">' +
            '<h3>' + S.esc(r.novel_title) + ' — ' + S.stars(r.rating) + '</h3>' +
            '<p class="meta">' + S.esc(r.reader_name) + ' · ' + S.esc(r.reader_email) + ' · ' + S.fmtDate(r.created_at) + '</p>' +
            '<p>' + S.esc(r.body) + '</p>' +
          '</div>' +
          '<div class="acts">' +
            (r.status === 'published'
              ? '<button class="btn ghost" data-act="hide">أخفِ</button>'
              : '<button class="btn ghost" data-act="publish">انشر</button>') +
            '<button class="btn ghost" data-act="delete">احذف</button>' +
          '</div>' +
        '</article>';
      }).join('');
    } catch (e) {
      box.innerHTML = '<p class="hint">' + S.esc(e.message) + '</p>';
    }
  }

  el('reviews-list').addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-act]');
    if (!btn) return;
    var row = btn.closest('.adm-row');
    var id = row.getAttribute('data-id');
    var act = btn.getAttribute('data-act');
    try {
      if (act === 'delete') {
        if (!confirm('حذف المراجعة نهائيًا؟')) return;
        await rpc('admin_delete_review', { p_id: id });
      } else {
        await rpc('admin_set_review', { p_id: id, p_status: act === 'hide' ? 'hidden' : 'published' });
      }
      msg('ok', act === 'delete' ? 'حُذفت المراجعة.' : 'تغيّرت حالة المراجعة.');
      loadReviews();
    } catch (err) { msg('err', err.message); }
  });

  document.querySelectorAll('[data-rstatus]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-rstatus]').forEach(function (x) { x.setAttribute('aria-selected', 'false'); });
      b.setAttribute('aria-selected', 'true');
      reviewStatus = b.getAttribute('data-rstatus');
      loadReviews();
    });
  });

  /* ---------- رسائل القراء ---------- */
  var noteStatus = 'new';

  async function loadNotes() {
    var box = el('notes-list');
    box.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    try {
      var rows = await rpc('admin_reader_notes', { p_status: noteStatus, p_limit: 200 });
      if (!rows.length) { box.innerHTML = '<p class="hint">لا رسائل في هذه الحالة.</p>'; return; }
      box.innerHTML = rows.map(function (n) {
        var stars = n.rating ? S.stars(n.rating) : '';
        var meta = [n.name, n.email, n.edition, n.finished].filter(Boolean).map(S.esc).join(' · ');
        return '<article class="adm-row" data-id="' + S.esc(n.id) + '">' +
          '<div class="body">' +
            '<h3>' + S.esc(n.name) + ' ' + stars + '</h3>' +
            '<p class="meta">' + meta + ' · ' + S.fmtDate(n.created_at) + '</p>' +
            '<p>' + S.esc(n.body) + '</p>' +
            (n.newsletter ? '<p class="meta">طلب أن يُبلَّغ بالكتاب القادم.</p>' : '') +
          '</div>' +
          '<div class="acts">' +
            (n.status !== 'read' ? '<button class="btn ghost" data-nact="read">علّمها مقروءة</button>' : '') +
            (n.status !== 'archived' ? '<button class="btn ghost" data-nact="archived">أرشِفها</button>' : '') +
            (n.status !== 'new' ? '<button class="btn ghost" data-nact="new">أعِدها للجديدة</button>' : '') +
          '</div>' +
        '</article>';
      }).join('');
      S.coverFallbacks(box);
    } catch (e) {
      box.innerHTML = '<p class="hint">' + S.esc(e.message) + '</p>';
    }
  }

  el('notes-list').addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-nact]');
    if (!btn) return;
    var id = btn.closest('.adm-row').getAttribute('data-id');
    try {
      await rpc('admin_set_reader_note', { p_id: id, p_status: btn.getAttribute('data-nact') });
      msg('ok', 'تغيّرت حالة الرسالة.');
      loadNotes();
      badges();
    } catch (err) { msg('err', err.message); }
  });

  document.querySelectorAll('[data-nstatus]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-nstatus]').forEach(function (x) { x.setAttribute('aria-selected', 'false'); });
      b.setAttribute('aria-selected', 'true');
      noteStatus = b.getAttribute('data-nstatus');
      loadNotes();
    });
  });

  /* ---------- عدّاد ما ينتظر الإدارة ---------- */
  async function badges() {
    var tabR = document.querySelector('[data-tab="reviews"]');
    var tabN = document.querySelector('[data-tab="notes"]');
    try {
      var rows = await rpc('admin_reviews', { p_status: 'pending', p_limit: 200 });
      if (tabR) tabR.textContent = 'المراجعات' + (rows.length ? ' (' + S.ar(rows.length) + ')' : '');
    } catch (e) { /* الصلاحية تتغيّر مع الجلسة، ولا نعطّل الصفحة لأجل عدّاد */ }
    try {
      var n = await rpc('admin_reader_notes_new_count', {});
      if (tabN) tabN.textContent = 'رسائل القراء' + (n ? ' (' + S.ar(n) + ')' : '');
    } catch (e) { }
  }

  /* ---------- الإعلانات ---------- */
  async function loadAnnounce() {
    var box = el('announce-list');
    box.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    try {
      var rows = await rpc('admin_announcements', { p_status: annStatus, p_limit: 200 });
      if (!rows.length) { box.innerHTML = '<p class="hint">لا إعلانات في هذه الحالة.</p>'; return; }
      box.innerHTML = rows.map(function (a) {
        return '<article class="adm-row" data-id="' + S.esc(a.id) + '">' +
          '<div class="body">' +
            '<h3>' + S.esc(a.submitted_title) + '</h3>' +
            '<p class="meta">' + S.esc(a.author_name) + ' · ' + S.esc(a.author_email) +
              ' · ISBN ' + S.esc(a.isbn) + ' · ' + S.fmtDate(a.created_at) + '</p>' +
            '<p class="meta">طريقة التحقق: ' + S.esc(a.verify_method || '—') + ' — ' + S.esc(a.verify_note || '') + '</p>' +
          '</div>' +
          '<div class="acts">' +
            (a.status !== 'published' ? '<button class="btn ghost" data-aact="published">انشر</button>' : '') +
            (a.status !== 'pending' ? '<button class="btn ghost" data-aact="pending">أعِد للمراجعة</button>' : '') +
            (a.status !== 'hidden' ? '<button class="btn ghost" data-aact="hidden">أخفِ</button>' : '') +
          '</div>' +
        '</article>';
      }).join('');
    } catch (e) {
      box.innerHTML = '<p class="hint">' + S.esc(e.message) + '</p>';
    }
  }

  el('announce-list').addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-aact]');
    if (!btn) return;
    var id = btn.closest('.adm-row').getAttribute('data-id');
    try {
      await rpc('admin_set_announcement', { p_id: id, p_status: btn.getAttribute('data-aact') });
      msg('ok', 'تغيّرت حالة الإعلان.');
      loadAnnounce();
    } catch (err) { msg('err', err.message); }
  });

  document.querySelectorAll('[data-astatus]').forEach(function (b) {
    b.addEventListener('click', function () {
      document.querySelectorAll('[data-astatus]').forEach(function (x) { x.setAttribute('aria-selected', 'false'); });
      b.setAttribute('aria-selected', 'true');
      annStatus = b.getAttribute('data-astatus');
      loadAnnounce();
    });
  });

  /* ---------- الروايات والأغلفة ---------- */
  async function loadNovels(q) {
    var box = el('novels-list');
    box.innerHTML = '<p class="hint">جارٍ البحث…</p>';
    try {
      var rows = await rpc('admin_search_novels', { p_q: q || '', p_limit: 40 });
      if (!rows.length) { box.innerHTML = '<p class="hint">لا نتائج.</p>'; return; }
      box.innerHTML = rows.map(function (n) {
        return '<article class="adm-row" data-id="' + S.esc(n.novel_id) + '" data-slug="' + S.esc(n.slug) + '">' +
          '<div class="adm-cover">' + S.cover(n.cover_url, n.title, n.author) + '</div>' +
          '<div class="body">' +
            '<h3>' + S.esc(n.title) + '</h3>' +
            '<p class="meta">' + S.esc(n.author) + ' · المصدر: ' + S.esc(n.source || '—') +
              (n.hidden ? ' · <b>مخفية</b>' : '') + '</p>' +
            '<div class="acts">' +
              '<input type="url" placeholder="رابط صورة الغلاف (https://…)" value="' + S.esc(n.cover_url || '') + '">' +
              '<button class="btn ghost" data-nact="cover">احفظ الغلاف</button>' +
              '<button class="btn ghost" data-nact="remove-cover">امسح الغلاف</button>' +
              '<button class="btn ghost" data-nact="hide">' + (n.hidden ? 'أظهر' : 'أخفِ') + '</button>' +
            '</div>' +
          '</div>' +
        '</article>';
      }).join('');
      S.coverFallbacks(box);
    } catch (e) {
      box.innerHTML = '<p class="hint">' + S.esc(e.message) + '</p>';
    }
  }

  el('novels-list').addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-nact]');
    if (!btn) return;
    var row = btn.closest('.adm-row');
    var id = row.getAttribute('data-id');
    var act = btn.getAttribute('data-nact');
    var input = row.querySelector('input[type=url]');
    try {
      if (act === 'cover') {
        var url = (input.value || '').trim();
        if (!/^https?:\/\//i.test(url)) return msg('err', 'اكتب رابط صورة يبدأ بـ https://');
        await rpc('admin_set_cover', { p_novel_id: id, p_url: url });
        msg('ok', 'حُفظ الغلاف. إن لم تُحمَّل الصورة سيعود العنوان وحده بدل صورة مكسورة.');
      } else if (act === 'remove-cover') {
        await rpc('admin_set_cover', { p_novel_id: id, p_url: '' });
        msg('ok', 'مُسح الغلاف.');
      } else {
        await rpc('admin_set_novel_hidden', { p_novel_id: id, p_hidden: btn.textContent.indexOf('أظهر') === -1 });
        msg('ok', 'تغيّرت حالة الظهور.');
      }
      loadNovels(el('novel-q').value);
    } catch (err) { msg('err', err.message); }
  });

  el('novel-go').addEventListener('click', function () { loadNovels(el('novel-q').value); });
  el('novel-q').addEventListener('keydown', function (e) { if (e.key === 'Enter') loadNovels(this.value); });


  /* ---------- الصلاحيات ---------- */
  var ROLE_AR = { admin: 'مدير', editor: 'محرّر', proofreader: 'مدقّق' };

  async function loadStaff() {
    var box = el('staff-list');
    if (!box) return;
    box.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    try {
      var rows = await rpc('admin_staff_all');
      if (!rows || !rows.length) { box.innerHTML = '<p class="hint">لا أعضاء بصلاحيات حتى الآن.</p>'; return; }
      box.innerHTML = rows.map(function (r) {
        var roles = (r.roles || []).map(function (x) { return ROLE_AR[x] || x; }).join('، ');
        return '<article class="adm-row" data-id="' + S.esc(r.user_id) + '">' +
          '<div class="body">' +
            '<h3>' + S.esc(r.email || r.user_id) + '</h3>' +
            '<p class="meta">' + S.esc(roles) + (r.active ? '' : ' · موقوف') + '</p>' +
          '</div>' +
          '<div class="acts"><button class="btn ghost" data-sact="remove">أزل الصلاحيات</button></div>' +
        '</article>';
      }).join('');
    } catch (e) {
      box.innerHTML = '<p class="hint">' + S.esc(e.message) + '</p>';
    }
  }

  var staffAdd = el('staff-add');
  if (staffAdd) staffAdd.addEventListener('click', async function () {
    var email = el('staff-email').value.trim();
    var role = el('staff-role').value;
    if (!email) return msg('err', 'اكتب بريد العضو.');
    try {
      await rpc('admin_add_staff', { p_email: email, p_roles: [role] });
      el('staff-email').value = '';
      msg('ok', 'أُضيفت الصلاحية.');
      loadStaff();
    } catch (e) { msg('err', e.message); }
  });

  var staffList = el('staff-list');
  if (staffList) staffList.addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-sact]');
    if (!btn) return;
    var row = btn.closest('.adm-row');
    var id = row.getAttribute('data-id');
    if (!confirm('سحب كل صلاحيات هذا العضو؟')) return;
    try {
      await rpc('admin_remove_staff', { p_user_id: id });
      msg('ok', 'سُحبت الصلاحيات.');
      loadStaff();
    } catch (err) { msg('err', err.message); }
  });


  /* ---------- المسابقة ---------- */
  async function loadComp() {
    var statsBox = el('comp-stats');
    var listBox = el('comp-entries');
    if (!statsBox || !listBox) return;
    statsBox.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    listBox.innerHTML = '';
    try {
      var s = await rpc('admin_competition_stats');
      var total = (s.filter(function (r) { return r.kind === 'total'; })[0] || {}).n || 0;
      var groups = [['category', 'بالفئة'], ['country', 'بالدولة'], ['stage', 'بالمرحلة']];
      var out = '<p class="hint">إجمالي الأعمال المقدَّمة: <strong>' + S.esc(String(total)) + '</strong></p>';
      groups.forEach(function (g) {
        var rows = s.filter(function (r) { return r.kind === g[0]; });
        if (!rows.length) return;
        out += '<div class="adm-row"><div class="body"><h3>' + g[1] + '</h3>' +
          rows.map(function (r) { return '<p class="meta">' + S.esc(r.label) + ' — ' + S.esc(String(r.n)) + '</p>'; }).join('') +
          '</div></div>';
      });
      statsBox.innerHTML = out;

      var rows2 = await rpc('admin_competition_entries');
      allEntries = rows2 || [];
      await renderDups();
      renderEntries();
      return;
    } catch (e) {
      statsBox.innerHTML = '<p class="hint">' + S.esc(e.message) + '</p>';
    }
  }

  var allEntries = [];
  var dupFilter = null;

  function maskNid(v) {
    var t = (v || '').trim();
    if (!t) return '';
    return '••••••••' + t.slice(-4);
  }

  async function renderDups() {
    var box = el('comp-dups');
    if (!box) return;
    try {
      var rows = await rpc('admin_competition_duplicates');
      if (!rows || !rows.length) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="adm-row"><div class="body"><h3>مشاركات مكرّرة</h3>' +
        '<p class="meta">نفس الرقم القومي في أكثر من مشاركة — ' + S.esc(String(rows.length)) + ' حالة.</p>' +
        rows.map(function (r) {
          return '<p class="meta"><strong>' + S.esc(maskNid(r.national_id)) + '</strong> · ' +
            S.esc(String(r.entries)) + ' مشاركة · ' + S.esc(r.names || '') +
            ' <button class="btn ghost" data-dup-ids="' + S.esc((r.ids || []).join(',')) + '" data-dup-label="' + S.esc(maskNid(r.national_id)) + '">اعرضها</button></p>';
        }).join('') + '</div></div>';
    } catch (e) { box.innerHTML = ''; }
  }

  function renderEntries() {
    var listBox = el('comp-entries');
    if (!listBox) return;
    var rows = allEntries;
    if (dupFilter) {
      var ids = {};
      (dupFilter.ids || []).forEach(function (i) { ids[i] = 1; });
      rows = rows.filter(function (r) { return ids[r.id]; });
    }
    var head = dupFilter
      ? '<p class="hint">مشاركات الرقم ' + S.esc(dupFilter.label || '') + ' — <button class="btn ghost" data-dup-clear="1">إظهار الكل</button></p>'
      : '';
    if (!rows.length) { listBox.innerHTML = head + '<p class="hint">لا أعمال مقدَّمة حتى الآن.</p>'; return; }
    listBox.innerHTML = head + rows.map(function (r) {
        return '<article class="adm-row" data-id="' + S.esc(r.id) + '">' +
          '<div class="body">' +
            '<h3>' + S.esc(r.work_title) + ' — ' + S.esc(r.author_name) + '</h3>' +
            '<p class="meta">' + S.esc(r.category || '') + ' · ' + S.esc(r.email || '') + ' · ' + S.esc(r.phone || '') + ' · ' + S.esc(r.status) + '</p>' +
            '<p class="meta">الرقم القومي: <span class="nid">' + S.esc(r.national_id_masked || '') + '</span></p>' +
          '</div>' +
          '<div class="acts">' +
            '<select class="comp-status" aria-label="مرحلة العمل">' +
              Object.keys(COMP_STAGES).map(function (k) {
                return '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + COMP_STAGES[k] + '</option>';
              }).join('') +
            '</select>' +
            '<button class="btn" data-cact="set-status">حفظ المرحلة</button>' +
            (r.summary_path ? '<button class="btn ghost" data-cact="file" data-path="' + S.esc(r.summary_path) + '">الملخص</button>' : '') +
            (r.work_path ? '<button class="btn ghost" data-cact="file" data-path="' + S.esc(r.work_path) + '">العمل كامل</button>' : '') +
            '<button class="btn ghost" data-cact="reveal">اعرض الرقم</button>' +
          '</div>' +
        '</article>';
    }).join('');
  }

  /* ملفات المسابقة محفوظة في مخزن خاص؛ الإدارة بتفتحها برابط موقّع مؤقت. */
  async function signedFileUrl(bucket, path) {
    await ensureToken();
    var clean = String(path || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
    var r = await fetch(S.url + '/storage/v1/object/sign/' + bucket + '/' + clean, {
      method: 'POST',
      headers: { apikey: S.key, Authorization: 'Bearer ' + session, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 600 })
    });
    var d = await r.json().catch(function () { return null; });
    if (!r.ok || !d || !d.signedURL) {
      throw new Error((d && (d.message || d.error)) || ('تعذّر فتح الملف (' + r.status + ')'));
    }
    return S.url + '/storage/v1' + d.signedURL;
  }

  var COMP_STAGES = {
    'new': 'جديد', 'read': 'مقروء', 'longlisted': 'القائمة الطويلة',
    'shortlisted': 'القائمة القصيرة', 'finalist': 'المتأهلون للنهائي',
    'rejected': 'مستبعد', 'winner': 'فائز'
  };

  var dupsBox = el('comp-dups');
  if (dupsBox) dupsBox.addEventListener('click', function (e) {
    var b = e.target.closest('[data-dup-ids]');
    if (!b) return;
    dupFilter = { label: b.getAttribute('data-dup-label'), ids: (b.getAttribute('data-dup-ids') || '').split(',').filter(Boolean) };
    renderEntries();
  });

  var compList = el('comp-entries');
  if (compList) compList.addEventListener('click', function (e) {
    if (e.target.closest('[data-dup-clear]')) { dupFilter = null; renderEntries(); }
  });

  if (compList) compList.addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-cact]');
    if (!btn) return;
    var row = btn.closest('.adm-row');
    var id = row.getAttribute('data-id');
    if (btn.getAttribute('data-cact') === 'file') {
      var path = btn.getAttribute('data-path') || '';
      if (!path) return msg('err', 'الملف غير موجود.');
      var win = window.open('', '_blank');
      btn.disabled = true;
      try {
        var url = await signedFileUrl('competition', path);
        if (win) {
          try { win.location.replace(url); } catch (e) {}
          /* لو المتصفح ساب التاب فاضية، افتح الملف في نفس الصفحة */
          setTimeout(function () {
            var blank = true;
            try { blank = win.closed || win.location.href === 'about:blank'; } catch (e) { blank = false; }
            if (blank) window.location.href = url;
          }, 1200);
        } else {
          window.location.href = url;
        }
      } catch (err) {
        if (win) win.close();
        msg('err', err.message);
      } finally { btn.disabled = false; }
      return;
    }
    if (btn.getAttribute('data-cact') === 'set-status') {
      var sel = row.querySelector('.comp-status');
      var stage = sel ? sel.value : '';
      if (!stage) return;
      btn.disabled = true;
      try {
        var res = await rpc('admin_competition_set_status', { p_id: id, p_status: stage });
        var now = res && res[0] ? res[0].status : stage;
        var meta = row.querySelector('.meta');
        if (meta) meta.textContent = meta.textContent.replace(/ · [^·]*$/, ' · ' + now);
        msg('ok', 'نُقل العمل إلى: ' + (COMP_STAGES[now] || now));
        await loadComp();
      } catch (err) { msg('err', err.message); }
      finally { btn.disabled = false; }
      return;
    }
    try {
      var one = await rpc('admin_competition_entry', { p_id: id });
      var rec = one && one[0];
      if (!rec) return msg('err', 'لم يُعثر على الطلب.');
      row.querySelector('.nid').textContent = rec.national_id || '';
      btn.remove();
    } catch (err) { msg('err', err.message); }
  });

  /* ---------- إقرأ ---------- */
  var RD_STATUS = { pending: 'بانتظار الاعتماد', approved: 'معتمد', rejected: 'مرفوض' };
  var rdRows = [];

  async function loadReading() {
    var box = el('rd-admin-list');
    if (!box) return;
    box.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    try {
      rdRows = (await rpc('admin_reading_works')) || [];
      renderReading();
    } catch (e) {
      box.innerHTML = '<p class="hint">' + S.esc(e.message) + '</p>';
    }
  }

  function renderReading() {
    var box = el('rd-admin-list');
    if (!box) return;
    if (!rdRows.length) { box.innerHTML = '<p class="hint">لا أعمال مرفوعة حتى الآن.</p>'; return; }
    var pending = rdRows.filter(function (r) { return r.status === 'pending'; }).length;
    box.innerHTML = '<p class="hint">إجمالي: <strong>' + S.esc(String(rdRows.length)) +
      '</strong> — بانتظار الاعتماد: <strong>' + S.esc(String(pending)) + '</strong></p>' +
      rdRows.map(function (r) {
        var meta = [r.work_type,
          r.word_count ? String(r.word_count) + ' كلمة' : '',
          r.printed === 'paper' ? 'مطبوع ورقيًا' : (r.printed === 'digital' ? 'منشور رقميًا' : 'غير مطبوع'),
          r.country, r.email, r.phone].filter(Boolean).map(function (x) { return S.esc(x); }).join(' · ');
        return '<article class="adm-row" data-id="' + S.esc(r.id) + '">' +
          '<div class="body">' +
            '<h3>' + S.esc(r.work_title) + ' — ' + S.esc(r.author_name) + '</h3>' +
            '<p class="meta">' + meta + '</p>' +
            '<p class="meta">الحالة: <strong>' + S.esc(RD_STATUS[r.status] || r.status) + '</strong></p>' +
            (r.blurb ? '<p class="meta">' + S.esc(r.blurb) + '</p>' : '') +
            (r.buy_url ? '<p class="meta"><a href="' + S.esc(r.buy_url) + '" target="_blank" rel="nofollow noopener">' + S.esc(r.buy_url) + '</a></p>' : '') +
          '</div>' +
          '<div class="acts">' +
            (r.file_path ? '<button class="btn ghost" data-ract="file" data-path="' + S.esc(r.file_path) + '">الملف</button>' : '') +
            (r.status !== 'approved' ? '<button class="btn" data-ract="approved">اعتماد</button>' : '') +
            (r.status !== 'rejected' ? '<button class="btn ghost" data-ract="rejected">رفض</button>' : '') +
            (r.status !== 'pending' ? '<button class="btn ghost" data-ract="pending">إرجاع للانتظار</button>' : '') +
          '</div>' +
        '</article>';
      }).join('');
  }

  var rdList = el('rd-admin-list');
  if (rdList) rdList.addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-ract]');
    if (!btn) return;
    var row = btn.closest('.adm-row');
    var id = row.getAttribute('data-id');
    var act = btn.getAttribute('data-ract');

    if (act === 'file') {
      var path = btn.getAttribute('data-path') || '';
      if (!path) return msg('err', 'الملف غير موجود.');
      var win = window.open('', '_blank');
      btn.disabled = true;
      try {
        var url = await signedFileUrl('reading', path);
        if (win) {
          try { win.location.replace(url); } catch (e) {}
          setTimeout(function () {
            var blank = true;
            try { blank = win.closed || win.location.href === 'about:blank'; } catch (e) { blank = false; }
            if (blank) window.location.href = url;
          }, 1200);
        } else {
          window.location.href = url;
        }
      } catch (err) {
        if (win) win.close();
        msg('err', err.message);
      } finally { btn.disabled = false; }
      return;
    }

    btn.disabled = true;
    try {
      await rpc('admin_reading_set_status', { p_id: id, p_status: act, p_note: null });
      msg('ok', act === 'approved' ? 'اتعتمد العمل وهيبان في صفحة إقرأ.'
        : (act === 'rejected' ? 'العمل اترفض ومش هيبان.' : 'رجع بانتظار الاعتماد.'));
      await loadReading();
    } catch (err) {
      msg('err', err.message);
      btn.disabled = false;
    }
  });

  /* ---------- لوحة النشاط ---------- */
  var DASH_LABELS = {
    open: 'مفتوح', held: 'محجوز', released: 'مفرج عنه', settled: 'مسوّى', paid: 'مدفوع',
    pending: 'قيد الانتظار', approved: 'معتمد', rejected: 'مرفوض', active: 'نشط',
    available: 'متاح', reserved: 'محجوز', void: 'ملغي', cancelled: 'ملغي', done: 'منتهي',
    paid_reader: 'قارئ مدفوع', competitor: 'متسابق', writer_role: 'كاتب',
    proofreader: 'مدقق', designer: 'مصمم', writer: 'كاتب', reader: 'قارئ',
    admin: 'إدارة', editor: 'تحرير', owner: 'مالك'
  };

  function desc(x) {
    return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function dlabel(k) { return DASH_LABELS[k] || k; }
  function dnum(v) { return Number(v || 0).toLocaleString('ar-EG'); }
  function dmoney(v) {
    var n = Number(v || 0) / 100;
    /* عزل اتجاه الرقم بحرفَي LRI/PDI بدل HTML، عشان يشتغل جوه النص العادي كمان */
    return '\u2066' + n.toLocaleString('ar-EG', { maximumFractionDigits: 2 }) + '\u2069 ج.م';
  }
  function dline(k, v, cls) {
    return '<div class="dash-line' + (cls ? ' ' + cls : '') + '"><span class="k">' + desc(k) + '</span><span class="v">' + v + '</span></div>';
  }
  /* الديمو والحقيقي جنب بعض في كل كارت: الفرق = الإجمالي ناقص الديمو */
  function dsplit(o, label) {
    if (!o) return '';
    var all = Number(o.all || 0), demo = Number(o.demo || 0);
    var real = Math.max(0, all - demo);
    return dline(label || 'حقيقي · ديمو', desc(dnum(real) + ' · ' + dnum(demo)));
  }
  function dstamp(v) {
    if (!v) return '—';
    try {
      return new Date(v).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return '—'; }
  }
  function dcard(title, lines) {
    return '<div class="dash-card"><h3>' + desc(title) + '</h3>' + lines.join('') + '</div>';
  }
  function dgroup(obj, fmt) {
    var keys = Object.keys(obj || {});
    if (!keys.length) return [];
    return keys.map(function (k) {
      var o = obj[k] || {};
      var val = (typeof o === 'object') ? (fmt === 'money' ? dmoney(o.sum) : dnum(o.count)) : (fmt === 'money' ? dmoney(o) : dnum(o));
      var sub = (typeof o === 'object' && fmt !== 'money') ? '' : (typeof o === 'object' && o.count ? ' · ' + dnum(o.count) : '');
      return dline(dlabel(k), desc(val + sub));
    });
  }

  async function loadDash() {
    var root = el('dash-root');
    if (!root || root.getAttribute('data-loaded') === '1') return;
    root.innerHTML = '<p class="hint">جارٍ التحميل…</p>';
    try {
      var d = await rpc('admin_dashboard', {});
      var sp = {}, sv = {};
      try { sp = (await rpc('admin_demo_split', {})) || {}; } catch (e) { sp = {}; }
      try { sv = (await rpc('admin_site_visits', {})) || {}; } catch (e) { sv = {}; }
      var m = d.money || {}, a = d.accounts || {}, r = d.reading || {}, c = d.competition || {}, n = d.content || {};
      var cards = [];
      cards.push(dcard('المال', [
        dline('الدخل', dmoney(m.income), 'big'),
        dline('المصروف', dmoney(m.expense)),
        dline('الصافي', dmoney(m.net)),
        dline('دفتر الحساب', '<span class="v muted">' + dnum(Object.keys(m.ledger || {}).reduce(function (s, k) { return s + (m.ledger[k].count || 0); }, 0)) + '</span>')
      ].concat(dgroup(m.ledger, 'money')).concat(dgroup(m.withdrawals, 'money'))));
      cards.push(dcard('الزوار', [
        dline('زوار ٢٤ ساعة', dnum(sv.visitors_24h), 'big'),
        dline('زيارات ٢٤ ساعة', dnum(sv.visits_24h)),
        dline('صفحات ٢٤ ساعة', dnum(sv.views_24h)),
        dline('زوار ٧ أيام', dnum(sv.visitors_7d)),
        dline('زيارات ٧ أيام', dnum(sv.visits_7d)),
        dline('صفحات ٧ أيام', dnum(sv.views_7d)),
        dline('آخر تحديث', '<span class="v muted">' + desc(dstamp(sv.updated_at)) + '</span>')
      ]));
      cards.push(dcard('الحسابات', [
        dline('إجمالي', dnum(a.total), 'big'),
        dline('كتّاب', dnum(a.writers)),
        dline('ملاك حسابات', dnum(a.owners)),
        dline('جديد ٧ أيام', dnum(a.new7)),
        dline('جديد ٣٠ يوم', dnum(a.new30)),
        dsplit(sp.accounts, 'حسابات حقيقي · ديمو')
      ].concat(dgroup(a.roles))));
      cards.push(dcard('القراءة', [
        dline('أعمال', dnum(r.books), 'big'),
        dline('نشطة', dnum(r.active)),
        dline('صفحات', dnum(r.pages)),
        dline('ميزانيات', dmoney(r.budget)),
        dline('مسوّاة', dnum(r.settled)),
        dsplit(sp.reading, 'أعمال حقيقي · ديمو')
      ]));
      cards.push(dcard('المسابقة', [
        dline('مشاركات', dnum(c.entries), 'big'),
        dline('معتمدة', dnum(c.approved)),
        dline('قيد المراجعة', dnum(c.pending)),
        dline('مرفوضة', dnum(c.rejected)),
        dsplit(sp.competition, 'مشاركات حقيقي · ديمو')
      ]));
      cards.push(dcard('المحتوى', [
        dline('روايات', dnum(n.novels), 'big'),
        dline('مراجعات', dnum(n.reviews)),
        dline('مراجعات معلقة', dnum(n.reviews_pending)),
        dline('اقتباسات', dnum(n.quotes)),
        dline('مسودات الكاتب', dnum(n.works)),
        dline('فصول', dnum(n.chapters)),
        dline('أعمال إقرأ', dnum(n.reading_works)),
        dline('إقرأ معلقة', dnum(n.reading_pending)),
        dsplit(sp.reviews, 'مراجعات حقيقي · ديمو'),
        dsplit(sp.works, 'مسودات حقيقي · ديمو'),
        dsplit(sp.chapters, 'فصول حقيقي · ديمو')
      ]));
      root.innerHTML = '<div class="dash-grid">' + cards.join('') + '</div>';
      root.setAttribute('data-loaded', '1');
    } catch (e) {
      root.innerHTML = '<p class="hint">' + desc(e.message) + '</p>';
    }
  }

  /* ---------- بدء ---------- */
  (async function start() {
    if (!session) return;
    /* البوابة الأول: أي حساب مش إداري (أو جلسة قديمة/منتهية) لازم يشوف رسالة،
       مش صفحة فاضية على البوابة من غير كلمة. open() بتتولى المسح والعرض. */
    await open();
    if (session) loadDash();
  })();
})();
