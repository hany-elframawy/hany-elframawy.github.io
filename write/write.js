/* مساحة الكاتب — phase one.
   Static page + Supabase. Manuscript text is readable only by its owner:
   every table is gated by row-level security on owner_id = auth.uid(),
   and the admin path is an aggregate RPC that never returns text.
   All user text reaches the DOM through esc()/h``, never as raw HTML. */
(function () {
  'use strict';

  var SB_URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var SB_KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  /* The key is pinned, not derived, so the stored session cannot move when
     the library changes how it builds the key. A reload reads the same slot. */
  var SB_STORE = 'sb-yjvwpdsirrdfumobttne-auth-token';
  var sb = window.supabase.createClient(SB_URL, SB_KEY, {
    auth: {
      persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
      storageKey: SB_STORE
    }
  });

  /* The session as it sits in storage, read without waiting on the library.
     A refresh must never land on the sign-in form while this exists: on some
     mobile browsers the library's lock times out on load and getSession()
     answers null even though the session is right there in storage. */
  function storedSession() {
    try {
      var raw = localStorage.getItem(SB_STORE);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || !s.access_token || !s.refresh_token) return null;
      return s;
    } catch (e) { return null; }
  }
  var signedOutOnPurpose = false;

  var app = document.getElementById('app');
  var LS = 'egw:draft:';
  var RESC = 'egw:rescued:';
  var S = {
    session: null, profile: null, admin: false, regOpen: false,
    works: [], work: null, chapters: [], ch: null, chBody: '',
    dirty: false, saving: false, conflict: null, recovery: null,
    offline: !navigator.onLine, pendingWork: false, lastSavedAt: null,
    proof: null, proofreader: false, staffAdmin: false, staff: null,
    sel: null, quote: null, job: null, jobText: [], jobCh: null, jobDirty: false,
    pool: null, myJobs: null, myRating: null, reports: null, ratings: null
  };
  var saveTimer = null, mirrorTimer = null, retryTimer = null;

  /* Work types. Each one carries its own face, size and line spacing,
     because a screenplay set in a novel's face is unusable. Every face
     below is an OFL Google font: free to use and to ship. */
  /* Six types, one card each when a work is created. The type is chosen by
     the writer and stored on the work; it is never read off the title, and it
     can be changed later without touching a letter of what was written. */
  /* A work always has a name. If the writer leaves it empty we say so in
     words, instead of inventing a title or showing a blank line. */
  var NO_NAME = 'عمل بلا اسم';
  function workName(v) { var t = (v == null ? '' : String(v)).trim(); return t || NO_NAME; }

  var KINDS = {
    novel:       { label: 'رواية', unit: 'الفصل الأول', face: 'naskh', size: 20, line: 2.0,
                   blurb: 'حكاية واحدة طويلة، فصول ورا بعض.', hint: '' },
    series:      { label: 'سلسلة روايات', unit: 'الكتاب الأول — الفصل الأول', face: 'naskh', size: 20, line: 2.0,
                   blurb: 'أكتر من كتاب في عالم واحد. العمل هنا السلسلة كلها.',
                   hint: ' السلسلة بتتكتب كعمل واحد: «الكتاب الأول — الفصل الأول»، وبعدين فصول الكتاب الأول، وبعدها «الكتاب الثاني — الفصل الأول».' },
    short_story: { label: 'قصة قصيرة', unit: 'القصة الأولى', face: 'amiri', size: 19, line: 1.95,
                   blurb: 'قصة واحدة، أو مجموعة قصص في ملف واحد.', hint: '' },
    screenplay:  { label: 'سيناريو فيلم', unit: 'المشهد الأول', face: 'plex', size: 17, line: 1.7,
                   blurb: 'فيلم واحد. كل فصل هنا مشهد.',
                   hint: ' السيناريو بيطلع بخط السيناريو وحجمه وتباعده، لكن من غير تنسيق عناصر السيناريو (سلاگلاين، أسماء المتكلمين، إندنتات الحوار) — ده لسه مش مبني.' },
    tv_series:   { label: 'مسلسل', unit: 'الحلقة الأولى', face: 'plex', size: 17, line: 1.7,
                   blurb: 'مسلسل. كل فصل هنا حلقة.',
                   hint: ' المسلسل بيتكتب كعمل واحد وكل حلقة فصل. ونفس ملاحظة السيناريو: تنسيق عناصر السيناريو لسه مش مبني.' },
    nonfiction:  { label: 'كتاب غير روائي', unit: 'المقدمة', face: 'naskh', size: 20, line: 2.0,
                   blurb: 'كتاب فكري أو علمي أو مقال طويل، فصول ومواضيع.', hint: '' }
  };
  var FACES = [
    ['naskh', 'نسخ — Noto Naskh Arabic'],
    ['amiri', 'أميري — Amiri'],
    ['plex', 'IBM Plex Sans Arabic'],
    ['system', 'جورجيا — Times New Roman']
  ];

  /* ---------------- helpers ---------------- */
  function raw(s) { return { __raw: String(s) }; }
  function esc(v) {
    if (v == null) return '';
    if (typeof v === 'object' && v.__raw !== undefined) return v.__raw;
    return String(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function h(strings) {
    var vals = Array.prototype.slice.call(arguments, 1), out = '';
    for (var i = 0; i < strings.length; i++) {
      out += strings[i];
      if (i < vals.length) out += esc(vals[i]);
    }
    return out;
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  /* A service is priced by its own unit. Showing a per-work price as a
     per-100-words rate multiplies a cover by the length of the manuscript. */
  var SVC_UNIT = { proofreading: 'word', article_proofreading: 'word', editorial: '1000_words',
                   analysis: 'work', cover_design: 'work', cover_revision: 'work' };
  /* The floor is a real number on the rate row. When it is what decided the
     price, the writer is told so, instead of seeing a total that does not match
     the words he wrote. */
  function unitsOf(service, words) {
    return SVC_UNIT[service] === 'work' ? 1
      : SVC_UNIT[service] === '1000_words' ? Math.max(1, Math.ceil((words || 0) / 1000))
      : (words || 0);
  }
  /* quote_service calls the net client_net, quote_proof calls it client_total.
     Both are the writer's net before VAT, so read whichever the call returned. */
  function netOf(q) {
    if (!q) return 0;
    return q.client_net != null ? q.client_net : (q.client_total || 0);
  }
  function floorApplies(service, q) {
    if (!q || !q.word_count) return false;
    return netOf(q) > (q.client_price_per_word || 0) * unitsOf(service, q.word_count);
  }
  function floorNote(service, q) {
    if (!floorApplies(service, q)) return '';
    return '<span class="price-note">الحد الأدنى للخدمة ' + egp(netOf(q)) + ' — الطلب أصغر من إن السعر يتحسب بالكلمة.</span>';
  }

  function rateLine(service, perUnit) {
    var u = SVC_UNIT[service] || 'word';
    if (u === 'work') return egp(perUnit) + ' للعمل';
    if (u === '1000_words') return egp(perUnit) + ' لكل 1000 كلمة';
    return egp(perUnit) + ' للكلمة';
  }
  function amountLine(service, perUnit, words) {
    var u = SVC_UNIT[service] || 'word';
    if (u === 'work') return rateLine(service, perUnit);
    if (u === '1000_words') {
      var units = Math.max(1, Math.ceil((words || 0) / 1000));
      return num(units) + ' × ' + rateLine(service, perUnit);
    }
    return num(words) + ' كلمة × ' + rateLine(service, perUnit);
  }
  function num(n) {
    try { return new Intl.NumberFormat('ar-EG').format(n || 0); } catch (e) { return String(n || 0); }
  }
  function egp(piastres) {
    var n = (Number(piastres) || 0) / 100;
    try {
      /* Arabic-Indic digits, but ASCII separators: the Arabic decimal and
         group marks are almost invisible, and a reader takes ١٬٠٠٥٫٦٤ for a
         six-figure sum. One rule for every money figure on every screen. */
      /* Arabic-Indic digits with an ASCII comma and point. A whole amount
         drops its ".00": a point between digits at this size is invisible, and
         "٣٤٢.٠٠" then reads as 34200. */
      return new Intl.NumberFormat('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
        .format(n).replace(/\u066C/g, ',').replace(/\u066B/g, '.') + ' ج.م';
    } catch (e) { return n.toFixed(2) + ' ج.م'; }
  }
  function when(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return '—'; }
  }
  function toast(text, bad) {
    var box = document.getElementById('toast');
    if (!box) return;
    box.textContent = text;
    box.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { box.className = 'toast'; }, 4200);
  }
  function counts(t) {
    t = t || '';
    var cleaned = t.replace(/[\u0640\u200b-\u200f\ufeff]/g, '');
    var m = cleaned.match(/[^\s]+/g);
    return { words: m ? m.length : 0, chars: t.replace(/\s/g, '').length };
  }
  function msgFor(err) {
    var m = (err && (err.message || err.error_description || err.msg)) || '';
    if (/not_admin/.test(m)) return 'الأمر ده للمالك بس.';
    if (/not_your_role/.test(m)) return 'الوظيفة دي مش لحسابك — الدور اللي عندك مش هو اللي الخدمة دي بتطلبه.';
    if (/not_a_proofreader/.test(m)) return 'الوظيفة دي مش لحسابك — الدور اللي عندك مش هو اللي الخدمة دي بتطلبه.';
    if (/rate_limited/.test(m)) return 'محاولات كتير. استنى دقيقة وحاول تاني.';
    if (/Invalid login credentials|invalid_grant/i.test(m)) return 'الإيميل أو كلمة السر غلط.';
    if (/already registered|user_already_exists/i.test(m)) return 'الإيميل ده متسجل قبل كده.';
    if (/weak_password|Password should be at least/i.test(m)) return 'كلمة السر قصيرة. خليها ٨ حروف على الأقل.';
    if (/signups? not allowed|signup_disabled|Signups not allowed/i.test(m)) return 'التسجيل مقفول دلوقتي.';
    if (/username_taken/.test(m)) return 'اسم المستخدم ده محجوز.';
    if (/invalid_username/.test(m)) return 'اسم المستخدم: حروف إنجليزي صغيرة وأرقام و_ من ٣ لـ٢٤.';
    if (/row-level security|permission denied|42501/i.test(m)) return 'مش مسموح بالعملية دي.';
    if (/JWT|jwt|session/i.test(m)) return 'انتهت الجلسة. سجّل الدخول تاني.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'النت قطع. اللي كتبته محفوظ على الجهاز.';
    return 'حصل خطأ. جرّب تاني.';
  }

  /* ---------------- auth ---------------- */
  async function loadProfile() {
    S.profile = null; S.admin = false;
    if (!S.session) return;
    var r = await sb.from('profiles').select('id,username,display_name,bio,country')
      .eq('id', S.session.user.id).maybeSingle();
    S.profile = r.data || null;
    if (S.profile) {
      var a = await sb.rpc('is_admin');
      S.admin = a.data === true;
      var pr = await sb.rpc('has_role', { p_role: 'proofreader' });
      S.proofreader = pr.data === true;
      var sa = await sb.rpc('is_staff_admin');
      S.staffAdmin = sa.data === true || S.admin;
    }
  }

  async function signOut() {
    signedOutOnPurpose = true;
    await flushSave(true);
    await sb.auth.signOut();
    S.session = null; S.profile = null; S.admin = false;
    S.work = null; S.chapters = []; S.ch = null;
    location.hash = '#/';
    render();
  }

  /* ---------------- chrome ---------------- */
  function chrome() {
    var nav = document.getElementById('nav');
    if (!nav) return;
    var out = h`<a href="../index.html">الموقع</a><a href="../market/index.html">سوق السيناريوهات</a>`;
    if (S.session) {
      out += h`<a href="#/">مساحتي</a>`;
      if (S.proofreader) out += h`<a href="#/staff">الشغل</a>`;
      if (S.staffAdmin) out += h`<a href="#/stats">النشاط</a>`;
      out += h`<a href="#/services">الخدمات</a>`;
      out += h`<a href="#/contact">بياناتي</a>`;
      out += h`<a href="#" data-act="logout">خروج</a>`;
    }
    nav.innerHTML = out;
  }

  /* ---------------- routing ---------------- */
  function route() {
    var hash = location.hash.replace(/^#\/?/, '');
    var parts = hash.split('/').filter(Boolean);
    if (!S.session) return renderGate();
    if (!S.profile) return renderNoProfile();
    if (parts[0] === 'w' && parts[1]) return renderEditor(parts[1]);
    if (parts[0] === 'profile') return renderNoProfile();
    if (parts[0] === 'staff') return renderStaff();
    if (parts[0] === 'job' && parts[1]) return renderJob(parts[1]);
    if (parts[0] === 'stats') return renderStats();
    if (parts[0] === 'contact') return renderContact();
    if (parts[0] === 'services') return renderCatalogue();
    return renderWorks();
  }

  function render() { route(); }

  /* ---------------- gate ---------------- */
  function renderGate() {
    var reg = S.regOpen;
    /* a sign-in link may carry the username, never the password */
    var qs = new URLSearchParams(location.search);
    var pre = qs.get('u') || qs.get('email') || qs.get('username') || '';
    app.innerHTML = h`<div class="wrap"><div class="gate">
      <h1>مساحة الكاتب</h1>
      <p class="lede">مكان خاص تكتب فيه روايتك فصلاً فصلاً، ويُحفظ أولاً بأول، وتصدّره ملف وورد جاهزًا. اللي بتكتبه لا يقرأه أحد غيرك.</p>
      ${raw(reg ? '' : '<div class="closed"><b>الحساب بالدعوة بس.</b><br>لو وصلك لينك دعوة على إيميلك، كمّل التسجيل منه وحدد كلمة السر، وبعدها سجّل الدخول هنا. لو محتاج دعوة اكتب لنا على hany.r.elframawy@gmail.com.</div>')}
      <div class="card">
        <form data-form="login" autocomplete="on">
          <div class="field">
            <label for="lg-id">الإيميل أو اسم المستخدم</label>
            <input id="lg-id" type="text" name="identifier" autocomplete="username" value="${pre}" required>
          </div>
          <div class="field">
            <label for="lg-pw">كلمة السر</label>
            <input id="lg-pw" type="password" name="password" autocomplete="current-password" required>
          </div>
          <div class="actions">
            <button type="submit">دخول</button>
            <span class="fine">نسيت كلمة السر؟ اكتب لنا على hany.r.elframawy@gmail.com</span>
          </div>
        </form>
      </div>
      <p class="fine">الحساب واحد للموقع كله: مساحة الكاتب وسوق السيناريوهات.${raw(reg ? ' <a href="../market/index.html#/signup">مفيش حساب؟ اعمل واحد من السوق.</a>' : ' <span>الدخول بالدعوة.</span>')}</p>
    </div></div>`;
    chrome();
  }

  /* ---------------- works list ---------------- */
  async function loadWorks() {
    S.worksError = null;
    var r = await sb.from('works')
      .select('id,title,subtitle,kind,created_at,updated_at,last_wrote_at')
      .order('updated_at', { ascending: false });
    if (r.error) { S.worksError = r.error; S.works = []; return; }
    S.works = r.data || [];
    var meta = await sb.from('chapters').select('id,work_id,word_count,title');
    var agg = {};
    (meta.data || []).forEach(function (c) {
      var a = agg[c.work_id] || (agg[c.work_id] = { n: 0, words: 0 });
      a.n++; a.words += c.word_count || 0;
    });
    S.works.forEach(function (w) { w._n = (agg[w.id] || {}).n || 0; w._words = (agg[w.id] || {}).words || 0; });
  }

  async function renderWorks() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    await loadWorks();
    if (S.worksError) {
      app.innerHTML = h`<div class="wrap"><div class="panel"><h2>مش قادر أفتح مساحتك دلوقتي</h2>
        <p class="hint">جرّب تحديث الصفحة. لو المشكلة فضلت، ابعت لنا على hany.r.elframawy@gmail.com ومفيش حاجة من اللي كتبته بتضيع.</p></div></div>`;
      chrome();
      return;
    }
    var body = S.works.length ? raw(h`<ul class="works">${raw(S.works.map(function (w) {
      return h`<li class="work-card">
        <div class="meta">
          <h2>${w.title}</h2>
          <div class="sub">${kindName(w.kind)} · ${w._n ? num(w._n) + ' فصل · ' + num(w._words) + ' كلمة' : 'فاضي'} · آخر كتابة ${when(w.last_wrote_at || w.updated_at)}</div>
        </div>
        <div class="acts">
          <button type="button" data-act="open" data-id="${w.id}">افتح</button>
          <button type="button" class="ghost small" data-act="del-work" data-id="${w.id}" data-title="${w.title}">حذف</button>
        </div>
      </li>`;
    }).join(''))}</ul>`) : raw('<div class="empty"><p>مفيش عمل لسه. ابدأ واحد جديد واكتب أول فصل.</p></div>');

    app.innerHTML = h`<div class="wrap">
      <div class="ws-head">
        <div>
          <h1>مساحتي</h1>
          <p>${S.profile ? 'أهلاً ' + S.profile.display_name : ''} · أعمالك محفوظة على السيرفر ومربوطة بحسابك وحده.</p>
        </div>
        <div><button type="button" data-act="new-work">عمل جديد</button></div>
      </div>
      ${body}
    </div>`;
    chrome();
  }

  /* ---------------- editor ---------------- */
  async function openWork(id) {
    var wr = await sb.from('works').select('*').eq('id', id).maybeSingle();
    if (!wr.data) { toast('العمل ده مش موجود.', true); location.hash = '#/'; return; }
    S.work = wr.data;
    var cr = await sb.from('chapters').select('id,title,position,word_count,char_count,rev,updated_at')
      .eq('work_id', id).order('position', { ascending: true }).order('created_at', { ascending: true });
    S.chapters = cr.data || [];
    if (!S.chapters.length) await addChapter(true);
    renderEditorView();
    await openChapter(S.chapters[0].id);
    loadProof();
  }

  function renderEditor(id) {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    openWork(id).then(function () { chrome(); });
  }

  function renderEditorView() {
    var w = S.work;
    var total = S.chapters.reduce(function (a, c) { return a + (c.word_count || 0); }, 0);
    app.innerHTML = h`<div class="wrap">
      <div class="ws" id="ws">
        <aside class="ws-side">
          <div class="side-top">
            <a class="back" href="#/">→ كل الأعمال</a>
            <div class="work-title" id="work-title">${workName(w.title)}</div>
            <div class="side-meta" id="work-meta">${num(S.chapters.length)} فصل${total ? ' · ' + num(total) + ' كلمة' : ''}</div>
          </div>
          <ul class="chap-list" id="chap-list"></ul>
          <div class="side-foot">
            <button type="button" class="ghost small" data-act="add-chapter">+ فصل</button>
            <button type="button" class="ghost small" data-act="toggle-chapters" id="ch-toggle">الفصول</button>
          </div>
        </aside>
        <section class="ws-main">
          <div class="work-name">
            <label for="work-name">اسم العمل</label>
            <input id="work-name" type="text" maxlength="160" value="${esc(w.title === NO_NAME ? '' : w.title)}"
                   placeholder="اسم العمل" autocomplete="off">
            <span class="hint">الاسم ده هو اللي يظهر في قائمة أعمالك، وفي اختيار العمل في الخدمات، وعلى ملف الوورد اللي بتصدّره.</span>
            <span class="work-kind-line">نوع العمل: <b id="work-kind">${(KINDS[w.kind] || {}).label || ''}</b> — بيتغيّر من بره المحرر، من شاشة النوع.</span>
          </div>
          <div class="toolbar" id="toolbar">
            <button type="button" class="ghost small only-mobile" data-act="toggle-chapters">الفصول</button>
            <div class="grp">
              <button type="button" class="ghost icon" data-act="bold" title="غامق (Ctrl+B)"><b>غ</b></button>
              <button type="button" class="ghost icon" data-act="italic" title="مائل (Ctrl+I)"><i>م</i></button>
              <button type="button" class="ghost icon" data-act="sep" title="فاصل مشهد">* * *</button>
            </div>
            <div class="sep"></div>
            <div class="grp">
              <button type="button" class="ghost icon only-wide" data-act="rename-chapter" title="تغيير اسم الفصل">اسم</button>
              <button type="button" class="ghost icon" data-act="move-up" title="فصل لفوق">↑</button>
              <button type="button" class="ghost icon" data-act="move-down" title="فصل لتحت">↓</button>
              <button type="button" class="ghost icon danger" data-act="del-chapter" title="حذف الفصل">حذف</button>
            </div>
            <div class="spacer"></div>
            <span class="counts" id="counts"></span>
            <span class="save-state" id="save-state"></span>
          </div>
          <p class="save-note">بيتحفظ تلقائيًا كل ثانية تقريبًا. أسوأ حالة ممكنة: أقل من ثانية من الكتابة، لو المتصفح اتقفل فجأة من غير أي إشارة.</p>
          <div id="recover"></div>
          <div class="chap-head"><input class="chap-title-input" id="chap-title" type="text" aria-label="عنوان الفصل"></div>
          <textarea class="editor" id="editor" spellcheck="true" lang="ar" dir="rtl" placeholder="اكتب هنا…"></textarea>
          <div class="typo" id="typo">
            <div class="typo-row">
              <label>الخط
                <select id="t-face">${raw(FACES_OPTS())}</select>
              </label>
              <label>الحجم
                <input id="t-size" type="range" min="16" max="30" step="1">
              </label>
              <label>تباعد السطور
                <input id="t-line" type="range" min="1.6" max="2.6" step="0.1">
              </label>
            </div>
            <p class="typo-note" id="typo-note"></p>
            <div class="typo-acts">
              <button type="button" class="ghost small" data-act="export-work">تصدير العمل Word</button>
              <button type="button" class="ghost small" data-act="export-chapter">تصدير الفصل Word</button>
            </div>
          </div>
        </section>
      </div>
      <div id="proofbox"></div>
      <div id="report-view" class="panel" style="display:none"></div>
    </div>`;
    applyTypo();
    renderChapterList();
  }

  function renderChapterList() {
    var list = $('#chap-list');
    if (!list) return;
    list.innerHTML = S.chapters.map(function (c, i) {
      var cur = S.ch && S.ch.id === c.id;
      return h`<li><button type="button" class="chap-btn" data-act="pick-chapter" data-id="${c.id}" aria-current="${cur ? 'true' : 'false'}">
        <span class="ct">${c.title}</span>
        <span class="cw">${c.word_count ? num(c.word_count) + ' كلمة' : 'لسه فاضي'}</span>
      </button></li>`;
    }).join('');
    var meta = $('#work-meta');
    if (meta) {
      var total = S.chapters.reduce(function (a, c) { return a + (c.word_count || 0); }, 0);
      meta.textContent = num(S.chapters.length) + ' فصل' + (total ? ' · ' + num(total) + ' كلمة' : '');
    }
  }

  function kindName(k) { return (KINDS[k] || {}).label || k || '—'; }

  /* One screen, two things: the six types for a new work, and the works he
     already has, by their own names, so opening one never goes back through
     the type choice. */
  function kindCards(mode, workId) {
    var act = mode === 'retype' ? 'apply-retype' : 'pick-kind';
    return Object.keys(KINDS).map(function (k) {
      var v = KINDS[k];
      return '<button type="button" class="kind-card" data-act="' + act + '" data-kind="' + k + '"' +
        (workId ? ' data-id="' + esc(workId) + '"' : '') + '>'
        + '<span class="kc-name">' + esc(v.label) + '</span>'
        + '<span class="kc-blurb">' + esc(v.blurb) + '</span>'
        + '<span class="kc-unit">يبدأ بـ: ' + esc(v.unit) + '</span>'
        + '</button>';
    }).join('');
  }

  function openKindPicker() {
    var old = $('#kindpick');
    if (old) { old.scrollIntoView({ block: 'center' }); return; }
    var works = (S.works || []);
    var worksHtml = works.length ? '<div class="pick-works">' + works.map(function (w) {
      return '<div class="pick-work">' +
        '<button type="button" class="pick-open" data-act="open-work" data-id="' + esc(w.id) + '">' +
          '<span class="pw-name">' + esc(workName(w.title)) + '</span>' +
          '<span class="pw-meta">' + esc((KINDS[w.kind] || {}).label || '') + ' · ' +
            (w._n ? num(w._n) + ' فصل · ' + num(w._words) + ' كلمة' : 'لسه فاضي') + '</span>' +
        '</button>' +
        '<button type="button" class="ghost small" data-act="retype-work" data-id="' + esc(w.id) + '">تغيير النوع</button>' +
      '</div>';
    }).join('') + '</div>'
      : '<p class="hint">مفيش أعمال لسه.</p>';

    var box = document.createElement('div');
    box.className = 'kindpick';
    box.id = 'kindpick';
    box.innerHTML = '<div class="kindpick-in">'
      + '<h2>أعمالك</h2>'
      + '<p class="hint">افتح عمل من هنا على طول. نوع العمل بيتغيّر من الشاشة دي، مش من جوه المحرر.</p>'
      + worksHtml
      + '<h2 style="margin-top:22px">عمل جديد</h2>'
      + '<p class="hint">اختار النوع الأول، وبعدها اسم العمل. الاختيار بيظبط شكل المساحة وأول وحدة في العمل، وتقدر تغيّره بعدين من الشاشة دي من غير ما يتغيّر حرف كتبته.</p>'
      + '<div class="kind-grid">' + kindCards('new', null) + '</div>'
      + '<div class="kindpick-foot"><button type="button" class="ghost" data-act="close-kind">إلغاء</button></div>'
      + '</div>';
    document.body.appendChild(box);
  }

  /* Re-typing an existing work: said plainly, and the text is untouched —
     only the work's kind and its typesetting change. */
  function retypeScreen(workId) {
    var w = (S.works || []).filter(function (x) { return x.id === workId; })[0];
    var box = $('#kindpick');
    if (!box || !w) return;
    box.querySelector('.kindpick-in').innerHTML =
      '<h2>تغيير نوع «' + esc(workName(w.title)) + '»</h2>'
      + '<p class="hint">النوع الحالي: <b>' + esc((KINDS[w.kind] || {}).label || '—') + '</b>. ' +
        'لو غيّرته، النص كله بيفضل زي ما هو بنفس الكلمات، واللي بيتغيّر هو شكل المساحة وأول وحدة فيها. مفيش حرف بيضيع.</p>'
      + '<div class="kind-grid">' + kindCards('retype', workId) + '</div>'
      + '<div class="kindpick-foot"><button type="button" class="ghost" data-act="open-kind">رجوع</button></div>';
  }

  async function applyRetype(workId, kind) {
    var k = KINDS[kind];
    if (!k) return;
    var r = await sb.from('works')
      .update({ kind: kind, typeface: k.face, font_size: k.size, line_height: k.line })
      .eq('id', workId);
    if (r.error) { toast(msgFor(r.error), true); return; }
    var w = (S.works || []).filter(function (x) { return x.id === workId; })[0];
    if (w) { w.kind = kind; w.typeface = k.face; }
    var box = $('#kindpick');
    if (box) box.remove();
    toast('بقى ' + k.label + '. النص زي ما هو.');
    location.hash = '#/w/' + workId;
    if (S.work && S.work.id === workId) render();
  }

  /* Type first, then the name: the work is not created until both are known,
     so nothing is ever born called "new work". */
  function askWorkName(kind) {
    var k = KINDS[kind] || KINDS.novel;
    var box = $('#kindpick');
    if (!box) return;
    box.querySelector('.kindpick-in').innerHTML =
      '<h2>' + esc(k.label) + '</h2>' +
      '<p class="hint">إيه اسم العمل؟ ده الاسم اللي هيظهر في قائمة أعمالك وفي اختيار العمل في الخدمات وعلى ملف الوورد. تقدر تغيّره بعدين من جوه العمل.</p>' +
      '<div class="field"><label for="new-work-name">اسم العمل</label>' +
      '<input id="new-work-name" type="text" maxlength="160" placeholder="مثال: يويافينيا" autocomplete="off"></div>' +
      '<div class="kindpick-foot"><button type="button" class="ghost" data-act="close-kind">إلغاء</button>' +
      '<button type="button" data-act="create-work" data-kind="' + esc(kind) + '">ابدأ الكتابة</button></div>';
    var inp = $('#new-work-name');
    if (inp) { inp.focus(); inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); createWork(kind); } }); }
  }

  async function createWork(kind) {
    var k = KINDS[kind] || KINDS.novel;
    if (S.creating) return;
    var nameEl = $('#new-work-name');
    var title = workName(nameEl ? nameEl.value : '');
    S.creating = true;
    var r = await sb.from('works').insert({
      owner_id: S.session.user.id, title: title, kind: kind,
      typeface: k.face, font_size: k.size, line_height: k.line
    }).select('id').maybeSingle();
    S.creating = false;
    if (r.error) { toast(msgFor(r.error), true); return; }
    S.pendingUnit = k.unit;
    var kp = $('#kindpick');
    if (kp) kp.remove();
    location.hash = '#/w/' + r.data.id;
  }

  function FACES_OPTS() {
    return FACES.map(function (f) {
      return '<option value="' + f[0] + '">' + esc(f[1]) + '</option>';
    }).join('');
  }

  function applyTypo() {
    var ed = $('#editor');
    if (!ed || !S.work) return;
    ed.setAttribute('data-face', S.work.typeface || 'naskh');
    ed.style.fontSize = (S.work.font_size || 20) + 'px';
    ed.style.lineHeight = String(S.work.line_height || 2);
    var kindTag = $('#work-kind');
    if (kindTag) kindTag.textContent = (KINDS[S.work.kind] || {}).label || '';
    if ($('#t-face')) $('#t-face').value = S.work.typeface || 'naskh';
    if ($('#t-size')) $('#t-size').value = S.work.font_size || 20;
    if ($('#t-line')) $('#t-line').value = S.work.line_height || 2;
    var note = $('#typo-note');
    if (note) {
      var base = 'الخط والحجم والتباعد بيتنقلوا لملف الوورد زي ما هما هنا. ولو الخط مش متسطب على جهاز اللي هيفتح الملف، وورد بيستبدله بخط تاني — الحجم والتباعد بيفضلوا زي ما هما.';
      note.textContent = base + ((KINDS[S.work.kind] || {}).hint || '');
    }
  }

  /* ---------------- chapters ---------------- */
  async function addChapter(silent) {
    await flushSave(true);
    var maxPos = S.chapters.length ? Math.max.apply(null, S.chapters.map(function (c) { return c.position; })) : -1;
    var first = S.pendingUnit || 'فصل جديد';
    S.pendingUnit = null;
    var r = await sb.from('chapters').insert({
      work_id: S.work.id, owner_id: S.session.user.id,
      title: first, body: '', position: maxPos + 1
    }).select('id,title,position,word_count,char_count,rev,updated_at').maybeSingle();
    if (r.error) { toast(msgFor(r.error), true); return null; }
    S.chapters.push(r.data);
    if (!silent) {
      renderChapterList();
      await openChapter(r.data.id);
      var t = $('#chap-title');
      if (t) { t.focus(); t.select(); }
    }
    return r.data;
  }

  async function openChapter(id) {
    await flushSave(true);
    clearRecover();
    var r = await sb.from('chapters').select('id,title,body,rev,word_count,char_count')
      .eq('id', id).maybeSingle();
    if (!r.data) { toast('الفصل ده مش موجود.', true); return; }
    S.ch = { id: r.data.id, title: r.data.title };
    S.chBody = r.data.body || '';
    S.rev = r.data.rev || 0;
    S.dirty = false;
    var ed = $('#editor'), ti = $('#chap-title');
    if (ed) ed.value = S.chBody;
    if (ti) ti.value = S.ch.title;
    setSaveState('saved', 'محفوظ');
    updateCounts();
    renderChapterList();
    checkDraft();
    if (window.innerWidth <= 820 && $('#ws')) $('#ws').classList.remove('show-chapters');
  }

  function updateCounts() {
    var ed = $('#editor'), box = $('#counts');
    if (!ed || !box) return;
    var c = counts(ed.value);
    var total = S.chapters.reduce(function (a, x) {
      return a + (S.ch && x.id === S.ch.id ? c.words : (x.word_count || 0));
    }, 0);
    box.textContent = num(c.words) + ' كلمة · ' + num(c.chars) + ' حرف · العمل ' + num(total);
  }

  function setSaveState(kind, text) {
    var el = $('#save-state');
    if (!el) return;
    el.className = 'save-state ' + kind;
    el.textContent = text;
  }

  /* ---------------- autosave ---------------- */
  function onEditorInput() {
    if (!S.ch) return;
    S.dirty = true;
    setSaveState('dirty', 'جارٍ الحفظ…');
    updateCounts();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { flushSave(); }, 1200);
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(mirrorDraft, 400);
  }

  function mirrorDraft() {
    if (!S.ch) return;
    var ed = $('#editor');
    if (!ed) return;
    try {
      localStorage.setItem(LS + S.ch.id, JSON.stringify({
        body: ed.value, rev: S.rev, ts: Date.now(), title: S.ch.title
      }));
    } catch (e) { /* private mode or full */ }
  }

  function readDraft(id) {
    try {
      var raw = localStorage.getItem(LS + id);
      if (!raw) return null;
      var d = JSON.parse(raw);
      return d && typeof d.body === 'string' ? d : null;
    } catch (e) { return null; }
  }

  function dropDraft(id) {
    try { localStorage.removeItem(LS + id); } catch (e) {}
  }

  async function flushSave(force) {
    clearTimeout(saveTimer);
    if (!S.ch || !S.dirty) return true;
    if (S.saving) { S.pendingWork = true; return false; }
    var ed = $('#editor');
    if (!ed) return true;
    var body = ed.value, c = counts(body), rev = S.rev;
    if (!navigator.onLine) {
      mirrorDraft();
      setSaveState('err', 'غير متصل — محفوظ على الجهاز');
      scheduleRetry();
      return false;
    }
    S.saving = true;
    var r = await sb.from('chapters').update({
      body: body, word_count: c.words, char_count: c.chars, rev: rev + 1
    }).eq('id', S.ch.id).eq('rev', rev).select('rev').maybeSingle();
    S.saving = false;

    if (r.error) {
      mirrorDraft();
      setSaveState('err', 'تعذّر الحفظ — بنعيد');
      scheduleRetry();
      return false;
    }
    if (!r.data) {
      mirrorDraft();
      S.conflict = { body: body, words: c.words, chars: c.chars, rev: rev };
      setSaveState('err', 'نسخة أحدث على السيرفر');
      showConflict();
      return false;
    }
    S.rev = r.data.rev;
    S.lastSavedAt = new Date();
    var stillDirty = $('#editor') && $('#editor').value !== body;
    S.dirty = stillDirty;
    var row = S.chapters.filter(function (x) { return x.id === S.ch.id; })[0];
    if (row) { row.word_count = c.words; row.char_count = c.chars; }
    dropDraft(S.ch.id);
    renderChapterList();
    updateCounts();
    if (stillDirty) { setSaveState('dirty', 'جارٍ الحفظ…'); return flushSave(); }
    setSaveState('saved', 'محفوظ ' + new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }));
    if (S.pendingWork) { S.pendingWork = false; return flushSave(); }
    return true;
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () {
      if (S.dirty) flushSave();
    }, 6000);
  }

  /* Last-chance save when the tab is hidden or closed. keepalive lets the
     request outlive the page. */
  function flushOnHide() {
    if (!S.dirty || !S.ch || !S.session) return;
    var ed = $('#editor');
    if (!ed) return;
    var body = ed.value, c = counts(body);
    mirrorDraft();
    var url = SB_URL + '/rest/v1/chapters?id=eq.' + encodeURIComponent(S.ch.id) + '&rev=eq.' + S.rev;
    try {
      fetch(url, {
        method: 'PATCH', keepalive: true,
        headers: {
          'apikey': SB_KEY,
          'Authorization': 'Bearer ' + S.session.access_token,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({ body: body, word_count: c.words, char_count: c.chars, rev: S.rev + 1 })
      });
    } catch (e) { /* offline: the local mirror already has it */ }
  }

  /* ---------------- recovery + conflict bars ---------------- */
  function clearRecover() {
    S.recovery = null;
    var box = $('#recover');
    if (box) box.innerHTML = '';
  }

  function checkDraft() {
    if (!S.ch) return;
    var d = readDraft(S.ch.id);
    if (!d || d.body === S.chBody) { if (d) dropDraft(S.ch.id); S.recovery = null; }
    else S.recovery = d;
    renderRecover();
  }

  function renderRecover() {
    var box = $('#recover');
    if (!box) return;
    var out = '';
    if (S.ch) {
      var rs = rescuedOf(S.ch.id);
      if (rs) {
        out += h`<div class="recover">
          <span><b>نسخة السيرفر القديمة محفوظة على الجهاز</b> من ${when(new Date(rs.ts).toISOString())}، بعد ما استبدلتها بنسختك. نزّلها قبل ما تقفل الصفحة.</span>
          <span class="acts">
            <button type="button" class="small" data-act="rescue-download">نزّل النسخة</button>
            <button type="button" class="ghost small" data-act="rescue-drop">امسحها</button>
          </span>
        </div>`;
      }
    }
    if (S.recovery) {
      out += h`<div class="recover">
        <span><b>فيه نص محفوظ على الجهاز</b> من ${when(new Date(S.recovery.ts).toISOString())} ولسه ما وصلش للسيرفر. تسترجعه؟</span>
        <span class="acts">
          <button type="button" class="small" data-act="recover-yes">استرجع</button>
          <button type="button" class="ghost small" data-act="recover-no">امسحه</button>
        </span>
      </div>`;
    }
    box.innerHTML = out;
  }

  function showConflict() {
    var box = $('#recover');
    if (!box) return;
    box.innerHTML = h`<div class="recover">
      <span><b>النسخة اللي على السيرفر أحدث من اللي عندك</b> — يمكن كتبت من جهاز تاني. نسختك محفوظة على الجهاز. لو اخترت نسختك، نسخة السيرفر هتتحفظ على جهازك قبل ما تتستبدل.</span>
      <span class="acts">
        <button type="button" class="small" data-act="conflict-mine">خلّي نسختي</button>
        <button type="button" class="ghost small" data-act="conflict-server">هات نسخة السيرفر</button>
      </span>
    </div>`;
  }

  /* Keeping your copy replaces the server's. The server's text is not
     thrown away: it is written to this device first, and the bar offers
     it as a download until the writer dismisses it. */
  async function resolveConflict(keepMine) {
    var c = S.conflict;
    S.conflict = null;
    if (!c || !S.ch) { clearRecover(); return; }
    if (!keepMine) { clearRecover(); await openChapter(S.ch.id); return; }
    var cur = await sb.from('chapters').select('body,rev').eq('id', S.ch.id).maybeSingle();
    if (!cur.data) { clearRecover(); toast('الفصل اتحذف من جهاز تاني.', true); return; }
    try {
      localStorage.setItem(RESC + S.ch.id, JSON.stringify({
        body: cur.data.body || '', ts: Date.now(), title: S.ch.title
      }));
    } catch (e) {}
    S.rev = cur.data.rev;
    var ed = $('#editor');
    if (ed) ed.value = c.body;
    S.dirty = true;
    await flushSave(true);
    dropDraft(S.ch.id);
    S.recovery = null;
    renderRecover();
  }

  function rescuedOf(id) {
    try {
      var raw = localStorage.getItem(RESC + id);
      if (!raw) return null;
      var d = JSON.parse(raw);
      return d && typeof d.body === 'string' ? d : null;
    } catch (e) { return null; }
  }

  function dropRescued(id) {
    try { localStorage.removeItem(RESC + id); } catch (e) {}
  }

  /* The house name goes on the first line of any text file we hand out.
     Anything we read back in loses that line, so a restore never puts our
     name inside the writer's manuscript. */
  var STAMP = 'Written by Egyptos Publishing editor tool';
  function stampText(body) {
    var t = String(body == null ? '' : body).replace(/^\s*Written by Egyptos Publishing editor tool\s*\r?\n/i, '');
    return STAMP + '\n' + t;
  }
  function unstampText(t) {
    return String(t == null ? '' : t).replace(/^\s*Written by Egyptos Publishing editor tool\s*\r?\n/i, '');
  }

  function downloadText(text, filename) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  /* ---------------- chapter actions ---------------- */
  async function saveTitle() {
    if (!S.ch) return;
    var ti = $('#chap-title');
    if (!ti) return;
    var t = ti.value.trim() || 'فصل';
    if (t === S.ch.title) return;
    var r = await sb.from('chapters').update({ title: t }).eq('id', S.ch.id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    S.ch.title = t;
    var row = S.chapters.filter(function (x) { return x.id === S.ch.id; })[0];
    if (row) row.title = t;
    renderChapterList();
  }

  async function moveChapter(dir) {
    if (!S.ch) return;
    await flushSave(true);
    var i = S.chapters.findIndex(function (c) { return c.id === S.ch.id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= S.chapters.length) return;
    var a = S.chapters[i], b = S.chapters[j];
    var pa = a.position, pb = b.position;
    var r1 = await sb.from('chapters').update({ position: pb }).eq('id', a.id);
    var r2 = await sb.from('chapters').update({ position: pa }).eq('id', b.id);
    if (r1.error || r2.error) { toast('مش قادر أرتّب الفصول دلوقتي.', true); return; }
    a.position = pb; b.position = pa;
    S.chapters[i] = b; S.chapters[j] = a;
    renderChapterList();
  }

  async function deleteChapter() {
    if (!S.ch) return;
    var idx = S.chapters.findIndex(function (c) { return c.id === S.ch.id; });
    var name = S.ch.title;
    if (!confirm('تحذف «' + name + '»؟ النص اللي فيه هيتمسح خالص ومفيش رجعة.')) return;
    var id = S.ch.id;
    var r = await sb.from('chapters').delete().eq('id', id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    dropDraft(id);
    S.dirty = false;
    S.chapters = S.chapters.filter(function (c) { return c.id !== id; });
    S.ch = null;
    if (S.chapters.length) {
      await openChapter(S.chapters[Math.max(0, idx - 1)].id);
    } else {
      await addChapter(true);
      await openChapter(S.chapters[0].id);
    }
    renderChapterList();
  }

  /* ---------------- proofreading quote request ----------------
     The request carries a word count and a way to reach the writer.
     It never carries a character of the manuscript, and there is no
     price field anywhere: the price is not set yet. */
  function totalWords() {
    var ed = $('#editor');
    return S.chapters.reduce(function (a, c) {
      return a + (S.ch && c.id === S.ch.id && ed ? counts(ed.value).words : (c.word_count || 0));
    }, 0);
  }

  async function loadProof() {
    if (!S.work) return;
    var pr = await sb.from('proof_requests')
      .select('id,status,word_count,created_at,contact')
      .eq('work_id', S.work.id).order('created_at', { ascending: false }).limit(1);
    var last = (pr.data && pr.data[0]) || null;
    var ct = await sb.from('writer_contacts').select('full_name,email,phone')
      .eq('owner_id', S.session.user.id).maybeSingle();
    var jb = await sb.rpc('my_author_jobs');
    var jobs = (jb.data || []).filter(function (j) { return j.work_id === S.work.id; })
      .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
    var mine = jobs.filter(function (j) { return j.status !== 'done'; })[0] || jobs[0] || null;
    /* A finished job's report must stay reachable while a newer request sits on
       the same work, so the panel keeps the finished ones beside it. */
    var past = jobs.filter(function (j) { return j.status === 'done' && (!mine || j.id !== mine.id); });
    S.proof = { last: last, contact: ct.data || null, job: mine, past: past };
    var box = $('#proofbox');
    if (box) box.innerHTML = proofHtml();
  }

  function selIds() {
    if (!S.sel) S.sel = S.chapters.map(function (c) { return c.id; });
    return S.sel;
  }

  function selectedWords() {
    var sel = selIds();
    return S.chapters.reduce(function (a, c) {
      return a + (sel.indexOf(c.id) >= 0 ? (c.word_count || 0) : 0);
    }, 0);
  }

  function quoteInner() {
    var q = S.quote;
    if (!q) return '<span class="price-note">بحسب السعر…</span>';
    if (!q.word_count) return '<span class="price-note">اختار فصل واحد على الأقل.</span>';
    var byLine = floorApplies(q.service, q)
      ? 'الحد الأدنى للخدمة ' + egp(netOf(q)) + ' + ضريبة ' + egp(q.client_vat) + '.'
      : amountLine(q.service, q.client_price_per_word, q.word_count) + ' = ' + egp(netOf(q)) + ' + ضريبة ' + egp(q.client_vat) + '.';
    return h`<b>الإجمالي: ${egp(q.client_gross)}</b>
      <span>${raw(byLine)}</span>
      <span class="price-note">ده المبلغ اللي هيتحسب عليك لما الشغل يخلص، وهو نفسه اللي هيتسجل في حسابك. مفيش دفع على الموقع — إدارة الموقع بتتفق معاك على طريقة السداد.</span>`;
  }

  function proofHtml() {
    var c = S.proof && S.proof.contact;
    var name = (c && c.full_name) || (S.profile && S.profile.display_name) || '';
    var reach = (c && (c.email || c.phone)) || '';
    var job = S.proof && S.proof.job;
    var last = S.proof && S.proof.last;
    var sel = selIds();

    var pick = h`<div class="pick">
      <div class="pick-head">
        <b>اختار اللي يتدقق</b>
        <button type="button" class="ghost small" data-act="proof-all">${sel.length === S.chapters.length ? 'شيل الكل' : 'الكل'}</button>
      </div>
      <ul class="pick-list">${raw(S.chapters.map(function (c, i) {
        var on = sel.indexOf(c.id) >= 0;
        return '<li><label><input type="checkbox" data-act="pick-proof-chapter" data-id="' + esc(c.id) + '"' +
          (on ? ' checked' : '') + '> <span>' + esc(c.title || ('فصل ' + (i + 1))) + '</span>' +
          '<em>' + num(c.word_count || 0) + ' كلمة</em></label></li>';
      }).join(''))}</ul>
      <div class="quote" id="quote-box">${raw(quoteInner())}</div>
    </div>`;

    var pastHtml = (S.proof && S.proof.past && S.proof.past.length)
      ? '<div class="actions" style="margin:12px 0 0;flex-wrap:wrap">' + S.proof.past.map(function (j) {
          return '<button type="button" class="ghost small" data-act="get-report" data-id="' + esc(j.id) + '">تقرير التعديلات — ' + when(j.completed_at || j.created_at) + '</button>';
        }).join('') + '</div>'
      : '';

    if (job && job.status !== 'done') {
      return h`<section class="panel proof">
        <h2>التدقيق</h2>
        <div class="price-line"><b>المبلغ المستحق: ${egp(job.client_gross || job.client_total)}</b>
          <span>${raw(amountLine(job.service, job.client_price_per_word, job.word_count))}${raw(job.client_vat ? ' + ضريبة ' + egp(job.client_vat) : '')}.</span>
          <span class="price-note">${job.status === 'new' ? 'الطلب عند إدارة الموقع، مستني مدقق ياخده.'
            : job.status === 'assigned' ? 'الشغل اتسند لمدقق.' : 'مدقق شغال على النص دلوقتي.'}${raw(job.due_at ? ' المفروض يخلص قبل ' + when(job.due_at) + '.' : '')}</span>
        </div>
        <p class="hint">النص اللي اختارته وقت الطلب محفوظ عند إدارة الموقع عند المدقق. مش بيتحرك من عندك لحد ما تسلّمه.</p>
        ${raw(pastHtml)}
      </section>`;
    }

    if (job && job.status === 'done') {
      var stars = job.stars || 0;
      return h`<section class="panel proof">
        <h2>التدقيق خلص</h2>
        <div class="price-line"><b>المبلغ المستحق: ${egp(job.client_gross || job.client_total)}</b>
          <span>${raw(amountLine(job.service, job.client_price_per_word, job.word_count))}${raw(job.client_vat ? ' + ضريبة ' + egp(job.client_vat) : '')}.</span>
          <span class="price-note">خلص في ${when(job.completed_at || job.created_at)}.</span></div>
        <div class="actions" style="margin:0 0 12px">
          <button type="button" class="ghost small" data-act="get-delivery" data-id="${job.id}">نزّل النسخة المدققة</button>
          <button type="button" class="ghost small" data-act="get-report" data-id="${job.id}">تقرير التعديلات</button>
        </div>
        ${raw(pastHtml)}
        <div class="rate">
          ${raw(stars ? '<p class="hint">تقييمك: ' + '★'.repeat(stars) + '☆'.repeat(5 - stars) + '</p>' : h`<p class="hint">قيّم الشغل — التقييم بيروح لسجل المدقق.</p>
          <div class="stars">${raw([1,2,3,4,5].map(function (n) {
            return '<button type="button" class="star" data-act="rate-job" data-id="' + esc(job.id) + '" data-stars="' + n + '" title="' + n + ' من 5">' + n + ' ★</button>';
          }).join(''))}</div>
          <div class="field"><label for="rate-note">ملاحظاتك على الشغل (اختياري)</label>
            <textarea id="rate-note" rows="2" style="width:100%;padding:10px 13px;font-size:.96rem"></textarea></div>`)}
        </div>
      </section>`;
    }

    return h`<section class="panel proof">
      <h2>اطلب تدقيق</h2>
      <p class="hint">اختار فصل واحد أو كام فصل أو العمل كله. عدد الكلمات بيتحسب من نصك نفسه على السيرفر، والسعر بيتحدد على أساسه قبل ما تبعت — من غير أي رقم مخفي في الآخر.</p>
      ${raw(pick)}
      <form data-form="proof">
        <div class="grid">
          <div class="field"><label for="p-name">اسمك</label>
            <input id="p-name" type="text" name="contact_name" value="${name}"></div>
          <div class="field"><label for="p-reach">إيميل أو تليفون للرد</label>
            <input id="p-reach" type="text" name="contact" value="${reach}" required></div>
        </div>
        <div class="field" style="margin-top:14px"><label for="p-note">حاجة تحب تقولها (اختياري)</label>
          <textarea id="p-note" name="note" rows="2" style="width:100%;padding:10px 13px;font-size:.96rem"></textarea></div>
        <div class="actions"><button type="submit">ابعت الطلب</button></div>
      </form>
      ${raw(last ? '<p class="proof-state">آخر طلب على العمل ده: ' + num(last.word_count) + ' كلمة، ' + when(last.created_at) + ' — ' + (last.status === 'new' ? 'مستني رد إدارة الموقع' : last.status === 'answered' ? 'اترد عليه' : 'مقفول') + '.</p>' : '')}
    </section>`;
  }

  async function quoteFor() {
    var box = $('#quote-box');
    if (!box || !S.work) return;
    var r = await sb.rpc('quote_proof', { p_work: S.work.id, p_chapters: selIds() });
    S.quote = (r.data && r.data[0]) || null;
    box.innerHTML = quoteInner();
  }

  async function askProof(form) {
    await flushSave(true);
    var fd = new FormData(form);
    function v(k) { var x = (fd.get(k) || '').toString().trim(); return x || null; }
    var reach = v('contact');
    if (!reach) { toast('سيب إيميل أو تليفون عشان نقدر نرد.', true); return; }
    if (!selIds().length) { toast('اختار فصل واحد على الأقل.', true); return; }
    var r = await sb.rpc('request_proof', {
      p_work: S.work.id, p_chapters: selIds(),
      p_contact_name: v('contact_name'), p_contact: reach, p_note: v('note')
    });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var row = (r.data && r.data[0]) || null;
    toast('الطلب وصل. الإجمالي ' + (row ? egp(row.client_gross || row.client_total) : '') + '، وده اللي اتسجل في حسابك.');
    S.quote = null;
    await loadProof();
  }

  /* ---------------- the ledger ---------------- */
  function kindLabel(k) {
    return k === 'debt' ? 'مستحق عليك' : k === 'earning' ? 'مستحق ليك'
      : k === 'payout' ? 'اتسدد ليك' : k;
  }
  function stateLabel(st) {
    return st === 'open' ? 'مفتوح' : st === 'pending' ? 'معلّق لحد التقييم'
      : st === 'available' ? 'متاح' : st === 'settled' ? 'اتسدد' : st === 'void' ? 'ملغي' : st;
  }

  function ledgerHtml(bal, rows) {
    var b = (bal && bal[0]) || { owed: 0, paid: 0, pending: 0, available: 0, received: 0 };
    var list = rows.length ? h`<table class="stats-table">
      <thead><tr><th>التاريخ</th><th>البند</th><th>الحالة</th><th>المبلغ</th><th>العمل</th><th>ملاحظة</th></tr></thead>
      <tbody>${raw(rows.map(function (r) {
        return '<tr><td class="num">' + when(r.created_at) + '</td>' +
          '<td>' + kindLabel(r.kind) + '</td>' +
          '<td>' + stateLabel(r.state) + '</td>' +
          '<td class="num">' + egp(r.amount) + '</td>' +
          '<td>' + esc(r.work_title || '—') + '</td>' +
          '<td>' + esc(r.note || '') + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش حركة في الحساب لسه.</p>';

    return h`<div class="panel" style="overflow-x:auto">
      <h2>حسابي</h2>
      <p class="hint">ده سجل مش محفظة: كل سطر مربوط بشغل معيّن. الموقع مش بيستقبل فلوس ومش بيدفع — إدارة الموقع بتسدد معاك بنفسها، والسجل بيحفظ اللي اتفق عليه.</p>
      <div class="proof-facts">
        <div><b>${egp(b.owed)}</b><span>مستحق عليك</span></div>
        <div><b>${egp(b.paid)}</b><span>سددته</span></div>
        <div><b>${egp(b.pending)}</b><span>معلّق لحد التقييم</span></div>
        <div><b>${egp(b.available)}</b><span>متاح ليك</span></div>
        <div><b>${egp(b.received)}</b><span>استلمته</span></div>
      </div>
      ${raw(list)}
    </div>`;
  }

  /* ---------------- the delivered file and the change report ---------------- */
  async function authorRows(jobId) {
    var r = await sb.rpc('author_job_text', { p_job: jobId });
    if (r.error) { toast(msgFor(r.error), true); return null; }
    return r.data || [];
  }

  async function downloadDelivery(job) {
    var rows = await authorRows(job.id);
    if (!rows) return;
    var chs = rows.map(function (r) {
      return { title: r.title, body: (r.delivered_text != null && r.delivered_text !== '') ? r.delivered_text : r.original_text };
    });
    if (!chs.length) { toast('مفيش نص في الشغل ده.', true); return; }
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined,
      title: (S.work && S.work.title) || job.work_title || 'عمل',
      author: (S.profile && S.profile.display_name) || '',
      kind: (S.work && S.work.kind) || 'novel',
      face: S.work && S.work.typeface,
      size: S.work && S.work.font_size,
      line: S.work && S.work.line_height,
      chapters: chs,
      credits: {
        proofreader: job.proofreader_name || '',
        site: 'Egyptos Publishing and Writing Services — hany-elframawy.github.io',
        note: 'تدقيق لغوي'
      }
    });
    download(bytes, safeName((S.work && S.work.title) || job.work_title || 'عمل') + ' - مدقق.docx');
    toast('نزل الملف المدقق، وفيه صفحة حقوق المدقق.');
  }

  /* a word-level diff, honestly counted: spans and words, not "errors" */
  function words(t) { return String(t || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); }
  function punctOnly(w) { return /^[\p{P}\p{S}\s]+$/u.test(w); }

  function diffStats(orig, deliv) {
    var A = words(orig), B = words(deliv);
    var n = A.length, m = B.length;
    var p = 0;
    while (p < n && p < m && A[p] === B[p]) p++;
    var s = 0;
    while (s < n - p && s < m - p && A[n - 1 - s] === B[m - 1 - s]) s++;
    var a = A.slice(p, n - s), b = B.slice(p, m - s);
    var spans = [], added = 0, removed = 0, punct = 0, wordChanges = 0;

    function push(del, ins) {
      var all = del.concat(ins);
      if (!all.length) return;
      var isPunct = all.every(punctOnly);
      spans.push({ del: del, ins: ins, punct: isPunct });
      removed += del.length; added += ins.length;
      if (isPunct) punct += del.length + ins.length; else wordChanges += del.length + ins.length;
    }

    if (a.length * b.length > 1600000) {
      push(a, b);
    } else if (a.length || b.length) {
      var dp = [];
      for (var i = 0; i <= a.length; i++) { dp.push(new Uint16Array(b.length + 1)); }
      for (i = a.length - 1; i >= 0; i--) {
        for (var j = b.length - 1; j >= 0; j--) {
          dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      var i2 = 0, j2 = 0, del = [], ins = [];
      while (i2 < a.length && j2 < b.length) {
        if (a[i2] === b[j2]) { push(del, ins); del = []; ins = []; i2++; j2++; }
        else if (dp[i2 + 1][j2] >= dp[i2][j2 + 1]) { del.push(a[i2++]); }
        else { ins.push(b[j2++]); }
      }
      while (i2 < a.length) del.push(a[i2++]);
      while (j2 < b.length) ins.push(b[j2++]);
      push(del, ins);
    }
    return { wordsA: n, wordsB: m, spans: spans.length, added: added, removed: removed,
             punct: punct, wordChanges: wordChanges, detail: spans.slice(0, 40) };
  }

  function diffReportText(job, rows) {
    var total = { spans: 0, added: 0, removed: 0, punct: 0, wordChanges: 0 };
    var lines = [];
    lines.push('تقرير التعديلات');
    lines.push('');
    lines.push('العمل: ' + ((S.work && S.work.title) || job.work_title || ''));
    lines.push('المدقق: ' + (job.proofreader_name || '—'));
    lines.push('تاريخ التسليم: ' + when(job.completed_at || job.created_at));
    lines.push('');
    lines.push('ده تقرير فروق بين النص اللي بعته والنص اللي رجعلك. الفرق بيوريك التعديلات، ومش كل تعديل غلطة: تصحيح إملائي وإعادة صياغة جملة بيظهروا الاتنين كتعديل.');
    lines.push('');
    rows.forEach(function (r) {
      var d = diffStats(r.original_text || '', (r.delivered_text != null && r.delivered_text !== '') ? r.delivered_text : (r.original_text || ''));
      total.spans += d.spans; total.added += d.added; total.removed += d.removed;
      total.punct += d.punct; total.wordChanges += d.wordChanges;
      lines.push('— ' + (r.title || 'فصل') + ': ' + d.spans + ' موضع تعديل، ' +
        d.removed + ' كلمة اتشالت، ' + d.added + ' كلمة اتضافت (' +
        d.punct + ' حرف ترقيم أو مسافة، ' + d.wordChanges + ' كلمة).');
      d.detail.slice(0, 6).forEach(function (sp) {
        var left = sp.del.slice(0, 6).join(' ');
        var right = sp.ins.slice(0, 6).join(' ');
        if (!left) left = '(مفيش)';
        if (!right) right = '(اتشال)';
        lines.push('    «' + left + '» ← «' + right + '»');
      });
      lines.push('');
    });
    lines.push('الإجمالي: ' + total.spans + ' موضع تعديل، ' + total.removed + ' كلمة اتشالت، ' +
      total.added + ' كلمة اتضافت. منهم ' + total.punct + ' حرف ترقيم أو مسافة و' +
      total.wordChanges + ' كلمة اتغيرت.');
    return lines.join('\n');
  }

  /* A report the writer paid for has to open on the page, not only download.
     The button names its own job: an older finished job's report stays
     reachable while a newer request sits on the same work. */
  async function showReport(jid) {
    var box = $('#report-view');
    if (!box) return;
    var all = ((S.proof && S.proof.past) || []).slice();
    if (S.proof && S.proof.job) all.push(S.proof.job);
    var job = all.filter(function (j) { return j.id === jid; })[0] || { id: jid, service: 'proofreading' };
    if (job.service === 'editorial' || job.service === 'cover_design' || job.service === 'cover_revision') {
      var r = await sb.rpc('job_report', { p_job: jid });
      if (r.error) { toast('مش قادر أفتح التقرير دلوقتي.', true); return; }
      var t = (r.data || '').trim();
      var head = job.service === 'editorial' ? 'التقرير التحريري' : 'تقرير الشغل';
      box.innerHTML = '<h2>' + head + '</h2>' +
        (t ? '<pre class="report-pre">' + esc(t) + '</pre>'
           : '<p class="hint">لسه مفيش تقرير مكتوب على الشغل ده. لما القارئ يكتبه ويخلّص، هتلاقيه هنا.</p>');
      box.style.display = 'block';
      try { box.scrollIntoView({ block: 'center' }); } catch (e) {}
      return;
    }
    await downloadReport(job);
  }

  async function downloadReport(job) {
    var rows = await authorRows(job.id);
    if (!rows) return;
    var text = diffReportText(job, rows);
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined,
      title: 'تقرير التعديلات',
      subtitle: (S.work && S.work.title) || job.work_title || '',
      author: 'Egyptos Publishing and Writing Services',
      kind: 'novel',
      chapters: [{ title: '', body: text }]
    });
    download(bytes, safeName('تقرير التعديلات - ' + ((S.work && S.work.title) || job.work_title || '')) + '.docx');
    toast('نزل تقرير التعديلات.');
  }

  /* ---------------- the catalogue ---------------- */
  var SVC_LABEL = { proofreading: 'تدقيق لغوي', article_proofreading: 'تدقيق مقالات', analysis: 'تقرير قياس النص', editorial: 'تقرير تحريري', cover_design: 'تصميم غلاف', cover_revision: 'جولة تعديل إضافية' };

  async function loadCatalogue() {
    var r = await sb.from('services').select('code,name_ar,blurb_ar,kind,unit,role,rounds_included,includes,why_ar,sort')
      .eq('active', true).order('sort');
    return r.data || [];
  }

  function priceLine(q) {
    if (!q) return '';
    if (!q.client_gross) {
      if ((SVC_UNIT[q.service] || '') === 'work' && q.service === 'analysis') return '<b>مجاني</b>';
      if (!q.word_count) return '<b>العمل لسه فاضي</b><span class="price-note">اكتب فصل فيه كلام الأول، وبعدها السعر يظهر.</span>';
      return '<b>مجاني</b>';
    }
    return '<b>الإجمالي: ' + egp(q.client_gross) + '</b>' +
      '<span class="price-note">صافي ' + egp(q.client_net) + ' + ضريبة ' + egp(q.client_vat) + '</span>' +
      floorNote(q.service, q);
  }

  async function renderCatalogue() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    var svcs = await loadCatalogue();
    var works = (await sb.from('works').select('id,title,kind').order('updated_at', { ascending: false })).data || [];
    var wid = new URLSearchParams(location.search).get('work') || (works[0] && works[0].id);
    var quotes = {};
    if (wid) {
      for (var i = 0; i < svcs.length; i++) {
        var q = await sb.rpc('quote_service', { p_service: svcs[i].code, p_work: wid, p_chapters: [] });
        quotes[svcs[i].code] = (q.data && q.data[0]) || null;
      }
    }
    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>الخدمات</h1>
        <p>كل خدمة سعرها لوحده، وكل واحدة بتشتغل بشكل مختلف. الأرقام دي على العمل المختار.</p></div>
        <div>${raw(works.length ? '<label class="ghost small">العمل <select id="svc-work">' + works.map(function (w) {
          return '<option value="' + esc(w.id) + '"' + (w.id === wid ? ' selected' : '') + '>' + esc(w.title) + '</option>';
        }).join('') + '</select></label>' : '<span class="hint">مفيش عمل لسه.</span>')}</div>
      </div>
      ${raw(svcs.map(function (sv) {
        var q = quotes[sv.code];
        var isMeasured = sv.kind === 'measured';
        return '<div class="panel svc' + (isMeasured ? ' svc-measured' : '') + '">' +
          '<div class="svc-head"><h2>' + esc(sv.name_ar) + '</h2><div class="svc-price">' + priceLine(q) + '</div></div>' +
          '<p class="hint">' + esc(sv.blurb_ar || '') + '</p>' +
          (isMeasured ? '<p class="measure-line">ده قياس للنص، مش حكم عليه. الأرقام بتتحسب من نصك، ومفيش رأي فيها.</p>' : '') +
          (sv.includes && sv.includes.length ? '<ul class="svc-includes">' + sv.includes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
          (sv.why_ar ? '<p class="svc-why">' + esc(sv.why_ar) + '</p>' : '') +
          (isMeasured
            ? '<div class="actions"><button type="button" data-act="run-analysis" data-id="' + esc(wid || '') + '">اعمل التقرير</button></div>'
            : '<div class="actions"><button type="button" data-act="order-service" data-id="' + esc(sv.code) + '">اطلب</button></div>') +
          '</div>';
      }).join(''))}
      <div id="svc-form"></div>
    </div>`;
    chrome();
  }

  async function orderService(code) {
    var wid = $('#svc-work') ? $('#svc-work').value : null;
    if (!wid) { toast('اختار عمل الأول.', true); return; }
    var box = $('#svc-form');
    if (!box) return;
    if (code === 'cover_design') { box.innerHTML = coverBriefHtml(); chrome(); return; }
    var q = await sb.rpc('quote_service', { p_service: code, p_work: wid, p_chapters: [] });
    var qq = (q.data && q.data[0]) || null;
    box.innerHTML = h`<section class="panel">
      <h2>طلب ${SVC_LABEL[code] || code}</h2>
      <div class="quote">${raw(priceLine(qq))}</div>
      <form data-form="svc-order" data-code="${code}">
        <div class="grid">
          <div class="field"><label>اسمك</label><input type="text" name="contact_name" value="${(S.profile && S.profile.display_name) || ''}"></div>
          <div class="field"><label>إيميل أو تليفون للرد</label><input type="text" name="contact" required></div>
        </div>
        <div class="field" style="margin-top:12px"><label>حاجة تحب تقولها (اختياري)</label>
          <textarea name="note" rows="2" style="width:100%;padding:10px 13px"></textarea></div>
        <div class="actions"><button type="submit">ابعت الطلب</button></div>
      </form>
    </section>`;
    chrome();
  }

  function coverBriefHtml() {
    return h`<section class="panel">
      <h2>موجز تصميم الغلاف</h2>
      <p class="hint">الموجز ده هو اللي المصمم بيشتغل عليه وهو اللي بيسعّر. اكتبه بالتفصيل اللي يساعد.</p>
      <form data-form="cover-brief">
        <div class="field"><label for="b-summary">ملخص روايتك</label>
          <textarea id="b-summary" name="summary" rows="3" required style="width:100%;padding:10px 13px"></textarea></div>
        <div class="field" style="margin-top:12px"><label for="b-feel">عايز الغلاف يحس بإيه</label>
          <textarea id="b-feel" name="feel" rows="2" required style="width:100%;padding:10px 13px"></textarea></div>
        <div class="grid">
          <div class="field"><label for="b-genre">النوع</label><input id="b-genre" type="text" name="genre"></div>
          <div class="field"><label for="b-trim">مقاس الكتاب لو تعرفه</label><input id="b-trim" type="text" name="trim_size" placeholder="14×21"></div>
        </div>
        <div class="field" style="margin-top:12px"><label for="b-comp">أغلفة شبه اللي في دماغك</label>
          <input id="b-comp" type="text" name="comparables"></div>
        <div class="field" style="margin-top:12px"><label>الشكل المطلوب</label>
          <label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" name="fmt" value="print" checked> مطبوع</label>
          <label style="display:inline-flex;gap:6px;align-items:center;margin-inline-start:14px"><input type="checkbox" name="fmt" value="ebook"> إلكتروني</label></div>
        <div class="field" style="margin-top:12px"><label style="display:inline-flex;gap:6px;align-items:center">
          <input type="checkbox" name="source_files" value="1"> عايز ملفات المصدر كمان</label>
          <p class="price-note">ملفات المصدر شغل زيادة عند أغلب المصممين — من غيرها بتاخد الغلاف جاهز بس.</p></div>
        <p class="brief-rule">التعديلات المشمولة: جولتان. كل جولة تجمع كل ملاحظاتك في مرة واحدة، وميعادها ٧ أيام من التسليم. الجولة الثالثة خدمة منفصلة بسعرها.</p>
        <div class="actions"><button type="submit">ابعت الموجز واطلب</button></div>
      </form>
    </section>`;
  }

  async function sendCoverBrief(form) {
    var wid = $('#svc-work') ? $('#svc-work').value : null;
    if (!wid) { toast('اختار عمل الأول.', true); return; }
    var fd = new FormData(form);
    var brief = {
      summary: (fd.get('summary') || '').toString().trim(),
      feel: (fd.get('feel') || '').toString().trim(),
      genre: (fd.get('genre') || '').toString().trim() || null,
      comparables: (fd.get('comparables') || '').toString().trim() || null,
      formats: fd.getAll('fmt'),
      trim_size: (fd.get('trim_size') || '').toString().trim() || null,
      source_files: !!fd.get('source_files'),
      rounds_included: 2
    };
    if (!brief.summary || !brief.feel) { toast('الملخص والإحساس مطلوبين.', true); return; }
    var r = await sb.rpc('request_service', {
      p_service: 'cover_design', p_work: wid, p_chapters: [],
      p_contact_name: (S.profile && S.profile.display_name) || null, p_contact: (S.profile && S.profile.username) || null,
      p_note: null, p_brief: brief
    });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var row = (r.data && r.data[0]) || null;
    toast('الموجز وصل. الإجمالي ' + (row ? egp(row.client_gross) : '') + '.');
    renderCatalogue();
  }

  async function sendServiceOrder(form) {
    var code = form.getAttribute('data-code');
    var wid = $('#svc-work') ? $('#svc-work').value : null;
    var fd = new FormData(form);
    var r = await sb.rpc('request_service', {
      p_service: code, p_work: wid, p_chapters: [],
      p_contact_name: (fd.get('contact_name') || '').toString().trim() || null,
      p_contact: (fd.get('contact') || '').toString().trim() || null,
      p_note: (fd.get('note') || '').toString().trim() || null, p_brief: null
    });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var row = (r.data && r.data[0]) || null;
    toast('الطلب وصل. الإجمالي ' + (row ? egp(row.client_gross) : '') + '.');
    renderCatalogue();
  }

  /* ---------------- the measured report: numbers, never a verdict ---------------- */
  function analyseText(t) {
    var paras = String(t || '').split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(Boolean);
    var words = counts(t).words;
    var sents = String(t || '').split(/[.!؟?…]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var lens = sents.map(function (x) { return counts(x).words; }).filter(function (n) { return n > 0; });
    var dialogue = 0;
    String(t || '').split('\n').forEach(function (ln) {
      var l = ln.trim();
      if (/^[«"“]/.test(l) || /[:：]\s*[«"“]/.test(l)) dialogue += counts(l).words;
    });
    var freq = {};
    var ws = String(t || '').split(/\s+/).filter(Boolean);
    for (var i = 0; i < ws.length - 2; i++) {
      var k = ws[i] + ' ' + ws[i + 1] + ' ' + ws[i + 2];
      if (k.length < 8) continue;
      freq[k] = (freq[k] || 0) + 1;
    }
    var repeats = Object.keys(freq).filter(function (k) { return freq[k] >= 3; })
      .sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 12);
    lens.sort(function (a, b) { return a - b; });
    return { paragraphs: paras.length, words: words, sentences: sents.length,
             avgSentence: lens.length ? Math.round(lens.reduce(function (a, b) { return a + b; }, 0) / lens.length) : 0,
             median: lens.length ? lens[Math.floor(lens.length / 2)] : 0,
             longest: lens.length ? lens[lens.length - 1] : 0,
             dialogueWords: dialogue, narrationWords: Math.max(0, words - dialogue), repeats: repeats };
  }

  async function runAnalysis(workId) {
    if (!workId) { toast('اختار عمل الأول.', true); return; }
    var wq = await sb.from('works').select('title').eq('id', workId).maybeSingle();
    var workTitle = (wq.data && wq.data.title) || (S.work && S.work.title) || '';
    var r = await sb.from('chapters').select('title,body,position,word_count').eq('work_id', workId).order('position');
    if (r.error) { toast(msgFor(r.error), true); return; }
    var chs = r.data || [];
    if (!chs.length) { toast('مفيش فصول.', true); return; }
    var per = chs.map(function (c, i) { var a = analyseText(c.body || ''); a.title = c.title || ('فصل ' + (i + 1)); return a; });
    var totals = analyseText(chs.map(function (c) { return c.body || ''; }).join('\n\n'));
    var wc = per.map(function (x) { return x.words; });
    var max = Math.max.apply(null, wc), min = Math.min.apply(null, wc);
    var avg = Math.round(wc.reduce(function (a, b) { return a + b; }, 0) / wc.length);
    var lines = [];
    lines.push('تقرير قياس النص');
    lines.push('');
    lines.push('ده قياس للنص، مش حكم عليه.');
    lines.push('');
    lines.push('العمل: ' + workTitle);
    lines.push('الفصول: ' + num(chs.length) + ' — الكلمات: ' + num(totals.words));
    lines.push('');
    lines.push('— الفصول —');
    per.forEach(function (x) {
      var dev = avg ? Math.round((x.words - avg) / avg * 100) : 0;
      lines.push(x.title + ': ' + num(x.words) + ' كلمة، ' + num(x.sentences) + ' جملة، متوسط الجملة ' + num(x.avgSentence) + ' كلمة، حوار ' +
        (x.words ? Math.round(x.dialogueWords / x.words * 100) : 0) + '٪' +
        (Math.abs(dev) >= 25 ? ' — بعيد عن متوسط العمل بـ ' + (dev > 0 ? '+' : '') + dev + '٪' : ''));
    });
    lines.push('');
    lines.push('— العمل كله —');
    lines.push('أطول فصل: ' + num(max) + ' كلمة، أقصر فصل: ' + num(min) + ' كلمة، الفرق بينهم ' + num(max - min) + ' كلمة.');
    lines.push('الجمل: ' + num(totals.sentences) + '، متوسط طول الجملة ' + num(totals.avgSentence) + ' كلمة، الوسيط ' + num(totals.median) + '، أطول جملة ' + num(totals.longest) + ' كلمة.');
    lines.push('الحوار ' + num(totals.dialogueWords) + ' كلمة (' + (totals.words ? Math.round(totals.dialogueWords / totals.words * 100) : 0) + '٪) والسرد ' + num(totals.narrationWords) + ' كلمة.');
    lines.push('الفقرات: ' + num(totals.paragraphs) + '.');
    if (totals.repeats.length) {
      lines.push('');
      lines.push('— عبارات اتكررت ٣ مرات أو أكتر —');
      totals.repeats.forEach(function (k) { lines.push('«' + k + '» — ' + totals.repeats[k] + ' مرات'); });
    }
    var text = lines.join('\n');
    try {
      await sb.from('analysis_reports').insert({ owner_id: S.session.user.id, work_id: workId, chapters: chs.length, words: totals.words });
    } catch (e) {}
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined, title: 'تقرير قياس النص',
      subtitle: (S.work && S.work.title) || '',
      author: 'Egyptos Publishing and Writing Services', kind: 'novel',
      chapters: [{ title: '', body: text }]
    });
    download(bytes, safeName('تقرير قياس النص - ' + ((S.work && S.work.title) || '')) + '.docx');
    var box = $('#svc-form');
    if (box) box.innerHTML = h`<section class="panel"><h2>تقرير قياس النص</h2><p class="measure-line">ده قياس للنص، مش حكم عليه.</p><pre class="report-pre">${text}</pre></section>`;
    toast('التقرير نزل، والملخص قدامك.');
  }

  /* ---------------- export ---------------- */
  function safeName(s) {
    return String(s || 'عمل').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'عمل';
  }

  function download(bytes, filename) {
    var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  function logExport(kind, chapters, words) {
    if (!S.session) return;
    sb.from('workspace_exports').insert({
      owner_id: S.session.user.id, work_id: S.work ? S.work.id : null,
      kind: kind, chapter_count: chapters, word_count: words
    }).then(function () {}, function () {});
  }

  /* The house mark sits in the exported footer. It is the site's own file,
     fetched once and handed to the builder; if it cannot be fetched the
     footer simply carries the sentence without it. */
  var markCache;
  async function stampMark() {
    if (markCache !== undefined) return markCache;
    try {
      var r = await fetch('../egyptos-mark.png', { cache: 'force-cache' });
      markCache = r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    } catch (e) { markCache = null; }
    return markCache;
  }

  async function exportWork() {
    await flushSave(true);
    var r = await sb.from('chapters').select('title,body,position')
      .eq('work_id', S.work.id).order('position', { ascending: true });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var chs = (r.data || []).map(function (c) { return { title: c.title, body: c.body || '' }; });
    if (!chs.length) { toast('مفيش فصل يتصدّر.', true); return; }
    var words = chs.reduce(function (a, c) { return a + counts(c.body).words; }, 0);
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined,
      title: S.work.title, subtitle: S.work.subtitle,
      author: (S.profile && S.profile.display_name) || '',
      kind: S.work.kind || 'novel', face: S.work.typeface,
      size: S.work.font_size, line: S.work.line_height,
      chapters: chs
    });
    download(bytes, safeName(S.work.title) + '.docx');
    logExport('work', chs.length, words);
    toast('نزل ملف الوورد: ' + num(chs.length) + ' فصل، ' + num(words) + ' كلمة.');
  }

  async function exportChapter() {
    await flushSave(true);
    var ed = $('#editor');
    if (!S.ch || !ed) return;
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined,
      title: S.ch.title,
      author: (S.profile && S.profile.display_name) || '',
      titlePage: false,
      kind: S.work.kind || 'novel', face: S.work.typeface,
      size: S.work.font_size, line: S.work.line_height,
      chapters: [{ title: S.ch.title, body: ed.value }]
    });
    download(bytes, safeName(S.work.title) + ' - ' + safeName(S.ch.title) + '.docx');
    logExport('chapter', 1, counts(ed.value).words);
    toast('نزل الفصل كملف وورد.');
  }

  /* ---------------- typography ---------------- */
  /* Choosing a type applies that type's face, size and spacing, so the
     writer sees the result immediately; each can still be adjusted after. */
  async function saveTypo(patch) {
    if (!S.work) return;
    Object.keys(patch).forEach(function (k) { S.work[k] = patch[k]; });
    applyTypo();
    var r = await sb.from('works').update(patch).eq('id', S.work.id);
    if (r.error) toast('مش قادر أحفظ إعدادات الخط.', true);
  }

  /* ---------------- wrap selection ---------------- */
  function wrap(mark) {
    var ed = $('#editor');
    if (!ed) return;
    var s = ed.selectionStart, e = ed.selectionEnd;
    var v = ed.value;
    var sel = v.slice(s, e);
    if (mark === 'sep') {
      var ins = (s > 0 && v[s - 1] !== '\n' ? '\n\n' : '') + '* * *' + '\n\n';
      ed.value = v.slice(0, s) + ins + v.slice(e);
      ed.selectionStart = ed.selectionEnd = s + ins.length;
    } else {
      var m = mark === 'bold' ? '**' : '*';
      var ins2 = m + (sel || '') + m;
      ed.value = v.slice(0, s) + ins2 + v.slice(e);
      ed.selectionStart = s + m.length;
      ed.selectionEnd = s + m.length + (sel || '').length;
    }
    ed.focus();
    onEditorInput();
  }

  /* ---------------- contact details ---------------- */
  async function renderContact() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    var r = await sb.from('writer_contacts').select('*').eq('owner_id', S.session.user.id).maybeSingle();
    var c = r.data || {};
    await sb.rpc('apply_due_auto_ratings');
    var bal = ((await sb.rpc('my_balance')).data) || [];
    var led = ((await sb.rpc('my_ledger', { p_limit: 50 })).data) || [];
    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>بياناتي</h1>
        <p>${S.profile ? S.profile.username + ' · ' + S.profile.display_name : ''}</p></div>
        <div><a class="back" href="../market/index.html#/account">تعديل الملف العام في السوق →</a></div>
      </div>
      <div class="panel">
        <h2>بيانات التواصل</h2>
        <p class="hint">بياناتك دي بتوصل للدار عشان تقدر تكلمك. مش بتظهر على الموقع ومش بيشوفها كاتب تاني.</p>
        <form data-form="contact">
          <div class="grid">
            <div class="field"><label for="c-name">الاسم الكامل</label>
              <input id="c-name" type="text" name="full_name" value="${c.full_name || ''}"></div>
            <div class="field"><label for="c-email">إيميل للتواصل</label>
              <input id="c-email" type="email" name="email" value="${c.email || ''}"></div>
            <div class="field"><label for="c-phone">تليفون / واتساب</label>
              <input id="c-phone" type="tel" name="phone" value="${c.phone || ''}"></div>
            <div class="field"><label for="c-country">البلد</label>
              <input id="c-country" type="text" name="country" value="${c.country || ''}"></div>
            <div class="field"><label for="c-city">المدينة</label>
              <input id="c-city" type="text" name="city" value="${c.city || ''}"></div>
            <div class="field"><label for="c-web">موقع أو صفحة (https://)</label>
              <input id="c-web" type="url" name="website" value="${c.website || ''}" placeholder="https://"></div>
          </div>
          <div class="field" style="margin-top:14px"><label for="c-note">حاجة تحب إدارة الموقع تعرفها</label>
            <textarea id="c-note" name="note" rows="3" style="width:100%;padding:10px 13px;font-size:.98rem">${c.note || ''}</textarea></div>
          <div class="actions"><button type="submit">حفظ</button></div>
        </form>
        ${raw(ledgerHtml(bal, led))}
        <div class="danger-zone">
          <p><b>مسح البيانات.</b> تقدر تمسح كل أعمالك من السيرفر في أي وقت. المسح نهائي ومفيش رجعة.</p>
          <div class="actions">
            <button type="button" class="danger small" data-act="wipe-works">امسح كل أعمالي</button>
            <button type="button" class="danger small" data-act="wipe-contact">امسح بيانات التواصل</button>
          </div>
        </div>
      </div>
    </div>`;
    chrome();
  }

  async function saveContact(form) {
    var fd = new FormData(form);
    function v(k) { var x = (fd.get(k) || '').toString().trim(); return x || null; }
    var web = v('website');
    if (web && !/^https:\/\//i.test(web)) { toast('الموقع لازم يبدأ بـ https://', true); return; }
    var patch = {
      owner_id: S.session.user.id,
      full_name: v('full_name'), email: v('email'), phone: v('phone'),
      country: v('country'), city: v('city'), website: web, note: v('note'),
      updated_at: new Date().toISOString()
    };
    var r = await sb.from('writer_contacts').upsert(patch, { onConflict: 'owner_id' });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('اتحفظت.');
  }

  async function wipeWorks() {
    if (!confirm('هتمسح كل الأعمال وكل الفصول من السيرفر. مفيش نسخة تانية. متأكد؟')) return;
    var r = await sb.from('works').delete().eq('owner_id', S.session.user.id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf(LS) === 0 || k.indexOf(RESC) === 0) localStorage.removeItem(k);
      });
    } catch (e) {}
    S.works = []; S.work = null; S.chapters = []; S.ch = null;
    toast('اتمسح كله.');
    location.hash = '#/';
    render();
  }

  async function wipeContact() {
    if (!confirm('هتمسح بيانات التواصل. متأكد؟')) return;
    var r = await sb.from('writer_contacts').delete().eq('owner_id', S.session.user.id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('اتمسحت.');
    renderContact();
  }


  /* ---------------- staff: my work ---------------- */
  function roleLabel(r) {
    return r === 'admin' ? 'مشرف' : r === 'editor' ? 'محرر' : r === 'proofreader' ? 'مدقق' : r;
  }
  function statusLabel(st) {
    return st === 'new' ? 'جديد' : st === 'assigned' ? 'مستلم' : st === 'in_progress' ? 'شغال'
      : st === 'done' ? 'خلص' : st === 'cancelled' ? 'ملغي' : st;
  }

  async function renderStaff() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    if (!S.proofreader) {
      app.innerHTML = h`<div class="wrap"><div class="panel"><h2>مش متاح</h2><p class="hint">الصفحة دي لأعضاء فريق التدقيق.</p></div></div>`;
      chrome();
      return;
    }
    await sb.rpc('apply_due_auto_ratings');
    var er = await sb.rpc('my_staff_earnings');
    var jr = await sb.rpc('my_staff_jobs');
    var pr = await sb.rpc('staff_pool');
    var rt = await sb.rpc('staff_rating');
    var jobs = jr.data || [], pool = pr.data || [];
    var rate = (rt.data && rt.data[0]) || null;
    S.myJobs = jobs; S.pool = pool; S.myRating = rate;
    var e = (er.data && er.data[0]) || { jobs_done: 0, words_done: 0, earned: 0, pending: 0, jobs_open: 0 };

    var poolHtml = pool.length ? h`<table class="stats-table">
      <thead><tr><th>الخدمة</th><th>العمل</th><th>كلمات</th><th>مستحقك</th><th>المدة</th><th></th></tr></thead>
      <tbody>${raw(pool.map(function (j) {
        return '<tr><td>' + esc(SVC_LABEL[j.service] || j.service || '') + '</td>' +
          '<td>' + esc(j.work_title || 'عمل') + '</td>' +
          '<td class="num">' + num(j.word_count) + '</td>' +
          '<td class="num">' + egp(j.payout_total) + '<br><span style="color:var(--muted);font-size:.75rem">' + rateLine(j.service, j.payout_per_word) + '</span></td>' +
          '<td class="num">' + num(j.due_days) + ' يوم</td>' +
          '<td><button type="button" class="ghost small" data-act="accept-job" data-id="' + esc(j.job_id) + '">خد الشغل</button></td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش شغل في الطابور دلوقتي.</p>';

    var jobsHtml = jobs.length ? h`<table class="stats-table">
      <thead><tr><th>العمل</th><th>كلمات</th><th>مستحقك</th><th>الحالة</th><th>آخر ميعاد</th><th></th></tr></thead>
      <tbody>${raw(jobs.map(function (j) {
        var open = j.status === 'assigned' || j.status === 'in_progress';
        var late = j.due_at && open && (new Date(j.due_at) < new Date());
        return '<tr><td>' + esc(j.work_title || 'عمل') + '</td>' +
          '<td class="num">' + num(j.word_count) + '</td>' +
          '<td class="num">' + egp(j.payout_total) + '</td>' +
          '<td>' + statusLabel(j.status) + '</td>' +
          '<td class="num"' + (late ? ' style="color:#a33"' : '') + '>' + (j.due_at ? when(j.due_at) : '—') + '</td>' +
          '<td>' + (open ? '<button type="button" class="ghost small" data-act="open-job" data-id="' + esc(j.id) + '">افتح</button>' : '') + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش شغل مسند ليك لسه.</p>';

    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>شغلي</h1>
        <p>${S.profile ? S.profile.display_name : ''} · الشغل المسند ليك وعدّادك.</p></div></div>
      <div class="panel">
        <div class="proof-facts">
          <div><b>${num(e.jobs_done)}</b><span>شغل خلص</span></div>
          <div><b>${num(e.words_done)}</b><span>كلمة اتدققت</span></div>
          <div><b>${egp(e.earned)}</b><span>مستحق ليك</span></div>
          <div><b>${egp(e.pending)}</b><span>شغل مفتوح (${num(e.jobs_open)})</span></div>
          <div><b>${raw(rate && rate.avg_stars ? String(rate.avg_stars) : '—')}</b><span>تقييمك (${num(rate ? rate.jobs_rated : 0)} تقييم)</span></div>
        </div>
        <p class="ledger-note"><b>ده سجل مش محفظة.</b> المبلغ المستحق بيتحسب من الشغل اللي خلص، وإدارة الموقع بتسدد معاك بنفسها. الموقع مش بيدفع ومش بيستقبل فلوس.</p>
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>الطابور</h2>
        <p class="hint">الشغل اللي مستني مدقق. لما تاخد شغل، الساعة بتبدأ من لحظتها، والمدة اللي مكتوبة هي آخر ميعاد.</p>
        ${raw(poolHtml)}
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>شغلي</h2>
        ${raw(jobsHtml)}
      </div>
    </div>`;
    chrome();
  }

  /* ---------------- the proofreader's editor ---------------- */
  var jobTimer = null;
  function jobExtrasHtml() {
    var j = S.job;
    var out = '';
    if (j.service === 'cover_design') {
      out += '<div class="panel" id="brief-panel"><h2>الموجز</h2><div id="brief-body"><p class="hint">جارٍ التحميل…</p></div>' +
        '<div class="upload"><label>سلّم التصميم (PNG أو JPG أو PDF، لحد 20 ميجا)</label>' +
        '<input type="file" id="deliver-file" accept="image/png,image/jpeg,application/pdf">' +
        '<button type="button" class="ghost small" data-act="upload-delivery">ارفع</button></div>' +
        '<div id="delivered-list"></div></div>';
    }
    if (j.service === 'editorial') {
      out += '<div class="panel"><h2>التقرير التحريري</h2>' +
        '<p class="hint">اكتب تقريرك هنا. بيتحفظ تلقائيًا. لما تسلّم الشغل، الكاتب بيقراه.</p>' +
        '<textarea class="editor" id="jreport" dir="rtl" placeholder="اكتب تقريرك…"></textarea></div>';
    }
    out += '<div class="panel" id="chat-panel"><h2>الشات</h2>' +
      '<p class="hint">بينك وبين الطرف التاني بس. ممنوع تبادل أرقام أو إيميلات أو حسابات — الرسالة بتترفض وبتتسجل.</p>' +
      '<div id="chat-log" class="chat-log"></div>' +
      '<div class="chat-send"><textarea id="chat-body" rows="2" placeholder="اكتب رسالتك…"></textarea>' +
      '<button type="button" class="ghost small" data-act="send-message">ابعت</button></div></div>';
    return out;
  }

  async function loadJobExtras() {
    var j = S.job;
    if (!j) return;
    if (j.service === 'cover_design') {
      var b = await sb.rpc('job_brief', { p_job: j.id });
      var row = (b.data && b.data[0]) || null;
      var el = $('#brief-body');
      if (el) {
        el.innerHTML = row ? h`<p><b>الملخص:</b> ${row.summary}</p>
          <p><b>الإحساس:</b> ${row.feel}</p>
          <p><b>النوع:</b> ${row.genre || '—'} · <b>المقاس:</b> ${row.trim_size || '—'}</p>
          <p><b>أغلفة مشابهة:</b> ${row.comparables || '—'}</p>
          <p><b>الشكل:</b> ${(row.formats || []).join(' + ') || '—'} · <b>ملفات المصدر:</b> ${row.source_files ? 'مطلوبة' : 'مش مطلوبة'}</p>
          <p class="brief-rule">التعديلات المشمولة: ${num(row.rounds_included)} جولة، كل جولة مجمعة وميعادها ٧ أيام.</p>`
          : '<p class="hint">مفيش موجز.</p>';
      }
      await listDelivered();
    }
    if (j.service === 'editorial') {
      var rep = await sb.rpc('job_report', { p_job: j.id });
      var ta = $('#jreport');
      if (ta && rep.data) ta.value = rep.data || '';
    }
    await loadChat();
  }

  async function listDelivered() {
    var j = S.job;
    var box = $('#delivered-list');
    if (!box) return;
    var r = await sb.storage.from('deliveries').list('jobs/' + j.id);
    var files = r.data || [];
    if (!files.length) { box.innerHTML = '<p class="hint">مفيش ملفات مسلّمة لسه.</p>'; return; }
    var out = [];
    for (var i = 0; i < files.length; i++) {
      var sg = await sb.storage.from('deliveries').createSignedUrl('jobs/' + j.id + '/' + files[i].name, 3600);
      out.push('<li><a href="' + esc((sg.data && sg.data.signedUrl) || '#') + '" target="_blank" rel="noopener">' + esc(files[i].name) + '</a></li>');
    }
    box.innerHTML = '<ul class="delivered">' + out.join('') + '</ul>';
  }

  async function uploadDelivery() {
    var j = S.job;
    var f = ($('#deliver-file') || {}).files;
    if (!f || !f[0]) { toast('اختار ملف الأول.', true); return; }
    var file = f[0];
    if (file.size > 20 * 1024 * 1024) { toast('الملف أكبر من 20 ميجا.', true); return; }
    var path = 'jobs/' + j.id + '/' + file.name.replace(/[^\w.\-]+/g, '_');
    var up = await sb.storage.from('deliveries').upload(path, file, { upsert: true });
    if (up.error) { toast(msgFor(up.error), true); return; }
    toast('الملف اترفع.');
    await listDelivered();
  }

  async function loadChat() {
    var j = S.job, log = $('#chat-log');
    if (!log) return;
    var r = await sb.rpc('job_messages_for', { p_job: j.id });
    var msgs = r.data || [];
    log.innerHTML = msgs.length ? msgs.map(function (m) {
      return '<div class="msg' + (m.mine ? ' mine' : '') + '"><div>' + esc(m.body) + '</div>' +
        '<span class="msg-time">' + when(m.created_at) + '</span></div>';
    }).join('') : '<p class="hint">مفيش رسايل لسه.</p>';
    log.scrollTop = log.scrollHeight;
  }

  async function sendMessage() {
    var j = S.job, ta = $('#chat-body');
    if (!ta) return;
    var body = ta.value.trim();
    if (!body) return;
    var r = await sb.rpc('job_post_message', { p_job: j.id, p_body: body });
    if (r.error) {
      var m = String(r.error.message || '');
      if (m.indexOf('contact_blocked') >= 0) {
        var why = m.split(':')[1] || '';
        var map = { link: 'لينك', email: 'إيميل', handle: 'اسم حساب', platform: 'اسم منصة تواصل', number: 'رقم' };
        toast('الرسالة اترفضت: فيها ' + (map[why] || 'وسيلة تواصل') + '. الشات ده بينك وبين الطرف التاني بس، وبيتابعه إدارة الموقع.', true);
      } else {
        toast(msgFor(r.error), true);
      }
      return;
    }
    ta.value = '';
    await loadChat();
  }

  var reportTimer = null;


  async function renderJob(id) {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    var jr = await sb.rpc('my_staff_jobs');
    var mine = (jr.data || []).filter(function (j) { return j.id === id; })[0];
    if (!mine) { toast('الشغل ده مش ليك.', true); location.hash = '#/staff'; return; }
    var tr = await sb.rpc('staff_job_text', { p_job: id });
    if (tr.error) { toast(msgFor(tr.error), true); location.hash = '#/staff'; return; }
    S.job = mine;
    S.jobText = tr.data || [];
    S.jobCh = S.jobText.length ? S.jobText[0].chapter_id : null;
    renderJobView();
    chrome();
  }

  function jobChapterRow(id) {
    return S.jobText.filter(function (c) { return c.chapter_id === id; })[0] || null;
  }

  function renderJobView() {
    var j = S.job;
    var done = S.jobText.filter(function (c) { return (c.delivered_text || '').trim(); }).length;
    app.innerHTML = h`<div class="wrap">
      <div class="ws" id="jws">
        <aside class="ws-side">
          <div class="side-top">
            <a class="back" href="#/staff">→ كل الشغل</a>
            <div class="work-title" style="border:0;background:transparent">${j.work_title || 'شغل'}</div>
            <div class="side-meta">${num(j.word_count)} كلمة · ${num(S.jobText.length)} فصل${raw(j.due_at ? ' · آخر ميعاد ' + when(j.due_at) : '')}</div>
            <div class="side-meta">${num(done)} من ${num(S.jobText.length)} اتسلّم</div>
          </div>
          <ul class="chap-list" id="jchap-list">${raw(S.jobText.map(function (c, i) {
            var has = (c.delivered_text || '').trim();
            return '<li><button type="button" class="chap-btn" data-act="job-chapter" data-id="' + esc(c.chapter_id) + '" aria-current="' +
              (c.chapter_id === S.jobCh ? 'true' : 'false') + '"><span class="ct">' + esc(c.title || ('فصل ' + (i + 1))) + '</span>' +
              '<span class="cw">' + (has ? 'اتسلّم' : 'لسه') + '</span></button></li>';
          }).join(''))}</ul>
          <div class="side-foot"><button type="button" class="ghost small" data-act="job-submit">سلّم الشغل</button></div>
        </aside>
        <section class="ws-main">
          <div class="toolbar" id="jtoolbar">
            <div class="grp">
              <button type="button" class="ghost icon" data-act="jbold" title="غامق"><b>غ</b></button>
              <button type="button" class="ghost icon" data-act="jitalic" title="مائل"><i>م</i></button>
              <button type="button" class="ghost icon" data-act="jsep" title="فاصل مشهد">* * *</button>
            </div>
            <div class="sep"></div>
            <label class="ghost small" style="display:inline-flex;gap:6px;align-items:center">حجم
              <input type="range" id="j-size" min="16" max="30" step="1" style="width:90px"></label>
            <label class="ghost small" style="display:inline-flex;gap:6px;align-items:center">تباعد
              <input type="range" id="j-line" min="1.6" max="2.6" step="0.1" style="width:90px"></label>
            <div class="spacer"></div>
            <span class="counts" id="jcounts"></span>
            <span class="save-state" id="jsave"></span>
          </div>
          <p class="save-note">بيتحفظ تلقائيًا. الشغل محفوظ عند إدارة الموقع، مش على جهازك.</p>
          <div class="chap-head"><input class="chap-title-input" id="jchap-title" type="text" readonly></div>
          <textarea class="editor" id="jeditor" spellcheck="true" lang="ar" dir="rtl" placeholder="اكتب هنا…"></textarea>
        </section>
      </div>
      ${raw(jobExtrasHtml())}
    </div>`;
    openJobChapter(S.jobCh, true);
    loadJobExtras();
  }

  async function openJobChapter(id, first) {
    if (!first && S.jobDirty) await saveJobText(true);
    var row = jobChapterRow(id);
    if (!row) return;
    S.jobCh = id;
    var t = $('#jchap-title'), ed = $('#jeditor');
    if (t) t.value = row.title || '';
    if (ed) ed.value = (row.delivered_text != null && row.delivered_text !== '') ? row.delivered_text : (row.original_text || '');
    S.jobDirty = false;
    var list = $('#jchap-list');
    if (list) {
      Array.prototype.forEach.call(list.querySelectorAll('[data-act=job-chapter]'), function (b) {
        b.setAttribute('aria-current', b.getAttribute('data-id') === id ? 'true' : 'false');
      });
    }
    updateJobCounts();
    var st = $('#jsave'); if (st) st.textContent = '';
    applyJobTypo();
  }

  function updateJobCounts() {
    var ed = $('#jeditor'), c = $('#jcounts');
    if (ed && c) { var k = counts(ed.value); c.textContent = num(k.words) + ' كلمة · ' + num(k.chars) + ' حرف'; }
  }

  function applyJobTypo() {
    var ed = $('#jeditor');
    if (!ed) return;
    var size = $('#j-size'), line = $('#j-line');
    if (size && !size.value) size.value = 20;
    if (line && !line.value) line.value = 2.0;
    ed.style.fontSize = (size ? size.value : 20) + 'px';
    ed.style.lineHeight = (line ? line.value : 2.0);
  }

  async function saveJobText(force) {
    if (!S.job || !S.jobCh) return;
    var ed = $('#jeditor');
    if (!ed) return;
    var txt = ed.value;
    var row = jobChapterRow(S.jobCh);
    if (row && row.delivered_text === txt) { S.jobDirty = false; return; }
    var st = $('#jsave'); if (st) st.textContent = 'بيتحفظ…';
    var r = await sb.rpc('staff_save_text', { p_job: S.job.id, p_chapter: S.jobCh, p_text: txt });
    if (r.error) { if (st) st.textContent = ''; toast(msgFor(r.error), true); return; }
    if (row) row.delivered_text = txt;
    S.jobDirty = false;
    if (st) st.textContent = 'اتحفظ';
  }

  function jwrap(mark) {
    var ed = $('#jeditor');
    if (!ed) return;
    var a = ed.selectionStart, b = ed.selectionEnd, v = ed.value, sel = v.slice(a, b);
    var ins;
    if (mark === 'sep') ins = (a > 0 && v[a - 1] !== '\n' ? '\n\n' : '') + '* * *' + '\n\n';
    else { var m = mark === 'bold' ? '**' : '*'; ins = m + (sel || '') + m; }
    ed.value = v.slice(0, a) + ins + v.slice(b);
    ed.selectionStart = a + (mark === 'sep' ? ins.length : (mark === 'bold' ? 2 : 1));
    ed.selectionEnd = ed.selectionStart + (mark === 'sep' ? 0 : (sel || '').length);
    ed.focus();
    S.jobDirty = true;
    updateJobCounts();
    clearTimeout(jobTimer);
    jobTimer = setTimeout(function () { saveJobText(false); }, 1200);
  }

  async function submitJob() {
    await saveJobText(true);
    var missing = S.jobText.filter(function (c) { return !(c.delivered_text || '').trim(); });
    if (missing.length) { toast('فاضل ' + num(missing.length) + ' فصل ما اتسلّمش.', true); return; }
    if (!confirm('تسلّم الشغل؟ بعد التسليم ما ينفعش تعدّل فيه.')) return;
    var r = await sb.rpc('staff_set_job_status', { p_job: S.job.id, p_status: 'done' });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('الشغل اتسلّم.');
    location.hash = '#/staff';
  }

  async function acceptJob(id) {
    var r = await sb.rpc('staff_accept_job', { p_job: id });
    if (r.error) {
      toast(/job_taken/.test(String(r.error.message)) ? 'حد تاني خد الشغل ده قبلك.' : msgFor(r.error), true);
      renderStaff();
      return;
    }
    toast('الشغل بقى عندك. الساعة بتبدأ من دلوقتي.');
    location.hash = '#/job/' + id;
  }

  async function rateJob(id, stars) {
    var note = ($('#rate-note') || {}).value || null;
    var r = await sb.rpc('rate_job', { p_job: id, p_stars: stars, p_note: note });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('شكرًا، التقييم اتسجل.');
    await loadProof();
  }

  async function setJobStatus(id, status) {
    var r = await sb.rpc('staff_set_job_status', { p_job: id, p_status: status });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast(status === 'done' ? 'الشغل اتسجل خلص، وعدّادك اتحدّث.' : 'الشغل بقى شغال عندك.');
    renderStaff();
  }

  /* ---------------- admin: jobs, staff, rates ---------------- */
  function adminBlock(jobs, staff, list, rates, pending, done) {

    var jobsHtml = jobs.length ? h`<table class="stats-table">
      <thead><tr><th>التاريخ</th><th>الكاتب</th><th>المدقق</th><th>كلمات</th>
        <th>الكاتب بيدفع</th><th>المدقق بياخد</th><th>الهامش</th><th>الحالة</th></tr></thead>
      <tbody>${raw(jobs.map(function (j) {
        return h`<tr>
          <td class="num">${when(j.created_at)}</td>
          <td>${j.author}</td>
          <td>${j.assignee}</td>
          <td class="num">${num(j.word_count)}</td>
          <td class="num">${egp(j.client_total)}<br><span style="color:var(--muted);font-size:.75rem">${num(j.client_price_per_word)} قرش/كلمة</span></td>
          <td class="num">${egp(j.payout_total)}<br><span style="color:var(--muted);font-size:.75rem">${num(j.payout_per_word)} قرش/كلمة</span></td>
          <td class="num">${egp(j.margin)}</td>
          <td>${statusLabel(j.status)}</td>
        </tr>`;
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش شغل لسه.</p>';

    var staffHtml = staff.length ? h`<table class="stats-table">
      <thead><tr><th>الاسم</th><th>الأدوار</th><th>شغل خلص</th><th>كلمات</th><th>مستحق</th><th>مفتوح</th></tr></thead>
      <tbody>${raw(staff.map(function (x) {
        return h`<tr>
          <td>${x.display_name}<br><span dir="ltr" style="color:var(--muted);font-size:.78rem">@${x.username}</span></td>
          <td>${(x.roles || []).map(roleLabel).join(' · ')}</td>
          <td class="num">${num(x.jobs_done)}</td>
          <td class="num">${num(x.words_done)}</td>
          <td class="num">${egp(x.earned)}</td>
          <td class="num">${egp(x.pending)}</td>
        </tr>`;
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش فريق لسه. ضيف أول واحد من تحت.</p>';

    var ratesHtml = rates.length ? h`<table class="stats-table">
      <thead><tr><th>الخدمة</th><th>الدور</th><th>الكاتب بيدفع (قرش/كلمة)</th><th>المدقق بياخد (قرش/كلمة)</th><th></th></tr></thead>
      <tbody>${raw(rates.map(function (r) {
        return h`<tr>
          <td>${r.service}</td><td>${r.role}</td>
          <td><input type="number" min="0" step="1" id="rc-${r.id}" value="${r.client_price_per_word}" style="width:110px;padding:6px 8px"></td>
          <td><input type="number" min="0" step="1" id="rp-${r.id}" value="${r.payout_per_word}" style="width:110px;padding:6px 8px"></td>
          <td><button type="button" class="ghost small" data-act="rate-save" data-id="${r.id}">حفظ</button></td>
        </tr>`;
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش أسعار مسجلة.</p>';

    var openReqs = (pending || []).filter(function (r) { return !done[r.id]; });
    var jobForm = (list.length && openReqs.length) ? h`<form data-form="job" class="job-form">
        <label>الطلب
          <select name="request">${raw(openReqs.map(function (r) {
            return '<option value="' + esc(r.id) + '">' + esc((r.contact_name || 'كاتب') + ' — ' + num(r.word_count) + ' كلمة') + '</option>';
          }).join(''))}</select>
        </label>
        <label>المدقق
          <select name="assignee">${raw(list.map(function (x) {
            return '<option value="' + esc(x.user_id) + '">' + esc(x.display_name || x.username) + '</option>';
          }).join(''))}</select>
        </label>
        <button type="submit">اعمل شغل</button>
      </form>` : h`<p class="hint">${list.length ? 'مفيش طلبات مفتوحة.' : 'ضيف مدقق من قسم الفريق الأول.'}</p>`;
    return h`<div class="panel" style="overflow-x:auto">
        <h2>الشغل</h2>
        <p class="hint">كل شغل التدقيق، بالرقمين والهامش. الأرقام دي بتتحسب على السيرفر وقت إنشاء الشغل وبعدها بتتقفل.</p>
        ${raw(jobForm)}
        ${raw(jobsHtml)}
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>حسابات الفريق</h2>
        <p class="hint">اللي كل واحد مستحق له من الشغل اللي خلص. إدارة الموقع بتسدد بنفسها — مفيش دفع على الموقع.</p>
        ${raw(staffHtml)}
        <form data-form="staff" style="margin-top:18px">
          <div class="grid">
            <div class="field"><label for="s-email">إيميل العضو (لازم يكون له حساب على الموقع)</label>
              <input id="s-email" type="email" name="email" required></div>
            <div class="field"><label>الأدوار</label>
              <label style="display:inline-flex;gap:6px;align-items:center;font-size:.9rem;color:var(--ink)">
                <input type="checkbox" name="role" value="proofreader" checked> مدقق</label>
              <label style="display:inline-flex;gap:6px;align-items:center;font-size:.9rem;color:var(--ink)">
                <input type="checkbox" name="role" value="editor"> محرر</label>
              <label style="display:inline-flex;gap:6px;align-items:center;font-size:.9rem;color:var(--ink)">
                <input type="checkbox" name="role" value="admin"> مشرف</label>
            </div>
          </div>
          <div class="actions"><button type="submit">ضيف عضو</button></div>
        </form>
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>الأسعار</h2>
        <p class="hint">بالقرش للكلمة. أي تغيير بيسري على الشغل الجديد بس — الشغل القديم محتفظ بسعره اللي اتعمل بيه.</p>
        ${raw(ratesHtml)}
      </div>`;
  }

  async function createJob(form) {
    var fd = new FormData(form);
    var reqId = (fd.get('request') || '').toString();
    var assignee = (fd.get('assignee') || '').toString();
    if (!reqId || !assignee) { toast('اختار الطلب والمدقق.', true); return; }
    var r = await sb.rpc('admin_create_job', { p_request_id: reqId, p_assignee: assignee });
    if (r.error) {
      toast(/job_exists/.test(String(r.error.message)) ? 'الطلب ده اتعمله شغل قبل كده.' : msgFor(r.error), true);
      return;
    }
    toast('الشغل اتعمل واتسند.');
    renderStats();
  }

  async function saveRate(id) {
    var c = parseInt((document.getElementById('rc-' + id) || {}).value, 10);
    var p = parseInt((document.getElementById('rp-' + id) || {}).value, 10);
    if (isNaN(c) || isNaN(p) || c < 0 || p < 0) { toast('اكتب أرقام صحيحة بالقرش.', true); return; }
    if (p > c) { toast('المستحق للمدقق أكبر من سعر الكاتب.', true); return; }
    var r = await sb.from('service_rates').update({ client_price_per_word: c, payout_per_word: p }).eq('id', id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('السعر اتحدّث. بيسري على الشغل الجديد بس.');
  }

  async function addStaff(form) {
    var fd = new FormData(form);
    var roles = fd.getAll('role');
    var email = (fd.get('email') || '').toString().trim();
    if (!email) { toast('اكتب إيميل العضو.', true); return; }
    if (!roles.length) { toast('اختار دور واحد على الأقل.', true); return; }
    var r = await sb.rpc('admin_add_staff', { p_email: email, p_roles: roles });
    if (r.error) {
      toast(/no_such_user/.test(String(r.error.message)) ? 'مفيش حساب على الموقع بالإيميل ده. لازم يعمل حساب الأول.' : msgFor(r.error), true);
      return;
    }
    toast('العضو اتضاف.');
    renderStats();
  }

  function adminExtras(reports, ratings) {
    var repHtml = reports.length ? h`<table class="stats-table">
      <thead><tr><th>التاريخ</th><th>المدقق</th><th>المتوسط</th><th>التقييم</th><th>ملاحظات الكاتب</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${raw(reports.map(function (r) {
        return '<tr><td class="num">' + when(r.created_at) + '</td>' +
          '<td>' + esc(r.proofreader || '') + '</td>' +
          '<td class="num">' + (r.avg_stars == null ? '—' : String(r.avg_stars)) + '</td>' +
          '<td class="num">' + (r.stars == null ? '—' : num(r.stars) + ' ★') + '</td>' +
          '<td>' + esc(r.note || '—') + '</td>' +
          '<td>' + (r.status === 'open' ? 'مفتوح' : 'اتقفل') + '</td>' +
          '<td>' + (r.status === 'open' ? '<button type="button" class="ghost small" data-act="close-report" data-id="' + esc(r.id) + '">اقفله</button>' : '') + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش تقارير.</p>';

    var ratHtml = ratings.length ? h`<table class="stats-table">
      <thead><tr><th>المدقق</th><th>عدد التقييمات</th><th>المتوسط</th><th>تقارير مفتوحة</th></tr></thead>
      <tbody>${raw(ratings.map(function (r) {
        return '<tr><td>' + esc(r.display_name || '') + '</td><td class="num">' + num(r.jobs_rated) + '</td>' +
          '<td class="num">' + (r.avg_stars == null ? '—' : String(r.avg_stars)) + '</td>' +
          '<td class="num">' + num(r.open_reports) + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش مدققين متسجلين.</p>';

    return h`<div class="panel" style="overflow-x:auto">
        <h2>تقارير التقييم</h2>
        <p class="hint">أي مدقق متوسط تقييمه بينزل تحت 3.5 نجمة، بيتعمل تقرير هنا لوحده، ومعاه ملاحظات الكاتب على الشغل. المدقق ما بيتبلغش.</p>
        ${raw(repHtml)}
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>تقييمات المدققين</h2>
        ${raw(ratHtml)}
      </div>`;
  }

  function adminLedger(entries) {
    var rows = (entries || []).filter(function (e) { return e.kind !== 'payout' || e.state === 'settled'; });
    var html = rows.length ? h`<table class="stats-table">
      <thead><tr><th>التاريخ</th><th>الحساب</th><th>البند</th><th>الحالة</th><th>المبلغ</th><th>العمل</th><th></th></tr></thead>
      <tbody>${raw(rows.map(function (e) {
        var act = '';
        if (e.kind === 'debt' && e.state === 'open') {
          act = '<button type="button" class="ghost small" data-act="settle-debt" data-id="' + esc(String(e.id)) + '">اتسدد</button>';
        } else if (e.kind === 'earning' && (e.state === 'available' || (e.state === 'pending' && e.release_at && new Date(e.release_at) <= new Date()))) {
          act = '<button type="button" class="ghost small" data-act="pay-out" data-id="' + esc(e.user_id) + '" data-amount="' + e.amount + '">حوّل</button>';
        }
        return '<tr><td class="num">' + when(e.created_at) + '</td>' +
          '<td>' + esc(e.display_name || '') + '</td>' +
          '<td>' + kindLabel(e.kind) + '</td>' +
          '<td>' + stateLabel(e.state) + '</td>' +
          '<td class="num">' + egp(e.amount) + '</td>' +
          '<td>' + esc(e.work_title || '—') + '</td><td>' + act + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش حركة في الحسابات لسه.</p>';

    return h`<div class="panel" style="overflow-x:auto">
      <h2>الحسابات</h2>
      <p class="hint">كل سطر مربوط بشغل. «اتسدد» يسجل إن الكاتب دفع، و«حوّل» يسجل اللي اتحول للمدقق. الموقع مش بيحرك فلوس — ده سجل لما اتحرك بره.</p>
      ${raw(html)}
    </div>`;
  }

  async function settleDebt(id) {
    if (!confirm('تسجل إن المبلغ ده اتسدد؟')) return;
    var r = await sb.rpc('admin_settle_debt', { p_entry: Number(id) });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('اتسجل السداد.');
    renderStats();
  }

  async function payOut(userId, amount) {
    var v = prompt('المبلغ اللي اتحول (بالجنيه)، المتاح ' + egp(amount) + ':', (amount / 100).toFixed(2));
    if (v === null) return;
    var piastres = Math.round(parseFloat(v) * 100);
    if (isNaN(piastres) || piastres <= 0) { toast('اكتب مبلغ صحيح.', true); return; }
    var r = await sb.rpc('admin_record_payout', { p_user: userId, p_amount: piastres, p_note: 'تحويل من إدارة الموقع' });
    if (r.error) {
      toast(/more_than_available/.test(String(r.error.message)) ? 'المبلغ أكبر من المتاح للمدقق.' : msgFor(r.error), true);
      return;
    }
    toast('اتسجل التحويل.');
    renderStats();
  }

  async function closeReport(id) {
    var r = await sb.rpc('admin_close_report', { p_id: id });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('التقرير اتقفل.');
    renderStats();
  }

  /* ---------------- owner analytics ---------------- */
  async function renderStats() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    if (!S.admin) { app.innerHTML = h`<div class="wrap"><div class="panel"><h2>مش متاح</h2><p class="hint">الصفحة دي للمالك.</p></div></div>`; return; }
    var r = await sb.rpc('admin_workspace_stats');
    if (r.error) toast('أرقام الكتاب مش متاحة للحساب ده، بس الشغل والأسعار شغالين.', true);
    var rows = r.data || [];
    var pq = await sb.from('proof_requests')
      .select('id,word_count,chapter_count,kind,contact_name,contact,note,status,created_at,client_total,client_price_per_word')
      .order('created_at', { ascending: false }).limit(50);
    var proofs = pq.data || [];
    var leR = await sb.rpc('admin_ledger_entries', { p_limit: 200 });
    var entries = leR.data || [];
    var repR = await sb.rpc('admin_reports');
    var ratR = await sb.rpc('admin_staff_ratings');
    var reports = repR.data || [];
    var ratings = ratR.data || [];
    var jr = await sb.rpc('admin_jobs');
    var sr = await sb.rpc('admin_staff_summary');
    var lr = await sb.rpc('admin_staff_list');
    var rr = await sb.from('service_rates').select('id,service,role,client_price_per_word,payout_per_word,currency,active').eq('active', true);
    var jobs = jr.data || [], staffRows = sr.data || [], staffList = lr.data || [], rates = rr.data || [];
    var jobReq = {};
    jobs.forEach(function (j) { if (j.request_id) jobReq[j.request_id] = 1; });
    var asgOpts = staffList.map(function (x) {
      return '<option value="' + x.user_id + '">' + esc(x.display_name || x.username) + '</option>';
    }).join('');
    var withWork = rows.filter(function (x) { return (x.chapters_count || 0) > 0; });
    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>النشاط</h1>
        <p>${num(withWork.length)} كاتب شغال من ${num(rows.length)} حساب. أرقام وتواريخ بس — مفيش نص ولا عناوين.</p></div></div>
      <div class="panel" style="overflow-x:auto">
        ${raw(rows.length ? h`<table class="stats-table">
          <thead><tr>
            <th>الكاتب</th><th>أعمال</th><th>فصول</th><th>كلمات</th><th>آخر كتابة</th><th>تصدير</th><th>آخر تصدير</th><th>تواصل</th>
          </tr></thead>
          <tbody>${raw(rows.map(function (x) {
            return h`<tr>
              <td>${x.display_name}<br><span dir="ltr" style="color:var(--muted);font-size:.8rem;display:inline-block">@${x.username}</span></td>
              <td class="num">${num(x.works_count)}</td>
              <td class="num">${num(x.chapters_count)}</td>
              <td class="num">${num(x.words)}</td>
              <td class="num">${when(x.last_wrote_at)}</td>
              <td class="num">${num(x.exports_count)}</td>
              <td class="num">${when(x.last_export_at)}</td>
              <td>${x.has_contact ? 'فيه' : '—'}</td>
            </tr>`;
          }).join(''))}</tbody>
        </table>` : '<p class="hint">مفيش حسابات لسه.</p>')}
        <p class="stat-note">لو محتاج تكتب لكاتب، بيانات تواصله محفوظة في جدول لوحده ويقدر يقراها هو وإنت بس.</p>
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>طلبات التدقيق</h2>
        <p class="hint">كل طلب وصل بعدد الكلمات ووسيلة تواصل. مفيش نص مخطوطة هنا، ومفيش سعر — العرض انت اللي بتحدده.</p>
        ${raw(proofs.length ? h`<table class="stats-table">
          <thead><tr><th>التاريخ</th><th>الكاتب</th><th>النوع</th><th>كلمات</th><th>فصول</th><th>ملاحظة</th><th>الحالة</th><th>الشغل</th></tr></thead>
          <tbody>${raw(proofs.map(function (x) {
            var k = (KINDS[x.kind] || {}).label || x.kind || '—';
            var st = x.status === 'new' ? 'جديد' : x.status === 'answered' ? 'اترد' : 'مقفول';
            return h`<tr>
              <td class="num">${when(x.created_at)}</td>
              <td>${x.contact_name || '—'}<br><span style="color:var(--muted);font-size:.8rem">${x.contact || ''}</span></td>
              <td>${k}</td>
              <td class="num">${num(x.word_count)}</td>
              <td class="num">${num(x.chapter_count)}</td>
              <td>${x.note || '—'}</td>
              <td>${st}</td>
              <td>${raw(jobReq[x.id] ? '<span style="color:var(--muted);font-size:.8rem">اتعمل</span>' : '<span style="color:var(--gold);font-size:.8rem">مستني</span>')}</td>
            </tr>`;
          }).join(''))}</tbody>
        </table>` : '<p class="hint">مفيش طلبات لسه.</p>')}
      </div>
      ${raw(adminBlock(jobs, staffRows, staffList, rates, proofs, jobReq))}
      ${raw(adminExtras(reports, ratings))}
      ${raw(adminLedger(entries))}
    </div>`;
    chrome();
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-act]');
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    var id = btn.getAttribute('data-id');
    e.preventDefault();

    if (act === 'logout') return signOut();
    if (act === 'new-work') { openKindPicker(); return; }
    if (act === 'close-kind') { var kp0 = $('#kindpick'); if (kp0) kp0.remove(); return; }
    if (act === 'pick-kind') { askWorkName(btn.getAttribute('data-kind')); return; }
    if (act === 'open-work') { var kp1 = $('#kindpick'); if (kp1) kp1.remove(); location.hash = '#/w/' + id; return; }
    if (act === 'open-kind') { var kp2 = $('#kindpick'); if (kp2) kp2.remove(); openKindPicker(); return; }
    if (act === 'retype-work') { retypeScreen(id); return; }
    if (act === 'apply-retype') { await applyRetype(id, btn.getAttribute('data-kind')); return; }
    if (act === 'create-work') { await createWork(btn.getAttribute('data-kind')); return; }
    if (act === 'open') { location.hash = '#/w/' + id; return; }
    if (act === 'del-work') {
      if (!confirm('تحذف «' + btn.getAttribute('data-title') + '» وكل فصوله؟ مفيش رجعة.')) return;
      var d = await sb.from('works').delete().eq('id', id);
      if (d.error) { toast(msgFor(d.error), true); return; }
      render();
      return;
    }
    if (act === 'add-chapter') { await addChapter(false); return; }
    if (act === 'toggle-chapters') { $('#ws').classList.toggle('show-chapters'); return; }
    if (act === 'pick-chapter') { await openChapter(id); return; }
    if (act === 'bold') return wrap('bold');
    if (act === 'italic') return wrap('italic');
    if (act === 'sep') return wrap('sep');
    if (act === 'rename-chapter') { var t = $('#chap-title'); if (t) { t.focus(); t.select(); } return; }
    if (act === 'move-up') { await moveChapter(-1); return; }
    if (act === 'move-down') { await moveChapter(1); return; }
    if (act === 'del-chapter') { await deleteChapter(); return; }
    if (act === 'export-work') { await exportWork(); return; }
    if (act === 'export-chapter') { await exportChapter(); return; }
    if (act === 'recover-yes') {
      var rec = S.recovery;
      if (rec && $('#editor')) {
        $('#editor').value = unstampText(rec.body);
        S.dirty = true;
        clearRecover();
        updateCounts();
        await flushSave(true);
      }
      return;
    }
    if (act === 'recover-no') { if (S.ch) dropDraft(S.ch.id); clearRecover(); return; }
    if (act === 'rescue-download') {
      var rs = S.ch && rescuedOf(S.ch.id);
      if (rs) downloadText(stampText(rs.body), safeName((S.work ? S.work.title : 'عمل') + ' - نسخة سابقة') + '.txt');
      return;
    }
    if (act === 'rescue-drop') { if (S.ch) { dropRescued(S.ch.id); renderRecover(); } return; }
    if (act === 'conflict-mine') { await resolveConflict(true); return; }
    if (act === 'conflict-server') { await resolveConflict(false); return; }
    if (act === 'wipe-works') { await wipeWorks(); return; }
    if (act === 'wipe-contact') { await wipeContact(); return; }
    if (act === 'staff-status') { await setJobStatus(id, btn.getAttribute('data-status')); return; }

    if (act === 'rate-save') { await saveRate(id); return; }
    if (act === 'proof-all') {
      S.sel = (selIds().length === S.chapters.length) ? [] : S.chapters.map(function (c) { return c.id; });
      var box = $('#proofbox');
      if (box) box.innerHTML = proofHtml();
      quoteFor();
      return;
    }
    if (act === 'accept-job') { await acceptJob(id); return; }
    if (act === 'open-job') { location.hash = '#/job/' + id; return; }
    if (act === 'job-chapter') { await openJobChapter(id); return; }
    if (act === 'job-submit') { await submitJob(); return; }
    if (act === 'jbold') return jwrap('bold');
    if (act === 'jitalic') return jwrap('italic');
    if (act === 'jsep') return jwrap('sep');
    if (act === 'rate-job') { await rateJob(id, parseInt(btn.getAttribute('data-stars'), 10)); return; }
    if (act === 'send-message') { await sendMessage(); return; }
    if (act === 'upload-delivery') { await uploadDelivery(); return; }
    if (act === 'order-service') { await orderService(id); return; }
    if (act === 'run-analysis') { await runAnalysis(id); return; }
    if (act === 'get-delivery') { var jb = (S.proof && S.proof.job) || null; if (jb) await downloadDelivery(jb); return; }
    if (act === 'settle-debt') { await settleDebt(id); return; }
    if (act === 'pay-out') { await payOut(id, parseInt(btn.getAttribute('data-amount'), 10)); return; }
    if (act === 'get-report') { await showReport(id); return; }
    if (act === 'close-report') { await closeReport(id); return; }
  });

  document.addEventListener('change', function (e) {
    var cb = e.target.closest ? e.target.closest('[data-act=pick-proof-chapter]') : null;
    if (!cb) return;
    var id = cb.getAttribute('data-id');
    var sel = selIds().slice();
    var i = sel.indexOf(id);
    if (cb.checked && i < 0) sel.push(id);
    if (!cb.checked && i >= 0) sel.splice(i, 1);
    S.sel = sel;
    quoteFor();
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'jeditor') {
      S.jobDirty = true;
      updateJobCounts();
      clearTimeout(jobTimer);
      jobTimer = setTimeout(function () { saveJobText(false); }, 1200);
      return;
    }
    if (t.id === 'j-size' || t.id === 'j-line') applyJobTypo();
    if (t.id === 'jreport' && S.job) {
      clearTimeout(reportTimer);
      reportTimer = setTimeout(async function () {
        var r = await sb.rpc('staff_save_report', { p_job: S.job.id, p_body: t.value });
        var st = $('#jsave'); if (st) st.textContent = r.error ? '' : 'اتحفظ';
      }, 1200);
    }
  });

  document.addEventListener('submit', async function (e) {
    var form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    var kind = form.getAttribute('data-form');
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    try {
      if (kind === 'cover-brief') { await sendCoverBrief(form); return; }
      if (kind === 'svc-order') { await sendServiceOrder(form); return; }
      if (kind === 'login') {
        var fd = new FormData(form);
        var ident = (fd.get('identifier') || '').toString().trim();
        var pw = (fd.get('password') || '').toString();
        if (!ident || !pw) return;
        var email = ident;
        if (ident.indexOf('@') === -1) {
          var lr = await sb.rpc('login_by_username', { p_identifier: ident, p_password: pw });
          if (lr.error) { toast(msgFor(lr.error), true); return; }
          if (!lr.data) { toast('الاسم أو كلمة السر غلط.', true); return; }
          email = lr.data;
        }
        var res = await sb.auth.signInWithPassword({ email: email, password: pw });
        if (res.error) { toast(msgFor(res.error), true); return; }
        if (!res.data.session) { toast('الحساب محتاج تأكيد الإيميل الأول. بص على بريدك.', true); return; }
        S.session = res.data.session;
        await loadProfile();
        if (!S.profile) { renderNoProfile(); return; }
        location.hash = '#/';
        route();
        return;
      }
      if (kind === 'contact') { await saveContact(form); return; }
      if (kind === 'proof') { await askProof(form); return; }
      if (kind === 'staff') { await addStaff(form); return; }
      if (kind === 'profile') { await saveProfile(form); return; }
      if (kind === 'job') { await createJob(form); return; }
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  var titleTimer = null, workTitleTimer = null;
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'editor') return onEditorInput();
    if (t.id === 'chap-title') {
      clearTimeout(titleTimer);
      titleTimer = setTimeout(saveTitle, 900);
      return;
    }
    if (t.id === 'work-name') {
      var mirror = $('#work-title');
      if (mirror) mirror.textContent = workName(t.value);
      clearTimeout(workTitleTimer);
      workTitleTimer = setTimeout(async function () {
        var v = workName(t.value);
        S.work.title = v;
        var wr = await sb.from('works').update({ title: v }).eq('id', S.work.id);
        if (wr.error) toast('مش قادر أحفظ اسم العمل.', true);
      }, 900);
      return;
    }
    /* the type is never written from inside the editor: it is chosen in the
       picker, outside, and that is the only place it can change. */
    if (t.id === 't-face') return saveTypo({ typeface: t.value });
    if (t.id === 't-size') return saveTypo({ font_size: parseInt(t.value, 10) });
    if (t.id === 't-line') return saveTypo({ line_height: parseFloat(t.value) });
  });

  document.addEventListener('keydown', function (e) {
    var ed = $('#editor');
    if (!ed || document.activeElement !== ed) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'b' || e.key === 'B') { e.preventDefault(); wrap('bold'); }
    if (e.key === 'i' || e.key === 'I') { e.preventDefault(); wrap('italic'); }
  });

  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', function (e) {
    if (S.dirty) { flushOnHide(); }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushOnHide();
  });
  window.addEventListener('online', function () {
    setSaveState('dirty', 'رجع النت — بنحفظ');
    if (S.dirty) flushSave();
  });
  window.addEventListener('offline', function () {
    if (S.dirty) setSaveState('err', 'غير متصل — محفوظ على الجهاز');
  });

  function renderNoProfile() {
    app.innerHTML = h`<div class="wrap"><div class="gate">
      <h1>الحساب جاهز، ناقص بس اسمك</h1>
      <p class="lede">دخلت بنجاح. اختار اسم مستخدم واسم يظهر للقراء، وبعدها مساحتك تفتح على طول.</p>
      <div class="card">
        <form data-form="profile">
          <div class="field">
            <label for="p-user">اسم المستخدم (حروف إنجليزي صغيرة وأرقام و_ من ٣ لـ٢٤)</label>
            <input id="p-user" type="text" name="username" dir="ltr" required>
          </div>
          <div class="field">
            <label for="p-disp">الاسم اللي يظهر</label>
            <input id="p-disp" type="text" name="display_name" required>
          </div>
          <div class="actions"><button type="submit">افتح المساحة</button></div>
        </form>
      </div>
      <p class="fine">ده نفس الملف اللي بيظهر في سوق السيناريوهات — حساب واحد للموقع كله.</p>
      <p class="fine"><a href="#" data-act="logout">خروج</a></p>
    </div></div>`;
    chrome();
  }

  async function saveProfile(form) {
   Static page + Supabase. Manuscript text is readable only by its owner:
   every table is gated by row-level security on owner_id = auth.uid(),
   and the admin path is an aggregate RPC that never returns text.
   All user text reaches the DOM through esc()/h``, never as raw HTML. */
(function () {
  'use strict';

  var SB_URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var SB_KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  /* The key is pinned, not derived, so the stored session cannot move when
     the library changes how it builds the key. A reload reads the same slot. */
  var SB_STORE = 'sb-yjvwpdsirrdfumobttne-auth-token';
  var sb = window.supabase.createClient(SB_URL, SB_KEY, {
    auth: {
      persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
      storageKey: SB_STORE
    }
  });

  /* The session as it sits in storage, read without waiting on the library.
     A refresh must never land on the sign-in form while this exists: on some
     mobile browsers the library's lock times out on load and getSession()
     answers null even though the session is right there in storage. */
  function storedSession() {
    try {
      var raw = localStorage.getItem(SB_STORE);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || !s.access_token || !s.refresh_token) return null;
      return s;
    } catch (e) { return null; }
  }
  var signedOutOnPurpose = false;

  var app = document.getElementById('app');
  var LS = 'egw:draft:';
  var RESC = 'egw:rescued:';
  var S = {
    session: null, profile: null, admin: false, regOpen: false,
    works: [], work: null, chapters: [], ch: null, chBody: '',
    dirty: false, saving: false, conflict: null, recovery: null,
    offline: !navigator.onLine, pendingWork: false, lastSavedAt: null,
    proof: null, proofreader: false, staffAdmin: false, staff: null,
    sel: null, quote: null, job: null, jobText: [], jobCh: null, jobDirty: false,
    pool: null, myJobs: null, myRating: null, reports: null, ratings: null
  };
  var saveTimer = null, mirrorTimer = null, retryTimer = null;

  /* Work types. Each one carries its own face, size and line spacing,
     because a screenplay set in a novel's face is unusable. Every face
     below is an OFL Google font: free to use and to ship. */
  /* Six types, one card each when a work is created. The type is chosen by
     the writer and stored on the work; it is never read off the title, and it
     can be changed later without touching a letter of what was written. */
  /* A work always has a name. If the writer leaves it empty we say so in
     words, instead of inventing a title or showing a blank line. */
  var NO_NAME = 'عمل بلا اسم';
  function workName(v) { var t = (v == null ? '' : String(v)).trim(); return t || NO_NAME; }

  var KINDS = {
    novel:       { label: 'رواية', unit: 'الفصل الأول', face: 'naskh', size: 20, line: 2.0,
                   blurb: 'حكاية واحدة طويلة، فصول ورا بعض.', hint: '' },
    series:      { label: 'سلسلة روايات', unit: 'الكتاب الأول — الفصل الأول', face: 'naskh', size: 20, line: 2.0,
                   blurb: 'أكتر من كتاب في عالم واحد. العمل هنا السلسلة كلها.',
                   hint: ' السلسلة بتتكتب كعمل واحد: «الكتاب الأول — الفصل الأول»، وبعدين فصول الكتاب الأول، وبعدها «الكتاب الثاني — الفصل الأول».' },
    short_story: { label: 'قصة قصيرة', unit: 'القصة الأولى', face: 'amiri', size: 19, line: 1.95,
                   blurb: 'قصة واحدة، أو مجموعة قصص في ملف واحد.', hint: '' },
    screenplay:  { label: 'سيناريو فيلم', unit: 'المشهد الأول', face: 'plex', size: 17, line: 1.7,
                   blurb: 'فيلم واحد. كل فصل هنا مشهد.',
                   hint: ' السيناريو بيطلع بخط السيناريو وحجمه وتباعده، لكن من غير تنسيق عناصر السيناريو (سلاگلاين، أسماء المتكلمين، إندنتات الحوار) — ده لسه مش مبني.' },
    tv_series:   { label: 'مسلسل', unit: 'الحلقة الأولى', face: 'plex', size: 17, line: 1.7,
                   blurb: 'مسلسل. كل فصل هنا حلقة.',
                   hint: ' المسلسل بيتكتب كعمل واحد وكل حلقة فصل. ونفس ملاحظة السيناريو: تنسيق عناصر السيناريو لسه مش مبني.' },
    nonfiction:  { label: 'كتاب غير روائي', unit: 'المقدمة', face: 'naskh', size: 20, line: 2.0,
                   blurb: 'كتاب فكري أو علمي أو مقال طويل، فصول ومواضيع.', hint: '' }
  };
  var FACES = [
    ['naskh', 'نسخ — Noto Naskh Arabic'],
    ['amiri', 'أميري — Amiri'],
    ['plex', 'IBM Plex Sans Arabic'],
    ['system', 'جورجيا — Times New Roman']
  ];

  /* ---------------- helpers ---------------- */
  function raw(s) { return { __raw: String(s) }; }
  function esc(v) {
    if (v == null) return '';
    if (typeof v === 'object' && v.__raw !== undefined) return v.__raw;
    return String(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function h(strings) {
    var vals = Array.prototype.slice.call(arguments, 1), out = '';
    for (var i = 0; i < strings.length; i++) {
      out += strings[i];
      if (i < vals.length) out += esc(vals[i]);
    }
    return out;
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  /* A service is priced by its own unit. Showing a per-work price as a
     per-100-words rate multiplies a cover by the length of the manuscript. */
  var SVC_UNIT = { proofreading: 'word', article_proofreading: 'word', editorial: '1000_words',
                   analysis: 'work', cover_design: 'work', cover_revision: 'work' };
  /* The floor is a real number on the rate row. When it is what decided the
     price, the writer is told so, instead of seeing a total that does not match
     the words he wrote. */
  function unitsOf(service, words) {
    return SVC_UNIT[service] === 'work' ? 1
      : SVC_UNIT[service] === '1000_words' ? Math.max(1, Math.ceil((words || 0) / 1000))
      : (words || 0);
  }
  /* quote_service calls the net client_net, quote_proof calls it client_total.
     Both are the writer's net before VAT, so read whichever the call returned. */
  function netOf(q) {
    if (!q) return 0;
    return q.client_net != null ? q.client_net : (q.client_total || 0);
  }
  function floorApplies(service, q) {
    if (!q || !q.word_count) return false;
    return netOf(q) > (q.client_price_per_word || 0) * unitsOf(service, q.word_count);
  }
  function floorNote(service, q) {
    if (!floorApplies(service, q)) return '';
    return '<span class="price-note">الحد الأدنى للخدمة ' + egp(netOf(q)) + ' — الطلب أصغر من إن السعر يتحسب بالكلمة.</span>';
  }

  function rateLine(service, perUnit) {
    var u = SVC_UNIT[service] || 'word';
    if (u === 'work') return egp(perUnit) + ' للعمل';
    if (u === '1000_words') return egp(perUnit) + ' لكل 1000 كلمة';
    return egp(perUnit) + ' للكلمة';
  }
  function amountLine(service, perUnit, words) {
    var u = SVC_UNIT[service] || 'word';
    if (u === 'work') return rateLine(service, perUnit);
    if (u === '1000_words') {
      var units = Math.max(1, Math.ceil((words || 0) / 1000));
      return num(units) + ' × ' + rateLine(service, perUnit);
    }
    return num(words) + ' كلمة × ' + rateLine(service, perUnit);
  }
  function num(n) {
    try { return new Intl.NumberFormat('ar-EG').format(n || 0); } catch (e) { return String(n || 0); }
  }
  function egp(piastres) {
    var n = (Number(piastres) || 0) / 100;
    try {
      /* Arabic-Indic digits, but ASCII separators: the Arabic decimal and
         group marks are almost invisible, and a reader takes ١٬٠٠٥٫٦٤ for a
         six-figure sum. One rule for every money figure on every screen. */
      /* Arabic-Indic digits with an ASCII comma and point. A whole amount
         drops its ".00": a point between digits at this size is invisible, and
         "٣٤٢.٠٠" then reads as 34200. */
      return new Intl.NumberFormat('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
        .format(n).replace(/\u066C/g, ',').replace(/\u066B/g, '.') + ' ج.م';
    } catch (e) { return n.toFixed(2) + ' ج.م'; }
  }
  function when(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    } catch (e) { return '—'; }
  }
  function toast(text, bad) {
    var box = document.getElementById('toast');
    if (!box) return;
    box.textContent = text;
    box.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { box.className = 'toast'; }, 4200);
  }
  function counts(t) {
    t = t || '';
    var cleaned = t.replace(/[\u0640\u200b-\u200f\ufeff]/g, '');
    var m = cleaned.match(/[^\s]+/g);
    return { words: m ? m.length : 0, chars: t.replace(/\s/g, '').length };
  }
  function msgFor(err) {
    var m = (err && (err.message || err.error_description || err.msg)) || '';
    if (/not_admin/.test(m)) return 'الأمر ده للمالك بس.';
    if (/not_your_role/.test(m)) return 'الوظيفة دي مش لحسابك — الدور اللي عندك مش هو اللي الخدمة دي بتطلبه.';
    if (/not_a_proofreader/.test(m)) return 'الوظيفة دي مش لحسابك — الدور اللي عندك مش هو اللي الخدمة دي بتطلبه.';
    if (/rate_limited/.test(m)) return 'محاولات كتير. استنى دقيقة وحاول تاني.';
    if (/Invalid login credentials|invalid_grant/i.test(m)) return 'الإيميل أو كلمة السر غلط.';
    if (/already registered|user_already_exists/i.test(m)) return 'الإيميل ده متسجل قبل كده.';
    if (/weak_password|Password should be at least/i.test(m)) return 'كلمة السر قصيرة. خليها ٨ حروف على الأقل.';
    if (/signups? not allowed|signup_disabled|Signups not allowed/i.test(m)) return 'التسجيل مقفول دلوقتي.';
    if (/username_taken/.test(m)) return 'اسم المستخدم ده محجوز.';
    if (/invalid_username/.test(m)) return 'اسم المستخدم: حروف إنجليزي صغيرة وأرقام و_ من ٣ لـ٢٤.';
    if (/row-level security|permission denied|42501/i.test(m)) return 'مش مسموح بالعملية دي.';
    if (/JWT|jwt|session/i.test(m)) return 'انتهت الجلسة. سجّل الدخول تاني.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'النت قطع. اللي كتبته محفوظ على الجهاز.';
    return 'حصل خطأ. جرّب تاني.';
  }

  /* ---------------- auth ---------------- */
  async function loadProfile() {
    S.profile = null; S.admin = false;
    if (!S.session) return;
    var r = await sb.from('profiles').select('id,username,display_name,bio,country')
      .eq('id', S.session.user.id).maybeSingle();
    S.profile = r.data || null;
    if (S.profile) {
      var a = await sb.rpc('is_admin');
      S.admin = a.data === true;
      var pr = await sb.rpc('has_role', { p_role: 'proofreader' });
      S.proofreader = pr.data === true;
      var sa = await sb.rpc('is_staff_admin');
      S.staffAdmin = sa.data === true || S.admin;
    }
  }

  async function signOut() {
    signedOutOnPurpose = true;
    await flushSave(true);
    await sb.auth.signOut();
    S.session = null; S.profile = null; S.admin = false;
    S.work = null; S.chapters = []; S.ch = null;
    location.hash = '#/';
    render();
  }

  /* ---------------- chrome ---------------- */
  function chrome() {
    var nav = document.getElementById('nav');
    if (!nav) return;
    var out = h`<a href="../index.html">الموقع</a><a href="../market/index.html">سوق السيناريوهات</a>`;
    if (S.session) {
      out += h`<a href="#/">مساحتي</a>`;
      if (S.proofreader) out += h`<a href="#/staff">الشغل</a>`;
      if (S.staffAdmin) out += h`<a href="#/stats">النشاط</a>`;
      out += h`<a href="#/services">الخدمات</a>`;
      out += h`<a href="#/contact">بياناتي</a>`;
      out += h`<a href="#" data-act="logout">خروج</a>`;
    }
    nav.innerHTML = out;
  }

  /* ---------------- routing ---------------- */
  function route() {
    var hash = location.hash.replace(/^#\/?/, '');
    var parts = hash.split('/').filter(Boolean);
    if (!S.session) return renderGate();
    if (!S.profile) return renderNoProfile();
    if (parts[0] === 'w' && parts[1]) return renderEditor(parts[1]);
    if (parts[0] === 'profile') return renderNoProfile();
    if (parts[0] === 'staff') return renderStaff();
    if (parts[0] === 'job' && parts[1]) return renderJob(parts[1]);
    if (parts[0] === 'stats') return renderStats();
    if (parts[0] === 'contact') return renderContact();
    if (parts[0] === 'services') return renderCatalogue();
    return renderWorks();
  }

  function render() { route(); }

  /* ---------------- gate ---------------- */
  function renderGate() {
    var reg = S.regOpen;
    /* a sign-in link may carry the username, never the password */
    var qs = new URLSearchParams(location.search);
    var pre = qs.get('u') || qs.get('email') || qs.get('username') || '';
    app.innerHTML = h`<div class="wrap"><div class="gate">
      <h1>مساحة الكاتب</h1>
      <p class="lede">مكان خاص تكتب فيه روايتك فصلاً فصلاً، ويُحفظ أولاً بأول، وتصدّره ملف وورد جاهزًا. اللي بتكتبه لا يقرأه أحد غيرك.</p>
      ${raw(reg ? '' : '<div class="closed"><b>الحساب بالدعوة بس.</b><br>لو وصلك لينك دعوة على إيميلك، كمّل التسجيل منه وحدد كلمة السر، وبعدها سجّل الدخول هنا. لو محتاج دعوة اكتب لنا على hany.r.elframawy@gmail.com.</div>')}
      <div class="card">
        <form data-form="login" autocomplete="on">
          <div class="field">
            <label for="lg-id">الإيميل أو اسم المستخدم</label>
            <input id="lg-id" type="text" name="identifier" autocomplete="username" value="${pre}" required>
          </div>
          <div class="field">
            <label for="lg-pw">كلمة السر</label>
            <input id="lg-pw" type="password" name="password" autocomplete="current-password" required>
          </div>
          <div class="actions">
            <button type="submit">دخول</button>
            <span class="fine">نسيت كلمة السر؟ اكتب لنا على hany.r.elframawy@gmail.com</span>
          </div>
        </form>
      </div>
      <p class="fine">الحساب واحد للموقع كله: مساحة الكاتب وسوق السيناريوهات.${raw(reg ? ' <a href="../market/index.html#/signup">مفيش حساب؟ اعمل واحد من السوق.</a>' : ' <span>الدخول بالدعوة.</span>')}</p>
    </div></div>`;
    chrome();
  }

  /* ---------------- works list ---------------- */
  async function loadWorks() {
    S.worksError = null;
    var r = await sb.from('works')
      .select('id,title,subtitle,kind,created_at,updated_at,last_wrote_at')
      .order('updated_at', { ascending: false });
    if (r.error) { S.worksError = r.error; S.works = []; return; }
    S.works = r.data || [];
    var meta = await sb.from('chapters').select('id,work_id,word_count,title');
    var agg = {};
    (meta.data || []).forEach(function (c) {
      var a = agg[c.work_id] || (agg[c.work_id] = { n: 0, words: 0 });
      a.n++; a.words += c.word_count || 0;
    });
    S.works.forEach(function (w) { w._n = (agg[w.id] || {}).n || 0; w._words = (agg[w.id] || {}).words || 0; });
  }

  async function renderWorks() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    await loadWorks();
    if (S.worksError) {
      app.innerHTML = h`<div class="wrap"><div class="panel"><h2>مش قادر أفتح مساحتك دلوقتي</h2>
        <p class="hint">جرّب تحديث الصفحة. لو المشكلة فضلت، ابعت لنا على hany.r.elframawy@gmail.com ومفيش حاجة من اللي كتبته بتضيع.</p></div></div>`;
      chrome();
      return;
    }
    var body = S.works.length ? raw(h`<ul class="works">${raw(S.works.map(function (w) {
      return h`<li class="work-card">
        <div class="meta">
          <h2>${w.title}</h2>
          <div class="sub">${kindName(w.kind)} · ${w._n ? num(w._n) + ' فصل · ' + num(w._words) + ' كلمة' : 'فاضي'} · آخر كتابة ${when(w.last_wrote_at || w.updated_at)}</div>
        </div>
        <div class="acts">
          <button type="button" data-act="open" data-id="${w.id}">افتح</button>
          <button type="button" class="ghost small" data-act="del-work" data-id="${w.id}" data-title="${w.title}">حذف</button>
        </div>
      </li>`;
    }).join(''))}</ul>`) : raw('<div class="empty"><p>مفيش عمل لسه. ابدأ واحد جديد واكتب أول فصل.</p></div>');

    app.innerHTML = h`<div class="wrap">
      <div class="ws-head">
        <div>
          <h1>مساحتي</h1>
          <p>${S.profile ? 'أهلاً ' + S.profile.display_name : ''} · أعمالك محفوظة على السيرفر ومربوطة بحسابك وحده.</p>
        </div>
        <div><button type="button" data-act="new-work">عمل جديد</button></div>
      </div>
      ${body}
    </div>`;
    chrome();
  }

  /* ---------------- editor ---------------- */
  async function openWork(id) {
    var wr = await sb.from('works').select('*').eq('id', id).maybeSingle();
    if (!wr.data) { toast('العمل ده مش موجود.', true); location.hash = '#/'; return; }
    S.work = wr.data;
    var cr = await sb.from('chapters').select('id,title,position,word_count,char_count,rev,updated_at')
      .eq('work_id', id).order('position', { ascending: true }).order('created_at', { ascending: true });
    S.chapters = cr.data || [];
    if (!S.chapters.length) await addChapter(true);
    renderEditorView();
    await openChapter(S.chapters[0].id);
    loadProof();
  }

  function renderEditor(id) {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    openWork(id).then(function () { chrome(); });
  }

  function renderEditorView() {
    var w = S.work;
    var total = S.chapters.reduce(function (a, c) { return a + (c.word_count || 0); }, 0);
    app.innerHTML = h`<div class="wrap">
      <div class="ws" id="ws">
        <aside class="ws-side">
          <div class="side-top">
            <a class="back" href="#/">→ كل الأعمال</a>
            <div class="work-title" id="work-title">${workName(w.title)}</div>
            <div class="side-meta" id="work-meta">${num(S.chapters.length)} فصل${total ? ' · ' + num(total) + ' كلمة' : ''}</div>
          </div>
          <ul class="chap-list" id="chap-list"></ul>
          <div class="side-foot">
            <button type="button" class="ghost small" data-act="add-chapter">+ فصل</button>
            <button type="button" class="ghost small" data-act="toggle-chapters" id="ch-toggle">الفصول</button>
          </div>
        </aside>
        <section class="ws-main">
          <div class="work-name">
            <label for="work-name">اسم العمل</label>
            <input id="work-name" type="text" maxlength="160" value="${esc(w.title === NO_NAME ? '' : w.title)}"
                   placeholder="اسم العمل" autocomplete="off">
            <span class="hint">الاسم ده هو اللي يظهر في قائمة أعمالك، وفي اختيار العمل في الخدمات، وعلى ملف الوورد اللي بتصدّره.</span>
            <span class="work-kind-line">نوع العمل: <b id="work-kind">${(KINDS[w.kind] || {}).label || ''}</b> — بيتغيّر من بره المحرر، من شاشة النوع.</span>
          </div>
          <div class="toolbar" id="toolbar">
            <button type="button" class="ghost small only-mobile" data-act="toggle-chapters">الفصول</button>
            <div class="grp">
              <button type="button" class="ghost icon" data-act="bold" title="غامق (Ctrl+B)"><b>غ</b></button>
              <button type="button" class="ghost icon" data-act="italic" title="مائل (Ctrl+I)"><i>م</i></button>
              <button type="button" class="ghost icon" data-act="sep" title="فاصل مشهد">* * *</button>
            </div>
            <div class="sep"></div>
            <div class="grp">
              <button type="button" class="ghost icon only-wide" data-act="rename-chapter" title="تغيير اسم الفصل">اسم</button>
              <button type="button" class="ghost icon" data-act="move-up" title="فصل لفوق">↑</button>
              <button type="button" class="ghost icon" data-act="move-down" title="فصل لتحت">↓</button>
              <button type="button" class="ghost icon danger" data-act="del-chapter" title="حذف الفصل">حذف</button>
            </div>
            <div class="spacer"></div>
            <span class="counts" id="counts"></span>
            <span class="save-state" id="save-state"></span>
          </div>
          <p class="save-note">بيتحفظ تلقائيًا كل ثانية تقريبًا. أسوأ حالة ممكنة: أقل من ثانية من الكتابة، لو المتصفح اتقفل فجأة من غير أي إشارة.</p>
          <div id="recover"></div>
          <div class="chap-head"><input class="chap-title-input" id="chap-title" type="text" aria-label="عنوان الفصل"></div>
          <textarea class="editor" id="editor" spellcheck="true" lang="ar" dir="rtl" placeholder="اكتب هنا…"></textarea>
          <div class="typo" id="typo">
            <div class="typo-row">
              <label>الخط
                <select id="t-face">${raw(FACES_OPTS())}</select>
              </label>
              <label>الحجم
                <input id="t-size" type="range" min="16" max="30" step="1">
              </label>
              <label>تباعد السطور
                <input id="t-line" type="range" min="1.6" max="2.6" step="0.1">
              </label>
            </div>
            <p class="typo-note" id="typo-note"></p>
            <div class="typo-acts">
              <button type="button" class="ghost small" data-act="export-work">تصدير العمل Word</button>
              <button type="button" class="ghost small" data-act="export-chapter">تصدير الفصل Word</button>
            </div>
          </div>
        </section>
      </div>
      <div id="proofbox"></div>
      <div id="report-view" class="panel" style="display:none"></div>
    </div>`;
    applyTypo();
    renderChapterList();
  }

  function renderChapterList() {
    var list = $('#chap-list');
    if (!list) return;
    list.innerHTML = S.chapters.map(function (c, i) {
      var cur = S.ch && S.ch.id === c.id;
      return h`<li><button type="button" class="chap-btn" data-act="pick-chapter" data-id="${c.id}" aria-current="${cur ? 'true' : 'false'}">
        <span class="ct">${c.title}</span>
        <span class="cw">${c.word_count ? num(c.word_count) + ' كلمة' : 'لسه فاضي'}</span>
      </button></li>`;
    }).join('');
    var meta = $('#work-meta');
    if (meta) {
      var total = S.chapters.reduce(function (a, c) { return a + (c.word_count || 0); }, 0);
      meta.textContent = num(S.chapters.length) + ' فصل' + (total ? ' · ' + num(total) + ' كلمة' : '');
    }
  }

  function kindName(k) { return (KINDS[k] || {}).label || k || '—'; }

  /* One screen, two things: the six types for a new work, and the works he
     already has, by their own names, so opening one never goes back through
     the type choice. */
  function kindCards(mode, workId) {
    var act = mode === 'retype' ? 'apply-retype' : 'pick-kind';
    return Object.keys(KINDS).map(function (k) {
      var v = KINDS[k];
      return '<button type="button" class="kind-card" data-act="' + act + '" data-kind="' + k + '"' +
        (workId ? ' data-id="' + esc(workId) + '"' : '') + '>'
        + '<span class="kc-name">' + esc(v.label) + '</span>'
        + '<span class="kc-blurb">' + esc(v.blurb) + '</span>'
        + '<span class="kc-unit">يبدأ بـ: ' + esc(v.unit) + '</span>'
        + '</button>';
    }).join('');
  }

  function openKindPicker() {
    var old = $('#kindpick');
    if (old) { old.scrollIntoView({ block: 'center' }); return; }
    var works = (S.works || []);
    var worksHtml = works.length ? '<div class="pick-works">' + works.map(function (w) {
      return '<div class="pick-work">' +
        '<button type="button" class="pick-open" data-act="open-work" data-id="' + esc(w.id) + '">' +
          '<span class="pw-name">' + esc(workName(w.title)) + '</span>' +
          '<span class="pw-meta">' + esc((KINDS[w.kind] || {}).label || '') + ' · ' +
            (w._n ? num(w._n) + ' فصل · ' + num(w._words) + ' كلمة' : 'لسه فاضي') + '</span>' +
        '</button>' +
        '<button type="button" class="ghost small" data-act="retype-work" data-id="' + esc(w.id) + '">تغيير النوع</button>' +
      '</div>';
    }).join('') + '</div>'
      : '<p class="hint">مفيش أعمال لسه.</p>';

    var box = document.createElement('div');
    box.className = 'kindpick';
    box.id = 'kindpick';
    box.innerHTML = '<div class="kindpick-in">'
      + '<h2>أعمالك</h2>'
      + '<p class="hint">افتح عمل من هنا على طول. نوع العمل بيتغيّر من الشاشة دي، مش من جوه المحرر.</p>'
      + worksHtml
      + '<h2 style="margin-top:22px">عمل جديد</h2>'
      + '<p class="hint">اختار النوع الأول، وبعدها اسم العمل. الاختيار بيظبط شكل المساحة وأول وحدة في العمل، وتقدر تغيّره بعدين من الشاشة دي من غير ما يتغيّر حرف كتبته.</p>'
      + '<div class="kind-grid">' + kindCards('new', null) + '</div>'
      + '<div class="kindpick-foot"><button type="button" class="ghost" data-act="close-kind">إلغاء</button></div>'
      + '</div>';
    document.body.appendChild(box);
  }

  /* Re-typing an existing work: said plainly, and the text is untouched —
     only the work's kind and its typesetting change. */
  function retypeScreen(workId) {
    var w = (S.works || []).filter(function (x) { return x.id === workId; })[0];
    var box = $('#kindpick');
    if (!box || !w) return;
    box.querySelector('.kindpick-in').innerHTML =
      '<h2>تغيير نوع «' + esc(workName(w.title)) + '»</h2>'
      + '<p class="hint">النوع الحالي: <b>' + esc((KINDS[w.kind] || {}).label || '—') + '</b>. ' +
        'لو غيّرته، النص كله بيفضل زي ما هو بنفس الكلمات، واللي بيتغيّر هو شكل المساحة وأول وحدة فيها. مفيش حرف بيضيع.</p>'
      + '<div class="kind-grid">' + kindCards('retype', workId) + '</div>'
      + '<div class="kindpick-foot"><button type="button" class="ghost" data-act="open-kind">رجوع</button></div>';
  }

  async function applyRetype(workId, kind) {
    var k = KINDS[kind];
    if (!k) return;
    var r = await sb.from('works')
      .update({ kind: kind, typeface: k.face, font_size: k.size, line_height: k.line })
      .eq('id', workId);
    if (r.error) { toast(msgFor(r.error), true); return; }
    var w = (S.works || []).filter(function (x) { return x.id === workId; })[0];
    if (w) { w.kind = kind; w.typeface = k.face; }
    var box = $('#kindpick');
    if (box) box.remove();
    toast('بقى ' + k.label + '. النص زي ما هو.');
    location.hash = '#/w/' + workId;
    if (S.work && S.work.id === workId) render();
  }

  /* Type first, then the name: the work is not created until both are known,
     so nothing is ever born called "new work". */
  function askWorkName(kind) {
    var k = KINDS[kind] || KINDS.novel;
    var box = $('#kindpick');
    if (!box) return;
    box.querySelector('.kindpick-in').innerHTML =
      '<h2>' + esc(k.label) + '</h2>' +
      '<p class="hint">إيه اسم العمل؟ ده الاسم اللي هيظهر في قائمة أعمالك وفي اختيار العمل في الخدمات وعلى ملف الوورد. تقدر تغيّره بعدين من جوه العمل.</p>' +
      '<div class="field"><label for="new-work-name">اسم العمل</label>' +
      '<input id="new-work-name" type="text" maxlength="160" placeholder="مثال: يويافينيا" autocomplete="off"></div>' +
      '<div class="kindpick-foot"><button type="button" class="ghost" data-act="close-kind">إلغاء</button>' +
      '<button type="button" data-act="create-work" data-kind="' + esc(kind) + '">ابدأ الكتابة</button></div>';
    var inp = $('#new-work-name');
    if (inp) { inp.focus(); inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); createWork(kind); } }); }
  }

  async function createWork(kind) {
    var k = KINDS[kind] || KINDS.novel;
    if (S.creating) return;
    var nameEl = $('#new-work-name');
    var title = workName(nameEl ? nameEl.value : '');
    S.creating = true;
    var r = await sb.from('works').insert({
      owner_id: S.session.user.id, title: title, kind: kind,
      typeface: k.face, font_size: k.size, line_height: k.line
    }).select('id').maybeSingle();
    S.creating = false;
    if (r.error) { toast(msgFor(r.error), true); return; }
    S.pendingUnit = k.unit;
    var kp = $('#kindpick');
    if (kp) kp.remove();
    location.hash = '#/w/' + r.data.id;
  }

  function FACES_OPTS() {
    return FACES.map(function (f) {
      return '<option value="' + f[0] + '">' + esc(f[1]) + '</option>';
    }).join('');
  }

  function applyTypo() {
    var ed = $('#editor');
    if (!ed || !S.work) return;
    ed.setAttribute('data-face', S.work.typeface || 'naskh');
    ed.style.fontSize = (S.work.font_size || 20) + 'px';
    ed.style.lineHeight = String(S.work.line_height || 2);
    var kindTag = $('#work-kind');
    if (kindTag) kindTag.textContent = (KINDS[S.work.kind] || {}).label || '';
    if ($('#t-face')) $('#t-face').value = S.work.typeface || 'naskh';
    if ($('#t-size')) $('#t-size').value = S.work.font_size || 20;
    if ($('#t-line')) $('#t-line').value = S.work.line_height || 2;
    var note = $('#typo-note');
    if (note) {
      var base = 'الخط والحجم والتباعد بيتنقلوا لملف الوورد زي ما هما هنا. ولو الخط مش متسطب على جهاز اللي هيفتح الملف، وورد بيستبدله بخط تاني — الحجم والتباعد بيفضلوا زي ما هما.';
      note.textContent = base + ((KINDS[S.work.kind] || {}).hint || '');
    }
  }

  /* ---------------- chapters ---------------- */
  async function addChapter(silent) {
    await flushSave(true);
    var maxPos = S.chapters.length ? Math.max.apply(null, S.chapters.map(function (c) { return c.position; })) : -1;
    var first = S.pendingUnit || 'فصل جديد';
    S.pendingUnit = null;
    var r = await sb.from('chapters').insert({
      work_id: S.work.id, owner_id: S.session.user.id,
      title: first, body: '', position: maxPos + 1
    }).select('id,title,position,word_count,char_count,rev,updated_at').maybeSingle();
    if (r.error) { toast(msgFor(r.error), true); return null; }
    S.chapters.push(r.data);
    if (!silent) {
      renderChapterList();
      await openChapter(r.data.id);
      var t = $('#chap-title');
      if (t) { t.focus(); t.select(); }
    }
    return r.data;
  }

  async function openChapter(id) {
    await flushSave(true);
    clearRecover();
    var r = await sb.from('chapters').select('id,title,body,rev,word_count,char_count')
      .eq('id', id).maybeSingle();
    if (!r.data) { toast('الفصل ده مش موجود.', true); return; }
    S.ch = { id: r.data.id, title: r.data.title };
    S.chBody = r.data.body || '';
    S.rev = r.data.rev || 0;
    S.dirty = false;
    var ed = $('#editor'), ti = $('#chap-title');
    if (ed) ed.value = S.chBody;
    if (ti) ti.value = S.ch.title;
    setSaveState('saved', 'محفوظ');
    updateCounts();
    renderChapterList();
    checkDraft();
    if (window.innerWidth <= 820 && $('#ws')) $('#ws').classList.remove('show-chapters');
  }

  function updateCounts() {
    var ed = $('#editor'), box = $('#counts');
    if (!ed || !box) return;
    var c = counts(ed.value);
    var total = S.chapters.reduce(function (a, x) {
      return a + (S.ch && x.id === S.ch.id ? c.words : (x.word_count || 0));
    }, 0);
    box.textContent = num(c.words) + ' كلمة · ' + num(c.chars) + ' حرف · العمل ' + num(total);
  }

  function setSaveState(kind, text) {
    var el = $('#save-state');
    if (!el) return;
    el.className = 'save-state ' + kind;
    el.textContent = text;
  }

  /* ---------------- autosave ---------------- */
  function onEditorInput() {
    if (!S.ch) return;
    S.dirty = true;
    setSaveState('dirty', 'جارٍ الحفظ…');
    updateCounts();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { flushSave(); }, 1200);
    clearTimeout(mirrorTimer);
    mirrorTimer = setTimeout(mirrorDraft, 400);
  }

  function mirrorDraft() {
    if (!S.ch) return;
    var ed = $('#editor');
    if (!ed) return;
    try {
      localStorage.setItem(LS + S.ch.id, JSON.stringify({
        body: ed.value, rev: S.rev, ts: Date.now(), title: S.ch.title
      }));
    } catch (e) { /* private mode or full */ }
  }

  function readDraft(id) {
    try {
      var raw = localStorage.getItem(LS + id);
      if (!raw) return null;
      var d = JSON.parse(raw);
      return d && typeof d.body === 'string' ? d : null;
    } catch (e) { return null; }
  }

  function dropDraft(id) {
    try { localStorage.removeItem(LS + id); } catch (e) {}
  }

  async function flushSave(force) {
    clearTimeout(saveTimer);
    if (!S.ch || !S.dirty) return true;
    if (S.saving) { S.pendingWork = true; return false; }
    var ed = $('#editor');
    if (!ed) return true;
    var body = ed.value, c = counts(body), rev = S.rev;
    if (!navigator.onLine) {
      mirrorDraft();
      setSaveState('err', 'غير متصل — محفوظ على الجهاز');
      scheduleRetry();
      return false;
    }
    S.saving = true;
    var r = await sb.from('chapters').update({
      body: body, word_count: c.words, char_count: c.chars, rev: rev + 1
    }).eq('id', S.ch.id).eq('rev', rev).select('rev').maybeSingle();
    S.saving = false;

    if (r.error) {
      mirrorDraft();
      setSaveState('err', 'تعذّر الحفظ — بنعيد');
      scheduleRetry();
      return false;
    }
    if (!r.data) {
      mirrorDraft();
      S.conflict = { body: body, words: c.words, chars: c.chars, rev: rev };
      setSaveState('err', 'نسخة أحدث على السيرفر');
      showConflict();
      return false;
    }
    S.rev = r.data.rev;
    S.lastSavedAt = new Date();
    var stillDirty = $('#editor') && $('#editor').value !== body;
    S.dirty = stillDirty;
    var row = S.chapters.filter(function (x) { return x.id === S.ch.id; })[0];
    if (row) { row.word_count = c.words; row.char_count = c.chars; }
    dropDraft(S.ch.id);
    renderChapterList();
    updateCounts();
    if (stillDirty) { setSaveState('dirty', 'جارٍ الحفظ…'); return flushSave(); }
    setSaveState('saved', 'محفوظ ' + new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }));
    if (S.pendingWork) { S.pendingWork = false; return flushSave(); }
    return true;
  }

  function scheduleRetry() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () {
      if (S.dirty) flushSave();
    }, 6000);
  }

  /* Last-chance save when the tab is hidden or closed. keepalive lets the
     request outlive the page. */
  function flushOnHide() {
    if (!S.dirty || !S.ch || !S.session) return;
    var ed = $('#editor');
    if (!ed) return;
    var body = ed.value, c = counts(body);
    mirrorDraft();
    var url = SB_URL + '/rest/v1/chapters?id=eq.' + encodeURIComponent(S.ch.id) + '&rev=eq.' + S.rev;
    try {
      fetch(url, {
        method: 'PATCH', keepalive: true,
        headers: {
          'apikey': SB_KEY,
          'Authorization': 'Bearer ' + S.session.access_token,
          'Content-Type': 'application/json',
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({ body: body, word_count: c.words, char_count: c.chars, rev: S.rev + 1 })
      });
    } catch (e) { /* offline: the local mirror already has it */ }
  }

  /* ---------------- recovery + conflict bars ---------------- */
  function clearRecover() {
    S.recovery = null;
    var box = $('#recover');
    if (box) box.innerHTML = '';
  }

  function checkDraft() {
    if (!S.ch) return;
    var d = readDraft(S.ch.id);
    if (!d || d.body === S.chBody) { if (d) dropDraft(S.ch.id); S.recovery = null; }
    else S.recovery = d;
    renderRecover();
  }

  function renderRecover() {
    var box = $('#recover');
    if (!box) return;
    var out = '';
    if (S.ch) {
      var rs = rescuedOf(S.ch.id);
      if (rs) {
        out += h`<div class="recover">
          <span><b>نسخة السيرفر القديمة محفوظة على الجهاز</b> من ${when(new Date(rs.ts).toISOString())}، بعد ما استبدلتها بنسختك. نزّلها قبل ما تقفل الصفحة.</span>
          <span class="acts">
            <button type="button" class="small" data-act="rescue-download">نزّل النسخة</button>
            <button type="button" class="ghost small" data-act="rescue-drop">امسحها</button>
          </span>
        </div>`;
      }
    }
    if (S.recovery) {
      out += h`<div class="recover">
        <span><b>فيه نص محفوظ على الجهاز</b> من ${when(new Date(S.recovery.ts).toISOString())} ولسه ما وصلش للسيرفر. تسترجعه؟</span>
        <span class="acts">
          <button type="button" class="small" data-act="recover-yes">استرجع</button>
          <button type="button" class="ghost small" data-act="recover-no">امسحه</button>
        </span>
      </div>`;
    }
    box.innerHTML = out;
  }

  function showConflict() {
    var box = $('#recover');
    if (!box) return;
    box.innerHTML = h`<div class="recover">
      <span><b>النسخة اللي على السيرفر أحدث من اللي عندك</b> — يمكن كتبت من جهاز تاني. نسختك محفوظة على الجهاز. لو اخترت نسختك، نسخة السيرفر هتتحفظ على جهازك قبل ما تتستبدل.</span>
      <span class="acts">
        <button type="button" class="small" data-act="conflict-mine">خلّي نسختي</button>
        <button type="button" class="ghost small" data-act="conflict-server">هات نسخة السيرفر</button>
      </span>
    </div>`;
  }

  /* Keeping your copy replaces the server's. The server's text is not
     thrown away: it is written to this device first, and the bar offers
     it as a download until the writer dismisses it. */
  async function resolveConflict(keepMine) {
    var c = S.conflict;
    S.conflict = null;
    if (!c || !S.ch) { clearRecover(); return; }
    if (!keepMine) { clearRecover(); await openChapter(S.ch.id); return; }
    var cur = await sb.from('chapters').select('body,rev').eq('id', S.ch.id).maybeSingle();
    if (!cur.data) { clearRecover(); toast('الفصل اتحذف من جهاز تاني.', true); return; }
    try {
      localStorage.setItem(RESC + S.ch.id, JSON.stringify({
        body: cur.data.body || '', ts: Date.now(), title: S.ch.title
      }));
    } catch (e) {}
    S.rev = cur.data.rev;
    var ed = $('#editor');
    if (ed) ed.value = c.body;
    S.dirty = true;
    await flushSave(true);
    dropDraft(S.ch.id);
    S.recovery = null;
    renderRecover();
  }

  function rescuedOf(id) {
    try {
      var raw = localStorage.getItem(RESC + id);
      if (!raw) return null;
      var d = JSON.parse(raw);
      return d && typeof d.body === 'string' ? d : null;
    } catch (e) { return null; }
  }

  function dropRescued(id) {
    try { localStorage.removeItem(RESC + id); } catch (e) {}
  }

  /* The house name goes on the first line of any text file we hand out.
     Anything we read back in loses that line, so a restore never puts our
     name inside the writer's manuscript. */
  var STAMP = 'Written by Egyptos Publishing editor tool';
  function stampText(body) {
    var t = String(body == null ? '' : body).replace(/^\s*Written by Egyptos Publishing editor tool\s*\r?\n/i, '');
    return STAMP + '\n' + t;
  }
  function unstampText(t) {
    return String(t == null ? '' : t).replace(/^\s*Written by Egyptos Publishing editor tool\s*\r?\n/i, '');
  }

  function downloadText(text, filename) {
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  /* ---------------- chapter actions ---------------- */
  async function saveTitle() {
    if (!S.ch) return;
    var ti = $('#chap-title');
    if (!ti) return;
    var t = ti.value.trim() || 'فصل';
    if (t === S.ch.title) return;
    var r = await sb.from('chapters').update({ title: t }).eq('id', S.ch.id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    S.ch.title = t;
    var row = S.chapters.filter(function (x) { return x.id === S.ch.id; })[0];
    if (row) row.title = t;
    renderChapterList();
  }

  async function moveChapter(dir) {
    if (!S.ch) return;
    await flushSave(true);
    var i = S.chapters.findIndex(function (c) { return c.id === S.ch.id; });
    var j = i + dir;
    if (i < 0 || j < 0 || j >= S.chapters.length) return;
    var a = S.chapters[i], b = S.chapters[j];
    var pa = a.position, pb = b.position;
    var r1 = await sb.from('chapters').update({ position: pb }).eq('id', a.id);
    var r2 = await sb.from('chapters').update({ position: pa }).eq('id', b.id);
    if (r1.error || r2.error) { toast('مش قادر أرتّب الفصول دلوقتي.', true); return; }
    a.position = pb; b.position = pa;
    S.chapters[i] = b; S.chapters[j] = a;
    renderChapterList();
  }

  async function deleteChapter() {
    if (!S.ch) return;
    var idx = S.chapters.findIndex(function (c) { return c.id === S.ch.id; });
    var name = S.ch.title;
    if (!confirm('تحذف «' + name + '»؟ النص اللي فيه هيتمسح خالص ومفيش رجعة.')) return;
    var id = S.ch.id;
    var r = await sb.from('chapters').delete().eq('id', id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    dropDraft(id);
    S.dirty = false;
    S.chapters = S.chapters.filter(function (c) { return c.id !== id; });
    S.ch = null;
    if (S.chapters.length) {
      await openChapter(S.chapters[Math.max(0, idx - 1)].id);
    } else {
      await addChapter(true);
      await openChapter(S.chapters[0].id);
    }
    renderChapterList();
  }

  /* ---------------- proofreading quote request ----------------
     The request carries a word count and a way to reach the writer.
     It never carries a character of the manuscript, and there is no
     price field anywhere: the price is not set yet. */
  function totalWords() {
    var ed = $('#editor');
    return S.chapters.reduce(function (a, c) {
      return a + (S.ch && c.id === S.ch.id && ed ? counts(ed.value).words : (c.word_count || 0));
    }, 0);
  }

  async function loadProof() {
    if (!S.work) return;
    var pr = await sb.from('proof_requests')
      .select('id,status,word_count,created_at,contact')
      .eq('work_id', S.work.id).order('created_at', { ascending: false }).limit(1);
    var last = (pr.data && pr.data[0]) || null;
    var ct = await sb.from('writer_contacts').select('full_name,email,phone')
      .eq('owner_id', S.session.user.id).maybeSingle();
    var jb = await sb.rpc('my_author_jobs');
    var jobs = (jb.data || []).filter(function (j) { return j.work_id === S.work.id; })
      .sort(function (a, b) { return String(b.created_at).localeCompare(String(a.created_at)); });
    var mine = jobs.filter(function (j) { return j.status !== 'done'; })[0] || jobs[0] || null;
    /* A finished job's report must stay reachable while a newer request sits on
       the same work, so the panel keeps the finished ones beside it. */
    var past = jobs.filter(function (j) { return j.status === 'done' && (!mine || j.id !== mine.id); });
    S.proof = { last: last, contact: ct.data || null, job: mine, past: past };
    var box = $('#proofbox');
    if (box) box.innerHTML = proofHtml();
  }

  function selIds() {
    if (!S.sel) S.sel = S.chapters.map(function (c) { return c.id; });
    return S.sel;
  }

  function selectedWords() {
    var sel = selIds();
    return S.chapters.reduce(function (a, c) {
      return a + (sel.indexOf(c.id) >= 0 ? (c.word_count || 0) : 0);
    }, 0);
  }

  function quoteInner() {
    var q = S.quote;
    if (!q) return '<span class="price-note">بحسب السعر…</span>';
    if (!q.word_count) return '<span class="price-note">اختار فصل واحد على الأقل.</span>';
    var byLine = floorApplies(q.service, q)
      ? 'الحد الأدنى للخدمة ' + egp(netOf(q)) + ' + ضريبة ' + egp(q.client_vat) + '.'
      : amountLine(q.service, q.client_price_per_word, q.word_count) + ' = ' + egp(netOf(q)) + ' + ضريبة ' + egp(q.client_vat) + '.';
    return h`<b>الإجمالي: ${egp(q.client_gross)}</b>
      <span>${raw(byLine)}</span>
      <span class="price-note">ده المبلغ اللي هيتحسب عليك لما الشغل يخلص، وهو نفسه اللي هيتسجل في حسابك. مفيش دفع على الموقع — إدارة الموقع بتتفق معاك على طريقة السداد.</span>`;
  }

  function proofHtml() {
    var c = S.proof && S.proof.contact;
    var name = (c && c.full_name) || (S.profile && S.profile.display_name) || '';
    var reach = (c && (c.email || c.phone)) || '';
    var job = S.proof && S.proof.job;
    var last = S.proof && S.proof.last;
    var sel = selIds();

    var pick = h`<div class="pick">
      <div class="pick-head">
        <b>اختار اللي يتدقق</b>
        <button type="button" class="ghost small" data-act="proof-all">${sel.length === S.chapters.length ? 'شيل الكل' : 'الكل'}</button>
      </div>
      <ul class="pick-list">${raw(S.chapters.map(function (c, i) {
        var on = sel.indexOf(c.id) >= 0;
        return '<li><label><input type="checkbox" data-act="pick-proof-chapter" data-id="' + esc(c.id) + '"' +
          (on ? ' checked' : '') + '> <span>' + esc(c.title || ('فصل ' + (i + 1))) + '</span>' +
          '<em>' + num(c.word_count || 0) + ' كلمة</em></label></li>';
      }).join(''))}</ul>
      <div class="quote" id="quote-box">${raw(quoteInner())}</div>
    </div>`;

    var pastHtml = (S.proof && S.proof.past && S.proof.past.length)
      ? '<div class="actions" style="margin:12px 0 0;flex-wrap:wrap">' + S.proof.past.map(function (j) {
          return '<button type="button" class="ghost small" data-act="get-report" data-id="' + esc(j.id) + '">تقرير التعديلات — ' + when(j.completed_at || j.created_at) + '</button>';
        }).join('') + '</div>'
      : '';

    if (job && job.status !== 'done') {
      return h`<section class="panel proof">
        <h2>التدقيق</h2>
        <div class="price-line"><b>المبلغ المستحق: ${egp(job.client_gross || job.client_total)}</b>
          <span>${raw(amountLine(job.service, job.client_price_per_word, job.word_count))}${raw(job.client_vat ? ' + ضريبة ' + egp(job.client_vat) : '')}.</span>
          <span class="price-note">${job.status === 'new' ? 'الطلب عند إدارة الموقع، مستني مدقق ياخده.'
            : job.status === 'assigned' ? 'الشغل اتسند لمدقق.' : 'مدقق شغال على النص دلوقتي.'}${raw(job.due_at ? ' المفروض يخلص قبل ' + when(job.due_at) + '.' : '')}</span>
        </div>
        <p class="hint">النص اللي اختارته وقت الطلب محفوظ عند إدارة الموقع عند المدقق. مش بيتحرك من عندك لحد ما تسلّمه.</p>
        ${raw(pastHtml)}
      </section>`;
    }

    if (job && job.status === 'done') {
      var stars = job.stars || 0;
      return h`<section class="panel proof">
        <h2>التدقيق خلص</h2>
        <div class="price-line"><b>المبلغ المستحق: ${egp(job.client_gross || job.client_total)}</b>
          <span>${raw(amountLine(job.service, job.client_price_per_word, job.word_count))}${raw(job.client_vat ? ' + ضريبة ' + egp(job.client_vat) : '')}.</span>
          <span class="price-note">خلص في ${when(job.completed_at || job.created_at)}.</span></div>
        <div class="actions" style="margin:0 0 12px">
          <button type="button" class="ghost small" data-act="get-delivery" data-id="${job.id}">نزّل النسخة المدققة</button>
          <button type="button" class="ghost small" data-act="get-report" data-id="${job.id}">تقرير التعديلات</button>
        </div>
        ${raw(pastHtml)}
        <div class="rate">
          ${raw(stars ? '<p class="hint">تقييمك: ' + '★'.repeat(stars) + '☆'.repeat(5 - stars) + '</p>' : h`<p class="hint">قيّم الشغل — التقييم بيروح لسجل المدقق.</p>
          <div class="stars">${raw([1,2,3,4,5].map(function (n) {
            return '<button type="button" class="star" data-act="rate-job" data-id="' + esc(job.id) + '" data-stars="' + n + '" title="' + n + ' من 5">' + n + ' ★</button>';
          }).join(''))}</div>
          <div class="field"><label for="rate-note">ملاحظاتك على الشغل (اختياري)</label>
            <textarea id="rate-note" rows="2" style="width:100%;padding:10px 13px;font-size:.96rem"></textarea></div>`)}
        </div>
      </section>`;
    }

    return h`<section class="panel proof">
      <h2>اطلب تدقيق</h2>
      <p class="hint">اختار فصل واحد أو كام فصل أو العمل كله. عدد الكلمات بيتحسب من نصك نفسه على السيرفر، والسعر بيتحدد على أساسه قبل ما تبعت — من غير أي رقم مخفي في الآخر.</p>
      ${raw(pick)}
      <form data-form="proof">
        <div class="grid">
          <div class="field"><label for="p-name">اسمك</label>
            <input id="p-name" type="text" name="contact_name" value="${name}"></div>
          <div class="field"><label for="p-reach">إيميل أو تليفون للرد</label>
            <input id="p-reach" type="text" name="contact" value="${reach}" required></div>
        </div>
        <div class="field" style="margin-top:14px"><label for="p-note">حاجة تحب تقولها (اختياري)</label>
          <textarea id="p-note" name="note" rows="2" style="width:100%;padding:10px 13px;font-size:.96rem"></textarea></div>
        <div class="actions"><button type="submit">ابعت الطلب</button></div>
      </form>
      ${raw(last ? '<p class="proof-state">آخر طلب على العمل ده: ' + num(last.word_count) + ' كلمة، ' + when(last.created_at) + ' — ' + (last.status === 'new' ? 'مستني رد إدارة الموقع' : last.status === 'answered' ? 'اترد عليه' : 'مقفول') + '.</p>' : '')}
    </section>`;
  }

  async function quoteFor() {
    var box = $('#quote-box');
    if (!box || !S.work) return;
    var r = await sb.rpc('quote_proof', { p_work: S.work.id, p_chapters: selIds() });
    S.quote = (r.data && r.data[0]) || null;
    box.innerHTML = quoteInner();
  }

  async function askProof(form) {
    await flushSave(true);
    var fd = new FormData(form);
    function v(k) { var x = (fd.get(k) || '').toString().trim(); return x || null; }
    var reach = v('contact');
    if (!reach) { toast('سيب إيميل أو تليفون عشان نقدر نرد.', true); return; }
    if (!selIds().length) { toast('اختار فصل واحد على الأقل.', true); return; }
    var r = await sb.rpc('request_proof', {
      p_work: S.work.id, p_chapters: selIds(),
      p_contact_name: v('contact_name'), p_contact: reach, p_note: v('note')
    });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var row = (r.data && r.data[0]) || null;
    toast('الطلب وصل. الإجمالي ' + (row ? egp(row.client_gross || row.client_total) : '') + '، وده اللي اتسجل في حسابك.');
    S.quote = null;
    await loadProof();
  }

  /* ---------------- the ledger ---------------- */
  function kindLabel(k) {
    return k === 'debt' ? 'مستحق عليك' : k === 'earning' ? 'مستحق ليك'
      : k === 'payout' ? 'اتسدد ليك' : k;
  }
  function stateLabel(st) {
    return st === 'open' ? 'مفتوح' : st === 'pending' ? 'معلّق لحد التقييم'
      : st === 'available' ? 'متاح' : st === 'settled' ? 'اتسدد' : st === 'void' ? 'ملغي' : st;
  }

  function ledgerHtml(bal, rows) {
    var b = (bal && bal[0]) || { owed: 0, paid: 0, pending: 0, available: 0, received: 0 };
    var list = rows.length ? h`<table class="stats-table">
      <thead><tr><th>التاريخ</th><th>البند</th><th>الحالة</th><th>المبلغ</th><th>العمل</th><th>ملاحظة</th></tr></thead>
      <tbody>${raw(rows.map(function (r) {
        return '<tr><td class="num">' + when(r.created_at) + '</td>' +
          '<td>' + kindLabel(r.kind) + '</td>' +
          '<td>' + stateLabel(r.state) + '</td>' +
          '<td class="num">' + egp(r.amount) + '</td>' +
          '<td>' + esc(r.work_title || '—') + '</td>' +
          '<td>' + esc(r.note || '') + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش حركة في الحساب لسه.</p>';

    return h`<div class="panel" style="overflow-x:auto">
      <h2>حسابي</h2>
      <p class="hint">ده سجل مش محفظة: كل سطر مربوط بشغل معيّن. الموقع مش بيستقبل فلوس ومش بيدفع — إدارة الموقع بتسدد معاك بنفسها، والسجل بيحفظ اللي اتفق عليه.</p>
      <div class="proof-facts">
        <div><b>${egp(b.owed)}</b><span>مستحق عليك</span></div>
        <div><b>${egp(b.paid)}</b><span>سددته</span></div>
        <div><b>${egp(b.pending)}</b><span>معلّق لحد التقييم</span></div>
        <div><b>${egp(b.available)}</b><span>متاح ليك</span></div>
        <div><b>${egp(b.received)}</b><span>استلمته</span></div>
      </div>
      ${raw(list)}
    </div>`;
  }

  /* ---------------- the delivered file and the change report ---------------- */
  async function authorRows(jobId) {
    var r = await sb.rpc('author_job_text', { p_job: jobId });
    if (r.error) { toast(msgFor(r.error), true); return null; }
    return r.data || [];
  }

  async function downloadDelivery(job) {
    var rows = await authorRows(job.id);
    if (!rows) return;
    var chs = rows.map(function (r) {
      return { title: r.title, body: (r.delivered_text != null && r.delivered_text !== '') ? r.delivered_text : r.original_text };
    });
    if (!chs.length) { toast('مفيش نص في الشغل ده.', true); return; }
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined,
      title: (S.work && S.work.title) || job.work_title || 'عمل',
      author: (S.profile && S.profile.display_name) || '',
      kind: (S.work && S.work.kind) || 'novel',
      face: S.work && S.work.typeface,
      size: S.work && S.work.font_size,
      line: S.work && S.work.line_height,
      chapters: chs,
      credits: {
        proofreader: job.proofreader_name || '',
        site: 'Egyptos Publishing and Writing Services — hany-elframawy.github.io',
        note: 'تدقيق لغوي'
      }
    });
    download(bytes, safeName((S.work && S.work.title) || job.work_title || 'عمل') + ' - مدقق.docx');
    toast('نزل الملف المدقق، وفيه صفحة حقوق المدقق.');
  }

  /* a word-level diff, honestly counted: spans and words, not "errors" */
  function words(t) { return String(t || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); }
  function punctOnly(w) { return /^[\p{P}\p{S}\s]+$/u.test(w); }

  function diffStats(orig, deliv) {
    var A = words(orig), B = words(deliv);
    var n = A.length, m = B.length;
    var p = 0;
    while (p < n && p < m && A[p] === B[p]) p++;
    var s = 0;
    while (s < n - p && s < m - p && A[n - 1 - s] === B[m - 1 - s]) s++;
    var a = A.slice(p, n - s), b = B.slice(p, m - s);
    var spans = [], added = 0, removed = 0, punct = 0, wordChanges = 0;

    function push(del, ins) {
      var all = del.concat(ins);
      if (!all.length) return;
      var isPunct = all.every(punctOnly);
      spans.push({ del: del, ins: ins, punct: isPunct });
      removed += del.length; added += ins.length;
      if (isPunct) punct += del.length + ins.length; else wordChanges += del.length + ins.length;
    }

    if (a.length * b.length > 1600000) {
      push(a, b);
    } else if (a.length || b.length) {
      var dp = [];
      for (var i = 0; i <= a.length; i++) { dp.push(new Uint16Array(b.length + 1)); }
      for (i = a.length - 1; i >= 0; i--) {
        for (var j = b.length - 1; j >= 0; j--) {
          dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
      var i2 = 0, j2 = 0, del = [], ins = [];
      while (i2 < a.length && j2 < b.length) {
        if (a[i2] === b[j2]) { push(del, ins); del = []; ins = []; i2++; j2++; }
        else if (dp[i2 + 1][j2] >= dp[i2][j2 + 1]) { del.push(a[i2++]); }
        else { ins.push(b[j2++]); }
      }
      while (i2 < a.length) del.push(a[i2++]);
      while (j2 < b.length) ins.push(b[j2++]);
      push(del, ins);
    }
    return { wordsA: n, wordsB: m, spans: spans.length, added: added, removed: removed,
             punct: punct, wordChanges: wordChanges, detail: spans.slice(0, 40) };
  }

  function diffReportText(job, rows) {
    var total = { spans: 0, added: 0, removed: 0, punct: 0, wordChanges: 0 };
    var lines = [];
    lines.push('تقرير التعديلات');
    lines.push('');
    lines.push('العمل: ' + ((S.work && S.work.title) || job.work_title || ''));
    lines.push('المدقق: ' + (job.proofreader_name || '—'));
    lines.push('تاريخ التسليم: ' + when(job.completed_at || job.created_at));
    lines.push('');
    lines.push('ده تقرير فروق بين النص اللي بعته والنص اللي رجعلك. الفرق بيوريك التعديلات، ومش كل تعديل غلطة: تصحيح إملائي وإعادة صياغة جملة بيظهروا الاتنين كتعديل.');
    lines.push('');
    rows.forEach(function (r) {
      var d = diffStats(r.original_text || '', (r.delivered_text != null && r.delivered_text !== '') ? r.delivered_text : (r.original_text || ''));
      total.spans += d.spans; total.added += d.added; total.removed += d.removed;
      total.punct += d.punct; total.wordChanges += d.wordChanges;
      lines.push('— ' + (r.title || 'فصل') + ': ' + d.spans + ' موضع تعديل، ' +
        d.removed + ' كلمة اتشالت، ' + d.added + ' كلمة اتضافت (' +
        d.punct + ' حرف ترقيم أو مسافة، ' + d.wordChanges + ' كلمة).');
      d.detail.slice(0, 6).forEach(function (sp) {
        var left = sp.del.slice(0, 6).join(' ');
        var right = sp.ins.slice(0, 6).join(' ');
        if (!left) left = '(مفيش)';
        if (!right) right = '(اتشال)';
        lines.push('    «' + left + '» ← «' + right + '»');
      });
      lines.push('');
    });
    lines.push('الإجمالي: ' + total.spans + ' موضع تعديل، ' + total.removed + ' كلمة اتشالت، ' +
      total.added + ' كلمة اتضافت. منهم ' + total.punct + ' حرف ترقيم أو مسافة و' +
      total.wordChanges + ' كلمة اتغيرت.');
    return lines.join('\n');
  }

  /* A report the writer paid for has to open on the page, not only download.
     The button names its own job: an older finished job's report stays
     reachable while a newer request sits on the same work. */
  async function showReport(jid) {
    var box = $('#report-view');
    if (!box) return;
    var all = ((S.proof && S.proof.past) || []).slice();
    if (S.proof && S.proof.job) all.push(S.proof.job);
    var job = all.filter(function (j) { return j.id === jid; })[0] || { id: jid, service: 'proofreading' };
    if (job.service === 'editorial' || job.service === 'cover_design' || job.service === 'cover_revision') {
      var r = await sb.rpc('job_report', { p_job: jid });
      if (r.error) { toast('مش قادر أفتح التقرير دلوقتي.', true); return; }
      var t = (r.data || '').trim();
      var head = job.service === 'editorial' ? 'التقرير التحريري' : 'تقرير الشغل';
      box.innerHTML = '<h2>' + head + '</h2>' +
        (t ? '<pre class="report-pre">' + esc(t) + '</pre>'
           : '<p class="hint">لسه مفيش تقرير مكتوب على الشغل ده. لما القارئ يكتبه ويخلّص، هتلاقيه هنا.</p>');
      box.style.display = 'block';
      try { box.scrollIntoView({ block: 'center' }); } catch (e) {}
      return;
    }
    await downloadReport(job);
  }

  async function downloadReport(job) {
    var rows = await authorRows(job.id);
    if (!rows) return;
    var text = diffReportText(job, rows);
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined,
      title: 'تقرير التعديلات',
      subtitle: (S.work && S.work.title) || job.work_title || '',
      author: 'Egyptos Publishing and Writing Services',
      kind: 'novel',
      chapters: [{ title: '', body: text }]
    });
    download(bytes, safeName('تقرير التعديلات - ' + ((S.work && S.work.title) || job.work_title || '')) + '.docx');
    toast('نزل تقرير التعديلات.');
  }

  /* ---------------- the catalogue ---------------- */
  var SVC_LABEL = { proofreading: 'تدقيق لغوي', article_proofreading: 'تدقيق مقالات', analysis: 'تقرير قياس النص', editorial: 'تقرير تحريري', cover_design: 'تصميم غلاف', cover_revision: 'جولة تعديل إضافية' };

  async function loadCatalogue() {
    var r = await sb.from('services').select('code,name_ar,blurb_ar,kind,unit,role,rounds_included,includes,why_ar,sort')
      .eq('active', true).order('sort');
    return r.data || [];
  }

  function priceLine(q) {
    if (!q) return '';
    if (!q.client_gross) {
      if ((SVC_UNIT[q.service] || '') === 'work' && q.service === 'analysis') return '<b>مجاني</b>';
      if (!q.word_count) return '<b>العمل لسه فاضي</b><span class="price-note">اكتب فصل فيه كلام الأول، وبعدها السعر يظهر.</span>';
      return '<b>مجاني</b>';
    }
    return '<b>الإجمالي: ' + egp(q.client_gross) + '</b>' +
      '<span class="price-note">صافي ' + egp(q.client_net) + ' + ضريبة ' + egp(q.client_vat) + '</span>' +
      floorNote(q.service, q);
  }

  async function renderCatalogue() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    var svcs = await loadCatalogue();
    var works = (await sb.from('works').select('id,title,kind').order('updated_at', { ascending: false })).data || [];
    var wid = new URLSearchParams(location.search).get('work') || (works[0] && works[0].id);
    var quotes = {};
    if (wid) {
      for (var i = 0; i < svcs.length; i++) {
        var q = await sb.rpc('quote_service', { p_service: svcs[i].code, p_work: wid, p_chapters: [] });
        quotes[svcs[i].code] = (q.data && q.data[0]) || null;
      }
    }
    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>الخدمات</h1>
        <p>كل خدمة سعرها لوحده، وكل واحدة بتشتغل بشكل مختلف. الأرقام دي على العمل المختار.</p></div>
        <div>${raw(works.length ? '<label class="ghost small">العمل <select id="svc-work">' + works.map(function (w) {
          return '<option value="' + esc(w.id) + '"' + (w.id === wid ? ' selected' : '') + '>' + esc(w.title) + '</option>';
        }).join('') + '</select></label>' : '<span class="hint">مفيش عمل لسه.</span>')}</div>
      </div>
      ${raw(svcs.map(function (sv) {
        var q = quotes[sv.code];
        var isMeasured = sv.kind === 'measured';
        return '<div class="panel svc' + (isMeasured ? ' svc-measured' : '') + '">' +
          '<div class="svc-head"><h2>' + esc(sv.name_ar) + '</h2><div class="svc-price">' + priceLine(q) + '</div></div>' +
          '<p class="hint">' + esc(sv.blurb_ar || '') + '</p>' +
          (isMeasured ? '<p class="measure-line">ده قياس للنص، مش حكم عليه. الأرقام بتتحسب من نصك، ومفيش رأي فيها.</p>' : '') +
          (sv.includes && sv.includes.length ? '<ul class="svc-includes">' + sv.includes.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
          (sv.why_ar ? '<p class="svc-why">' + esc(sv.why_ar) + '</p>' : '') +
          (isMeasured
            ? '<div class="actions"><button type="button" data-act="run-analysis" data-id="' + esc(wid || '') + '">اعمل التقرير</button></div>'
            : '<div class="actions"><button type="button" data-act="order-service" data-id="' + esc(sv.code) + '">اطلب</button></div>') +
          '</div>';
      }).join(''))}
      <div id="svc-form"></div>
    </div>`;
    chrome();
  }

  async function orderService(code) {
    var wid = $('#svc-work') ? $('#svc-work').value : null;
    if (!wid) { toast('اختار عمل الأول.', true); return; }
    var box = $('#svc-form');
    if (!box) return;
    if (code === 'cover_design') { box.innerHTML = coverBriefHtml(); chrome(); return; }
    var q = await sb.rpc('quote_service', { p_service: code, p_work: wid, p_chapters: [] });
    var qq = (q.data && q.data[0]) || null;
    box.innerHTML = h`<section class="panel">
      <h2>طلب ${SVC_LABEL[code] || code}</h2>
      <div class="quote">${raw(priceLine(qq))}</div>
      <form data-form="svc-order" data-code="${code}">
        <div class="grid">
          <div class="field"><label>اسمك</label><input type="text" name="contact_name" value="${(S.profile && S.profile.display_name) || ''}"></div>
          <div class="field"><label>إيميل أو تليفون للرد</label><input type="text" name="contact" required></div>
        </div>
        <div class="field" style="margin-top:12px"><label>حاجة تحب تقولها (اختياري)</label>
          <textarea name="note" rows="2" style="width:100%;padding:10px 13px"></textarea></div>
        <div class="actions"><button type="submit">ابعت الطلب</button></div>
      </form>
    </section>`;
    chrome();
  }

  function coverBriefHtml() {
    return h`<section class="panel">
      <h2>موجز تصميم الغلاف</h2>
      <p class="hint">الموجز ده هو اللي المصمم بيشتغل عليه وهو اللي بيسعّر. اكتبه بالتفصيل اللي يساعد.</p>
      <form data-form="cover-brief">
        <div class="field"><label for="b-summary">ملخص روايتك</label>
          <textarea id="b-summary" name="summary" rows="3" required style="width:100%;padding:10px 13px"></textarea></div>
        <div class="field" style="margin-top:12px"><label for="b-feel">عايز الغلاف يحس بإيه</label>
          <textarea id="b-feel" name="feel" rows="2" required style="width:100%;padding:10px 13px"></textarea></div>
        <div class="grid">
          <div class="field"><label for="b-genre">النوع</label><input id="b-genre" type="text" name="genre"></div>
          <div class="field"><label for="b-trim">مقاس الكتاب لو تعرفه</label><input id="b-trim" type="text" name="trim_size" placeholder="14×21"></div>
        </div>
        <div class="field" style="margin-top:12px"><label for="b-comp">أغلفة شبه اللي في دماغك</label>
          <input id="b-comp" type="text" name="comparables"></div>
        <div class="field" style="margin-top:12px"><label>الشكل المطلوب</label>
          <label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" name="fmt" value="print" checked> مطبوع</label>
          <label style="display:inline-flex;gap:6px;align-items:center;margin-inline-start:14px"><input type="checkbox" name="fmt" value="ebook"> إلكتروني</label></div>
        <div class="field" style="margin-top:12px"><label style="display:inline-flex;gap:6px;align-items:center">
          <input type="checkbox" name="source_files" value="1"> عايز ملفات المصدر كمان</label>
          <p class="price-note">ملفات المصدر شغل زيادة عند أغلب المصممين — من غيرها بتاخد الغلاف جاهز بس.</p></div>
        <p class="brief-rule">التعديلات المشمولة: جولتان. كل جولة تجمع كل ملاحظاتك في مرة واحدة، وميعادها ٧ أيام من التسليم. الجولة الثالثة خدمة منفصلة بسعرها.</p>
        <div class="actions"><button type="submit">ابعت الموجز واطلب</button></div>
      </form>
    </section>`;
  }

  async function sendCoverBrief(form) {
    var wid = $('#svc-work') ? $('#svc-work').value : null;
    if (!wid) { toast('اختار عمل الأول.', true); return; }
    var fd = new FormData(form);
    var brief = {
      summary: (fd.get('summary') || '').toString().trim(),
      feel: (fd.get('feel') || '').toString().trim(),
      genre: (fd.get('genre') || '').toString().trim() || null,
      comparables: (fd.get('comparables') || '').toString().trim() || null,
      formats: fd.getAll('fmt'),
      trim_size: (fd.get('trim_size') || '').toString().trim() || null,
      source_files: !!fd.get('source_files'),
      rounds_included: 2
    };
    if (!brief.summary || !brief.feel) { toast('الملخص والإحساس مطلوبين.', true); return; }
    var r = await sb.rpc('request_service', {
      p_service: 'cover_design', p_work: wid, p_chapters: [],
      p_contact_name: (S.profile && S.profile.display_name) || null, p_contact: (S.profile && S.profile.username) || null,
      p_note: null, p_brief: brief
    });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var row = (r.data && r.data[0]) || null;
    toast('الموجز وصل. الإجمالي ' + (row ? egp(row.client_gross) : '') + '.');
    renderCatalogue();
  }

  async function sendServiceOrder(form) {
    var code = form.getAttribute('data-code');
    var wid = $('#svc-work') ? $('#svc-work').value : null;
    var fd = new FormData(form);
    var r = await sb.rpc('request_service', {
      p_service: code, p_work: wid, p_chapters: [],
      p_contact_name: (fd.get('contact_name') || '').toString().trim() || null,
      p_contact: (fd.get('contact') || '').toString().trim() || null,
      p_note: (fd.get('note') || '').toString().trim() || null, p_brief: null
    });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var row = (r.data && r.data[0]) || null;
    toast('الطلب وصل. الإجمالي ' + (row ? egp(row.client_gross) : '') + '.');
    renderCatalogue();
  }

  /* ---------------- the measured report: numbers, never a verdict ---------------- */
  function analyseText(t) {
    var paras = String(t || '').split(/\n\s*\n/).map(function (p) { return p.trim(); }).filter(Boolean);
    var words = counts(t).words;
    var sents = String(t || '').split(/[.!؟?…]+/).map(function (x) { return x.trim(); }).filter(Boolean);
    var lens = sents.map(function (x) { return counts(x).words; }).filter(function (n) { return n > 0; });
    var dialogue = 0;
    String(t || '').split('\n').forEach(function (ln) {
      var l = ln.trim();
      if (/^[«"“]/.test(l) || /[:：]\s*[«"“]/.test(l)) dialogue += counts(l).words;
    });
    var freq = {};
    var ws = String(t || '').split(/\s+/).filter(Boolean);
    for (var i = 0; i < ws.length - 2; i++) {
      var k = ws[i] + ' ' + ws[i + 1] + ' ' + ws[i + 2];
      if (k.length < 8) continue;
      freq[k] = (freq[k] || 0) + 1;
    }
    var repeats = Object.keys(freq).filter(function (k) { return freq[k] >= 3; })
      .sort(function (a, b) { return freq[b] - freq[a]; }).slice(0, 12);
    lens.sort(function (a, b) { return a - b; });
    return { paragraphs: paras.length, words: words, sentences: sents.length,
             avgSentence: lens.length ? Math.round(lens.reduce(function (a, b) { return a + b; }, 0) / lens.length) : 0,
             median: lens.length ? lens[Math.floor(lens.length / 2)] : 0,
             longest: lens.length ? lens[lens.length - 1] : 0,
             dialogueWords: dialogue, narrationWords: Math.max(0, words - dialogue), repeats: repeats };
  }

  async function runAnalysis(workId) {
    if (!workId) { toast('اختار عمل الأول.', true); return; }
    var wq = await sb.from('works').select('title').eq('id', workId).maybeSingle();
    var workTitle = (wq.data && wq.data.title) || (S.work && S.work.title) || '';
    var r = await sb.from('chapters').select('title,body,position,word_count').eq('work_id', workId).order('position');
    if (r.error) { toast(msgFor(r.error), true); return; }
    var chs = r.data || [];
    if (!chs.length) { toast('مفيش فصول.', true); return; }
    var per = chs.map(function (c, i) { var a = analyseText(c.body || ''); a.title = c.title || ('فصل ' + (i + 1)); return a; });
    var totals = analyseText(chs.map(function (c) { return c.body || ''; }).join('\n\n'));
    var wc = per.map(function (x) { return x.words; });
    var max = Math.max.apply(null, wc), min = Math.min.apply(null, wc);
    var avg = Math.round(wc.reduce(function (a, b) { return a + b; }, 0) / wc.length);
    var lines = [];
    lines.push('تقرير قياس النص');
    lines.push('');
    lines.push('ده قياس للنص، مش حكم عليه.');
    lines.push('');
    lines.push('العمل: ' + workTitle);
    lines.push('الفصول: ' + num(chs.length) + ' — الكلمات: ' + num(totals.words));
    lines.push('');
    lines.push('— الفصول —');
    per.forEach(function (x) {
      var dev = avg ? Math.round((x.words - avg) / avg * 100) : 0;
      lines.push(x.title + ': ' + num(x.words) + ' كلمة، ' + num(x.sentences) + ' جملة، متوسط الجملة ' + num(x.avgSentence) + ' كلمة، حوار ' +
        (x.words ? Math.round(x.dialogueWords / x.words * 100) : 0) + '٪' +
        (Math.abs(dev) >= 25 ? ' — بعيد عن متوسط العمل بـ ' + (dev > 0 ? '+' : '') + dev + '٪' : ''));
    });
    lines.push('');
    lines.push('— العمل كله —');
    lines.push('أطول فصل: ' + num(max) + ' كلمة، أقصر فصل: ' + num(min) + ' كلمة، الفرق بينهم ' + num(max - min) + ' كلمة.');
    lines.push('الجمل: ' + num(totals.sentences) + '، متوسط طول الجملة ' + num(totals.avgSentence) + ' كلمة، الوسيط ' + num(totals.median) + '، أطول جملة ' + num(totals.longest) + ' كلمة.');
    lines.push('الحوار ' + num(totals.dialogueWords) + ' كلمة (' + (totals.words ? Math.round(totals.dialogueWords / totals.words * 100) : 0) + '٪) والسرد ' + num(totals.narrationWords) + ' كلمة.');
    lines.push('الفقرات: ' + num(totals.paragraphs) + '.');
    if (totals.repeats.length) {
      lines.push('');
      lines.push('— عبارات اتكررت ٣ مرات أو أكتر —');
      totals.repeats.forEach(function (k) { lines.push('«' + k + '» — ' + totals.repeats[k] + ' مرات'); });
    }
    var text = lines.join('\n');
    try {
      await sb.from('analysis_reports').insert({ owner_id: S.session.user.id, work_id: workId, chapters: chs.length, words: totals.words });
    } catch (e) {}
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined, title: 'تقرير قياس النص',
      subtitle: (S.work && S.work.title) || '',
      author: 'Egyptos Publishing and Writing Services', kind: 'novel',
      chapters: [{ title: '', body: text }]
    });
    download(bytes, safeName('تقرير قياس النص - ' + ((S.work && S.work.title) || '')) + '.docx');
    var box = $('#svc-form');
    if (box) box.innerHTML = h`<section class="panel"><h2>تقرير قياس النص</h2><p class="measure-line">ده قياس للنص، مش حكم عليه.</p><pre class="report-pre">${text}</pre></section>`;
    toast('التقرير نزل، والملخص قدامك.');
  }

  /* ---------------- export ---------------- */
  function safeName(s) {
    return String(s || 'عمل').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'عمل';
  }

  function download(bytes, filename) {
    var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  function logExport(kind, chapters, words) {
    if (!S.session) return;
    sb.from('workspace_exports').insert({
      owner_id: S.session.user.id, work_id: S.work ? S.work.id : null,
      kind: kind, chapter_count: chapters, word_count: words
    }).then(function () {}, function () {});
  }

  /* The house mark sits in the exported footer. It is the site's own file,
     fetched once and handed to the builder; if it cannot be fetched the
     footer simply carries the sentence without it. */
  var markCache;
  async function stampMark() {
    if (markCache !== undefined) return markCache;
    try {
      var r = await fetch('../egyptos-mark.png', { cache: 'force-cache' });
      markCache = r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
    } catch (e) { markCache = null; }
    return markCache;
  }

  async function exportWork() {
    await flushSave(true);
    var r = await sb.from('chapters').select('title,body,position')
      .eq('work_id', S.work.id).order('position', { ascending: true });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var chs = (r.data || []).map(function (c) { return { title: c.title, body: c.body || '' }; });
    if (!chs.length) { toast('مفيش فصل يتصدّر.', true); return; }
    var words = chs.reduce(function (a, c) { return a + counts(c.body).words; }, 0);
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined,
      title: S.work.title, subtitle: S.work.subtitle,
      author: (S.profile && S.profile.display_name) || '',
      kind: S.work.kind || 'novel', face: S.work.typeface,
      size: S.work.font_size, line: S.work.line_height,
      chapters: chs
    });
    download(bytes, safeName(S.work.title) + '.docx');
    logExport('work', chs.length, words);
    toast('نزل ملف الوورد: ' + num(chs.length) + ' فصل، ' + num(words) + ' كلمة.');
  }

  async function exportChapter() {
    await flushSave(true);
    var ed = $('#editor');
    if (!S.ch || !ed) return;
    var mark = await stampMark();
    var bytes = window.EGW_DOCX.build({
      mark: mark || undefined,
      title: S.ch.title,
      author: (S.profile && S.profile.display_name) || '',
      titlePage: false,
      kind: S.work.kind || 'novel', face: S.work.typeface,
      size: S.work.font_size, line: S.work.line_height,
      chapters: [{ title: S.ch.title, body: ed.value }]
    });
    download(bytes, safeName(S.work.title) + ' - ' + safeName(S.ch.title) + '.docx');
    logExport('chapter', 1, counts(ed.value).words);
    toast('نزل الفصل كملف وورد.');
  }

  /* ---------------- typography ---------------- */
  /* Choosing a type applies that type's face, size and spacing, so the
     writer sees the result immediately; each can still be adjusted after. */
  async function saveTypo(patch) {
    if (!S.work) return;
    Object.keys(patch).forEach(function (k) { S.work[k] = patch[k]; });
    applyTypo();
    var r = await sb.from('works').update(patch).eq('id', S.work.id);
    if (r.error) toast('مش قادر أحفظ إعدادات الخط.', true);
  }

  /* ---------------- wrap selection ---------------- */
  function wrap(mark) {
    var ed = $('#editor');
    if (!ed) return;
    var s = ed.selectionStart, e = ed.selectionEnd;
    var v = ed.value;
    var sel = v.slice(s, e);
    if (mark === 'sep') {
      var ins = (s > 0 && v[s - 1] !== '\n' ? '\n\n' : '') + '* * *' + '\n\n';
      ed.value = v.slice(0, s) + ins + v.slice(e);
      ed.selectionStart = ed.selectionEnd = s + ins.length;
    } else {
      var m = mark === 'bold' ? '**' : '*';
      var ins2 = m + (sel || '') + m;
      ed.value = v.slice(0, s) + ins2 + v.slice(e);
      ed.selectionStart = s + m.length;
      ed.selectionEnd = s + m.length + (sel || '').length;
    }
    ed.focus();
    onEditorInput();
  }

  /* ---------------- contact details ---------------- */
  async function renderContact() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    var r = await sb.from('writer_contacts').select('*').eq('owner_id', S.session.user.id).maybeSingle();
    var c = r.data || {};
    await sb.rpc('apply_due_auto_ratings');
    var bal = ((await sb.rpc('my_balance')).data) || [];
    var led = ((await sb.rpc('my_ledger', { p_limit: 50 })).data) || [];
    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>بياناتي</h1>
        <p>${S.profile ? S.profile.username + ' · ' + S.profile.display_name : ''}</p></div>
        <div><a class="back" href="../market/index.html#/account">تعديل الملف العام في السوق →</a></div>
      </div>
      <div class="panel">
        <h2>بيانات التواصل</h2>
        <p class="hint">بياناتك دي بتوصل للدار عشان تقدر تكلمك. مش بتظهر على الموقع ومش بيشوفها كاتب تاني.</p>
        <form data-form="contact">
          <div class="grid">
            <div class="field"><label for="c-name">الاسم الكامل</label>
              <input id="c-name" type="text" name="full_name" value="${c.full_name || ''}"></div>
            <div class="field"><label for="c-email">إيميل للتواصل</label>
              <input id="c-email" type="email" name="email" value="${c.email || ''}"></div>
            <div class="field"><label for="c-phone">تليفون / واتساب</label>
              <input id="c-phone" type="tel" name="phone" value="${c.phone || ''}"></div>
            <div class="field"><label for="c-country">البلد</label>
              <input id="c-country" type="text" name="country" value="${c.country || ''}"></div>
            <div class="field"><label for="c-city">المدينة</label>
              <input id="c-city" type="text" name="city" value="${c.city || ''}"></div>
            <div class="field"><label for="c-web">موقع أو صفحة (https://)</label>
              <input id="c-web" type="url" name="website" value="${c.website || ''}" placeholder="https://"></div>
          </div>
          <div class="field" style="margin-top:14px"><label for="c-note">حاجة تحب إدارة الموقع تعرفها</label>
            <textarea id="c-note" name="note" rows="3" style="width:100%;padding:10px 13px;font-size:.98rem">${c.note || ''}</textarea></div>
          <div class="actions"><button type="submit">حفظ</button></div>
        </form>
        ${raw(ledgerHtml(bal, led))}
        <div class="danger-zone">
          <p><b>مسح البيانات.</b> تقدر تمسح كل أعمالك من السيرفر في أي وقت. المسح نهائي ومفيش رجعة.</p>
          <div class="actions">
            <button type="button" class="danger small" data-act="wipe-works">امسح كل أعمالي</button>
            <button type="button" class="danger small" data-act="wipe-contact">امسح بيانات التواصل</button>
          </div>
        </div>
      </div>
    </div>`;
    chrome();
  }

  async function saveContact(form) {
    var fd = new FormData(form);
    function v(k) { var x = (fd.get(k) || '').toString().trim(); return x || null; }
    var web = v('website');
    if (web && !/^https:\/\//i.test(web)) { toast('الموقع لازم يبدأ بـ https://', true); return; }
    var patch = {
      owner_id: S.session.user.id,
      full_name: v('full_name'), email: v('email'), phone: v('phone'),
      country: v('country'), city: v('city'), website: web, note: v('note'),
      updated_at: new Date().toISOString()
    };
    var r = await sb.from('writer_contacts').upsert(patch, { onConflict: 'owner_id' });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('اتحفظت.');
  }

  async function wipeWorks() {
    if (!confirm('هتمسح كل الأعمال وكل الفصول من السيرفر. مفيش نسخة تانية. متأكد؟')) return;
    var r = await sb.from('works').delete().eq('owner_id', S.session.user.id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf(LS) === 0 || k.indexOf(RESC) === 0) localStorage.removeItem(k);
      });
    } catch (e) {}
    S.works = []; S.work = null; S.chapters = []; S.ch = null;
    toast('اتمسح كله.');
    location.hash = '#/';
    render();
  }

  async function wipeContact() {
    if (!confirm('هتمسح بيانات التواصل. متأكد؟')) return;
    var r = await sb.from('writer_contacts').delete().eq('owner_id', S.session.user.id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('اتمسحت.');
    renderContact();
  }


  /* ---------------- staff: my work ---------------- */
  function roleLabel(r) {
    return r === 'admin' ? 'مشرف' : r === 'editor' ? 'محرر' : r === 'proofreader' ? 'مدقق' : r;
  }
  function statusLabel(st) {
    return st === 'new' ? 'جديد' : st === 'assigned' ? 'مستلم' : st === 'in_progress' ? 'شغال'
      : st === 'done' ? 'خلص' : st === 'cancelled' ? 'ملغي' : st;
  }

  async function renderStaff() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    if (!S.proofreader) {
      app.innerHTML = h`<div class="wrap"><div class="panel"><h2>مش متاح</h2><p class="hint">الصفحة دي لأعضاء فريق التدقيق.</p></div></div>`;
      chrome();
      return;
    }
    await sb.rpc('apply_due_auto_ratings');
    var er = await sb.rpc('my_staff_earnings');
    var jr = await sb.rpc('my_staff_jobs');
    var pr = await sb.rpc('staff_pool');
    var rt = await sb.rpc('staff_rating');
    var jobs = jr.data || [], pool = pr.data || [];
    var rate = (rt.data && rt.data[0]) || null;
    S.myJobs = jobs; S.pool = pool; S.myRating = rate;
    var e = (er.data && er.data[0]) || { jobs_done: 0, words_done: 0, earned: 0, pending: 0, jobs_open: 0 };

    var poolHtml = pool.length ? h`<table class="stats-table">
      <thead><tr><th>الخدمة</th><th>العمل</th><th>كلمات</th><th>مستحقك</th><th>المدة</th><th></th></tr></thead>
      <tbody>${raw(pool.map(function (j) {
        return '<tr><td>' + esc(SVC_LABEL[j.service] || j.service || '') + '</td>' +
          '<td>' + esc(j.work_title || 'عمل') + '</td>' +
          '<td class="num">' + num(j.word_count) + '</td>' +
          '<td class="num">' + egp(j.payout_total) + '<br><span style="color:var(--muted);font-size:.75rem">' + rateLine(j.service, j.payout_per_word) + '</span></td>' +
          '<td class="num">' + num(j.due_days) + ' يوم</td>' +
          '<td><button type="button" class="ghost small" data-act="accept-job" data-id="' + esc(j.job_id) + '">خد الشغل</button></td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش شغل في الطابور دلوقتي.</p>';

    var jobsHtml = jobs.length ? h`<table class="stats-table">
      <thead><tr><th>العمل</th><th>كلمات</th><th>مستحقك</th><th>الحالة</th><th>آخر ميعاد</th><th></th></tr></thead>
      <tbody>${raw(jobs.map(function (j) {
        var open = j.status === 'assigned' || j.status === 'in_progress';
        var late = j.due_at && open && (new Date(j.due_at) < new Date());
        return '<tr><td>' + esc(j.work_title || 'عمل') + '</td>' +
          '<td class="num">' + num(j.word_count) + '</td>' +
          '<td class="num">' + egp(j.payout_total) + '</td>' +
          '<td>' + statusLabel(j.status) + '</td>' +
          '<td class="num"' + (late ? ' style="color:#a33"' : '') + '>' + (j.due_at ? when(j.due_at) : '—') + '</td>' +
          '<td>' + (open ? '<button type="button" class="ghost small" data-act="open-job" data-id="' + esc(j.id) + '">افتح</button>' : '') + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش شغل مسند ليك لسه.</p>';

    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>شغلي</h1>
        <p>${S.profile ? S.profile.display_name : ''} · الشغل المسند ليك وعدّادك.</p></div></div>
      <div class="panel">
        <div class="proof-facts">
          <div><b>${num(e.jobs_done)}</b><span>شغل خلص</span></div>
          <div><b>${num(e.words_done)}</b><span>كلمة اتدققت</span></div>
          <div><b>${egp(e.earned)}</b><span>مستحق ليك</span></div>
          <div><b>${egp(e.pending)}</b><span>شغل مفتوح (${num(e.jobs_open)})</span></div>
          <div><b>${raw(rate && rate.avg_stars ? String(rate.avg_stars) : '—')}</b><span>تقييمك (${num(rate ? rate.jobs_rated : 0)} تقييم)</span></div>
        </div>
        <p class="ledger-note"><b>ده سجل مش محفظة.</b> المبلغ المستحق بيتحسب من الشغل اللي خلص، وإدارة الموقع بتسدد معاك بنفسها. الموقع مش بيدفع ومش بيستقبل فلوس.</p>
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>الطابور</h2>
        <p class="hint">الشغل اللي مستني مدقق. لما تاخد شغل، الساعة بتبدأ من لحظتها، والمدة اللي مكتوبة هي آخر ميعاد.</p>
        ${raw(poolHtml)}
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>شغلي</h2>
        ${raw(jobsHtml)}
      </div>
    </div>`;
    chrome();
  }

  /* ---------------- the proofreader's editor ---------------- */
  var jobTimer = null;
  function jobExtrasHtml() {
    var j = S.job;
    var out = '';
    if (j.service === 'cover_design') {
      out += '<div class="panel" id="brief-panel"><h2>الموجز</h2><div id="brief-body"><p class="hint">جارٍ التحميل…</p></div>' +
        '<div class="upload"><label>سلّم التصميم (PNG أو JPG أو PDF، لحد 20 ميجا)</label>' +
        '<input type="file" id="deliver-file" accept="image/png,image/jpeg,application/pdf">' +
        '<button type="button" class="ghost small" data-act="upload-delivery">ارفع</button></div>' +
        '<div id="delivered-list"></div></div>';
    }
    if (j.service === 'editorial') {
      out += '<div class="panel"><h2>التقرير التحريري</h2>' +
        '<p class="hint">اكتب تقريرك هنا. بيتحفظ تلقائيًا. لما تسلّم الشغل، الكاتب بيقراه.</p>' +
        '<textarea class="editor" id="jreport" dir="rtl" placeholder="اكتب تقريرك…"></textarea></div>';
    }
    out += '<div class="panel" id="chat-panel"><h2>الشات</h2>' +
      '<p class="hint">بينك وبين الطرف التاني بس. ممنوع تبادل أرقام أو إيميلات أو حسابات — الرسالة بتترفض وبتتسجل.</p>' +
      '<div id="chat-log" class="chat-log"></div>' +
      '<div class="chat-send"><textarea id="chat-body" rows="2" placeholder="اكتب رسالتك…"></textarea>' +
      '<button type="button" class="ghost small" data-act="send-message">ابعت</button></div></div>';
    return out;
  }

  async function loadJobExtras() {
    var j = S.job;
    if (!j) return;
    if (j.service === 'cover_design') {
      var b = await sb.rpc('job_brief', { p_job: j.id });
      var row = (b.data && b.data[0]) || null;
      var el = $('#brief-body');
      if (el) {
        el.innerHTML = row ? h`<p><b>الملخص:</b> ${row.summary}</p>
          <p><b>الإحساس:</b> ${row.feel}</p>
          <p><b>النوع:</b> ${row.genre || '—'} · <b>المقاس:</b> ${row.trim_size || '—'}</p>
          <p><b>أغلفة مشابهة:</b> ${row.comparables || '—'}</p>
          <p><b>الشكل:</b> ${(row.formats || []).join(' + ') || '—'} · <b>ملفات المصدر:</b> ${row.source_files ? 'مطلوبة' : 'مش مطلوبة'}</p>
          <p class="brief-rule">التعديلات المشمولة: ${num(row.rounds_included)} جولة، كل جولة مجمعة وميعادها ٧ أيام.</p>`
          : '<p class="hint">مفيش موجز.</p>';
      }
      await listDelivered();
    }
    if (j.service === 'editorial') {
      var rep = await sb.rpc('job_report', { p_job: j.id });
      var ta = $('#jreport');
      if (ta && rep.data) ta.value = rep.data || '';
    }
    await loadChat();
  }

  async function listDelivered() {
    var j = S.job;
    var box = $('#delivered-list');
    if (!box) return;
    var r = await sb.storage.from('deliveries').list('jobs/' + j.id);
    var files = r.data || [];
    if (!files.length) { box.innerHTML = '<p class="hint">مفيش ملفات مسلّمة لسه.</p>'; return; }
    var out = [];
    for (var i = 0; i < files.length; i++) {
      var sg = await sb.storage.from('deliveries').createSignedUrl('jobs/' + j.id + '/' + files[i].name, 3600);
      out.push('<li><a href="' + esc((sg.data && sg.data.signedUrl) || '#') + '" target="_blank" rel="noopener">' + esc(files[i].name) + '</a></li>');
    }
    box.innerHTML = '<ul class="delivered">' + out.join('') + '</ul>';
  }

  async function uploadDelivery() {
    var j = S.job;
    var f = ($('#deliver-file') || {}).files;
    if (!f || !f[0]) { toast('اختار ملف الأول.', true); return; }
    var file = f[0];
    if (file.size > 20 * 1024 * 1024) { toast('الملف أكبر من 20 ميجا.', true); return; }
    var path = 'jobs/' + j.id + '/' + file.name.replace(/[^\w.\-]+/g, '_');
    var up = await sb.storage.from('deliveries').upload(path, file, { upsert: true });
    if (up.error) { toast(msgFor(up.error), true); return; }
    toast('الملف اترفع.');
    await listDelivered();
  }

  async function loadChat() {
    var j = S.job, log = $('#chat-log');
    if (!log) return;
    var r = await sb.rpc('job_messages_for', { p_job: j.id });
    var msgs = r.data || [];
    log.innerHTML = msgs.length ? msgs.map(function (m) {
      return '<div class="msg' + (m.mine ? ' mine' : '') + '"><div>' + esc(m.body) + '</div>' +
        '<span class="msg-time">' + when(m.created_at) + '</span></div>';
    }).join('') : '<p class="hint">مفيش رسايل لسه.</p>';
    log.scrollTop = log.scrollHeight;
  }

  async function sendMessage() {
    var j = S.job, ta = $('#chat-body');
    if (!ta) return;
    var body = ta.value.trim();
    if (!body) return;
    var r = await sb.rpc('job_post_message', { p_job: j.id, p_body: body });
    if (r.error) {
      var m = String(r.error.message || '');
      if (m.indexOf('contact_blocked') >= 0) {
        var why = m.split(':')[1] || '';
        var map = { link: 'لينك', email: 'إيميل', handle: 'اسم حساب', platform: 'اسم منصة تواصل', number: 'رقم' };
        toast('الرسالة اترفضت: فيها ' + (map[why] || 'وسيلة تواصل') + '. الشات ده بينك وبين الطرف التاني بس، وبيتابعه إدارة الموقع.', true);
      } else {
        toast(msgFor(r.error), true);
      }
      return;
    }
    ta.value = '';
    await loadChat();
  }

  var reportTimer = null;


  async function renderJob(id) {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    var jr = await sb.rpc('my_staff_jobs');
    var mine = (jr.data || []).filter(function (j) { return j.id === id; })[0];
    if (!mine) { toast('الشغل ده مش ليك.', true); location.hash = '#/staff'; return; }
    var tr = await sb.rpc('staff_job_text', { p_job: id });
    if (tr.error) { toast(msgFor(tr.error), true); location.hash = '#/staff'; return; }
    S.job = mine;
    S.jobText = tr.data || [];
    S.jobCh = S.jobText.length ? S.jobText[0].chapter_id : null;
    renderJobView();
    chrome();
  }

  function jobChapterRow(id) {
    return S.jobText.filter(function (c) { return c.chapter_id === id; })[0] || null;
  }

  function renderJobView() {
    var j = S.job;
    var done = S.jobText.filter(function (c) { return (c.delivered_text || '').trim(); }).length;
    app.innerHTML = h`<div class="wrap">
      <div class="ws" id="jws">
        <aside class="ws-side">
          <div class="side-top">
            <a class="back" href="#/staff">→ كل الشغل</a>
            <div class="work-title" style="border:0;background:transparent">${j.work_title || 'شغل'}</div>
            <div class="side-meta">${num(j.word_count)} كلمة · ${num(S.jobText.length)} فصل${raw(j.due_at ? ' · آخر ميعاد ' + when(j.due_at) : '')}</div>
            <div class="side-meta">${num(done)} من ${num(S.jobText.length)} اتسلّم</div>
          </div>
          <ul class="chap-list" id="jchap-list">${raw(S.jobText.map(function (c, i) {
            var has = (c.delivered_text || '').trim();
            return '<li><button type="button" class="chap-btn" data-act="job-chapter" data-id="' + esc(c.chapter_id) + '" aria-current="' +
              (c.chapter_id === S.jobCh ? 'true' : 'false') + '"><span class="ct">' + esc(c.title || ('فصل ' + (i + 1))) + '</span>' +
              '<span class="cw">' + (has ? 'اتسلّم' : 'لسه') + '</span></button></li>';
          }).join(''))}</ul>
          <div class="side-foot"><button type="button" class="ghost small" data-act="job-submit">سلّم الشغل</button></div>
        </aside>
        <section class="ws-main">
          <div class="toolbar" id="jtoolbar">
            <div class="grp">
              <button type="button" class="ghost icon" data-act="jbold" title="غامق"><b>غ</b></button>
              <button type="button" class="ghost icon" data-act="jitalic" title="مائل"><i>م</i></button>
              <button type="button" class="ghost icon" data-act="jsep" title="فاصل مشهد">* * *</button>
            </div>
            <div class="sep"></div>
            <label class="ghost small" style="display:inline-flex;gap:6px;align-items:center">حجم
              <input type="range" id="j-size" min="16" max="30" step="1" style="width:90px"></label>
            <label class="ghost small" style="display:inline-flex;gap:6px;align-items:center">تباعد
              <input type="range" id="j-line" min="1.6" max="2.6" step="0.1" style="width:90px"></label>
            <div class="spacer"></div>
            <span class="counts" id="jcounts"></span>
            <span class="save-state" id="jsave"></span>
          </div>
          <p class="save-note">بيتحفظ تلقائيًا. الشغل محفوظ عند إدارة الموقع، مش على جهازك.</p>
          <div class="chap-head"><input class="chap-title-input" id="jchap-title" type="text" readonly></div>
          <textarea class="editor" id="jeditor" spellcheck="true" lang="ar" dir="rtl" placeholder="اكتب هنا…"></textarea>
        </section>
      </div>
      ${raw(jobExtrasHtml())}
    </div>`;
    openJobChapter(S.jobCh, true);
    loadJobExtras();
  }

  async function openJobChapter(id, first) {
    if (!first && S.jobDirty) await saveJobText(true);
    var row = jobChapterRow(id);
    if (!row) return;
    S.jobCh = id;
    var t = $('#jchap-title'), ed = $('#jeditor');
    if (t) t.value = row.title || '';
    if (ed) ed.value = (row.delivered_text != null && row.delivered_text !== '') ? row.delivered_text : (row.original_text || '');
    S.jobDirty = false;
    var list = $('#jchap-list');
    if (list) {
      Array.prototype.forEach.call(list.querySelectorAll('[data-act=job-chapter]'), function (b) {
        b.setAttribute('aria-current', b.getAttribute('data-id') === id ? 'true' : 'false');
      });
    }
    updateJobCounts();
    var st = $('#jsave'); if (st) st.textContent = '';
    applyJobTypo();
  }

  function updateJobCounts() {
    var ed = $('#jeditor'), c = $('#jcounts');
    if (ed && c) { var k = counts(ed.value); c.textContent = num(k.words) + ' كلمة · ' + num(k.chars) + ' حرف'; }
  }

  function applyJobTypo() {
    var ed = $('#jeditor');
    if (!ed) return;
    var size = $('#j-size'), line = $('#j-line');
    if (size && !size.value) size.value = 20;
    if (line && !line.value) line.value = 2.0;
    ed.style.fontSize = (size ? size.value : 20) + 'px';
    ed.style.lineHeight = (line ? line.value : 2.0);
  }

  async function saveJobText(force) {
    if (!S.job || !S.jobCh) return;
    var ed = $('#jeditor');
    if (!ed) return;
    var txt = ed.value;
    var row = jobChapterRow(S.jobCh);
    if (row && row.delivered_text === txt) { S.jobDirty = false; return; }
    var st = $('#jsave'); if (st) st.textContent = 'بيتحفظ…';
    var r = await sb.rpc('staff_save_text', { p_job: S.job.id, p_chapter: S.jobCh, p_text: txt });
    if (r.error) { if (st) st.textContent = ''; toast(msgFor(r.error), true); return; }
    if (row) row.delivered_text = txt;
    S.jobDirty = false;
    if (st) st.textContent = 'اتحفظ';
  }

  function jwrap(mark) {
    var ed = $('#jeditor');
    if (!ed) return;
    var a = ed.selectionStart, b = ed.selectionEnd, v = ed.value, sel = v.slice(a, b);
    var ins;
    if (mark === 'sep') ins = (a > 0 && v[a - 1] !== '\n' ? '\n\n' : '') + '* * *' + '\n\n';
    else { var m = mark === 'bold' ? '**' : '*'; ins = m + (sel || '') + m; }
    ed.value = v.slice(0, a) + ins + v.slice(b);
    ed.selectionStart = a + (mark === 'sep' ? ins.length : (mark === 'bold' ? 2 : 1));
    ed.selectionEnd = ed.selectionStart + (mark === 'sep' ? 0 : (sel || '').length);
    ed.focus();
    S.jobDirty = true;
    updateJobCounts();
    clearTimeout(jobTimer);
    jobTimer = setTimeout(function () { saveJobText(false); }, 1200);
  }

  async function submitJob() {
    await saveJobText(true);
    var missing = S.jobText.filter(function (c) { return !(c.delivered_text || '').trim(); });
    if (missing.length) { toast('فاضل ' + num(missing.length) + ' فصل ما اتسلّمش.', true); return; }
    if (!confirm('تسلّم الشغل؟ بعد التسليم ما ينفعش تعدّل فيه.')) return;
    var r = await sb.rpc('staff_set_job_status', { p_job: S.job.id, p_status: 'done' });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('الشغل اتسلّم.');
    location.hash = '#/staff';
  }

  async function acceptJob(id) {
    var r = await sb.rpc('staff_accept_job', { p_job: id });
    if (r.error) {
      toast(/job_taken/.test(String(r.error.message)) ? 'حد تاني خد الشغل ده قبلك.' : msgFor(r.error), true);
      renderStaff();
      return;
    }
    toast('الشغل بقى عندك. الساعة بتبدأ من دلوقتي.');
    location.hash = '#/job/' + id;
  }

  async function rateJob(id, stars) {
    var note = ($('#rate-note') || {}).value || null;
    var r = await sb.rpc('rate_job', { p_job: id, p_stars: stars, p_note: note });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('شكرًا، التقييم اتسجل.');
    await loadProof();
  }

  async function setJobStatus(id, status) {
    var r = await sb.rpc('staff_set_job_status', { p_job: id, p_status: status });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast(status === 'done' ? 'الشغل اتسجل خلص، وعدّادك اتحدّث.' : 'الشغل بقى شغال عندك.');
    renderStaff();
  }

  /* ---------------- admin: jobs, staff, rates ---------------- */
  function adminBlock(jobs, staff, list, rates, pending, done) {

    var jobsHtml = jobs.length ? h`<table class="stats-table">
      <thead><tr><th>التاريخ</th><th>الكاتب</th><th>المدقق</th><th>كلمات</th>
        <th>الكاتب بيدفع</th><th>المدقق بياخد</th><th>الهامش</th><th>الحالة</th></tr></thead>
      <tbody>${raw(jobs.map(function (j) {
        return h`<tr>
          <td class="num">${when(j.created_at)}</td>
          <td>${j.author}</td>
          <td>${j.assignee}</td>
          <td class="num">${num(j.word_count)}</td>
          <td class="num">${egp(j.client_total)}<br><span style="color:var(--muted);font-size:.75rem">${num(j.client_price_per_word)} قرش/كلمة</span></td>
          <td class="num">${egp(j.payout_total)}<br><span style="color:var(--muted);font-size:.75rem">${num(j.payout_per_word)} قرش/كلمة</span></td>
          <td class="num">${egp(j.margin)}</td>
          <td>${statusLabel(j.status)}</td>
        </tr>`;
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش شغل لسه.</p>';

    var staffHtml = staff.length ? h`<table class="stats-table">
      <thead><tr><th>الاسم</th><th>الأدوار</th><th>شغل خلص</th><th>كلمات</th><th>مستحق</th><th>مفتوح</th></tr></thead>
      <tbody>${raw(staff.map(function (x) {
        return h`<tr>
          <td>${x.display_name}<br><span dir="ltr" style="color:var(--muted);font-size:.78rem">@${x.username}</span></td>
          <td>${(x.roles || []).map(roleLabel).join(' · ')}</td>
          <td class="num">${num(x.jobs_done)}</td>
          <td class="num">${num(x.words_done)}</td>
          <td class="num">${egp(x.earned)}</td>
          <td class="num">${egp(x.pending)}</td>
        </tr>`;
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش فريق لسه. ضيف أول واحد من تحت.</p>';

    var ratesHtml = rates.length ? h`<table class="stats-table">
      <thead><tr><th>الخدمة</th><th>الدور</th><th>الكاتب بيدفع (قرش/كلمة)</th><th>المدقق بياخد (قرش/كلمة)</th><th></th></tr></thead>
      <tbody>${raw(rates.map(function (r) {
        return h`<tr>
          <td>${r.service}</td><td>${r.role}</td>
          <td><input type="number" min="0" step="1" id="rc-${r.id}" value="${r.client_price_per_word}" style="width:110px;padding:6px 8px"></td>
          <td><input type="number" min="0" step="1" id="rp-${r.id}" value="${r.payout_per_word}" style="width:110px;padding:6px 8px"></td>
          <td><button type="button" class="ghost small" data-act="rate-save" data-id="${r.id}">حفظ</button></td>
        </tr>`;
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش أسعار مسجلة.</p>';

    var openReqs = (pending || []).filter(function (r) { return !done[r.id]; });
    var jobForm = (list.length && openReqs.length) ? h`<form data-form="job" class="job-form">
        <label>الطلب
          <select name="request">${raw(openReqs.map(function (r) {
            return '<option value="' + esc(r.id) + '">' + esc((r.contact_name || 'كاتب') + ' — ' + num(r.word_count) + ' كلمة') + '</option>';
          }).join(''))}</select>
        </label>
        <label>المدقق
          <select name="assignee">${raw(list.map(function (x) {
            return '<option value="' + esc(x.user_id) + '">' + esc(x.display_name || x.username) + '</option>';
          }).join(''))}</select>
        </label>
        <button type="submit">اعمل شغل</button>
      </form>` : h`<p class="hint">${list.length ? 'مفيش طلبات مفتوحة.' : 'ضيف مدقق من قسم الفريق الأول.'}</p>`;
    return h`<div class="panel" style="overflow-x:auto">
        <h2>الشغل</h2>
        <p class="hint">كل شغل التدقيق، بالرقمين والهامش. الأرقام دي بتتحسب على السيرفر وقت إنشاء الشغل وبعدها بتتقفل.</p>
        ${raw(jobForm)}
        ${raw(jobsHtml)}
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>حسابات الفريق</h2>
        <p class="hint">اللي كل واحد مستحق له من الشغل اللي خلص. إدارة الموقع بتسدد بنفسها — مفيش دفع على الموقع.</p>
        ${raw(staffHtml)}
        <form data-form="staff" style="margin-top:18px">
          <div class="grid">
            <div class="field"><label for="s-email">إيميل العضو (لازم يكون له حساب على الموقع)</label>
              <input id="s-email" type="email" name="email" required></div>
            <div class="field"><label>الأدوار</label>
              <label style="display:inline-flex;gap:6px;align-items:center;font-size:.9rem;color:var(--ink)">
                <input type="checkbox" name="role" value="proofreader" checked> مدقق</label>
              <label style="display:inline-flex;gap:6px;align-items:center;font-size:.9rem;color:var(--ink)">
                <input type="checkbox" name="role" value="editor"> محرر</label>
              <label style="display:inline-flex;gap:6px;align-items:center;font-size:.9rem;color:var(--ink)">
                <input type="checkbox" name="role" value="admin"> مشرف</label>
            </div>
          </div>
          <div class="actions"><button type="submit">ضيف عضو</button></div>
        </form>
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>الأسعار</h2>
        <p class="hint">بالقرش للكلمة. أي تغيير بيسري على الشغل الجديد بس — الشغل القديم محتفظ بسعره اللي اتعمل بيه.</p>
        ${raw(ratesHtml)}
      </div>`;
  }

  async function createJob(form) {
    var fd = new FormData(form);
    var reqId = (fd.get('request') || '').toString();
    var assignee = (fd.get('assignee') || '').toString();
    if (!reqId || !assignee) { toast('اختار الطلب والمدقق.', true); return; }
    var r = await sb.rpc('admin_create_job', { p_request_id: reqId, p_assignee: assignee });
    if (r.error) {
      toast(/job_exists/.test(String(r.error.message)) ? 'الطلب ده اتعمله شغل قبل كده.' : msgFor(r.error), true);
      return;
    }
    toast('الشغل اتعمل واتسند.');
    renderStats();
  }

  async function saveRate(id) {
    var c = parseInt((document.getElementById('rc-' + id) || {}).value, 10);
    var p = parseInt((document.getElementById('rp-' + id) || {}).value, 10);
    if (isNaN(c) || isNaN(p) || c < 0 || p < 0) { toast('اكتب أرقام صحيحة بالقرش.', true); return; }
    if (p > c) { toast('المستحق للمدقق أكبر من سعر الكاتب.', true); return; }
    var r = await sb.from('service_rates').update({ client_price_per_word: c, payout_per_word: p }).eq('id', id);
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('السعر اتحدّث. بيسري على الشغل الجديد بس.');
  }

  async function addStaff(form) {
    var fd = new FormData(form);
    var roles = fd.getAll('role');
    var email = (fd.get('email') || '').toString().trim();
    if (!email) { toast('اكتب إيميل العضو.', true); return; }
    if (!roles.length) { toast('اختار دور واحد على الأقل.', true); return; }
    var r = await sb.rpc('admin_add_staff', { p_email: email, p_roles: roles });
    if (r.error) {
      toast(/no_such_user/.test(String(r.error.message)) ? 'مفيش حساب على الموقع بالإيميل ده. لازم يعمل حساب الأول.' : msgFor(r.error), true);
      return;
    }
    toast('العضو اتضاف.');
    renderStats();
  }

  function adminExtras(reports, ratings) {
    var repHtml = reports.length ? h`<table class="stats-table">
      <thead><tr><th>التاريخ</th><th>المدقق</th><th>المتوسط</th><th>التقييم</th><th>ملاحظات الكاتب</th><th>الحالة</th><th></th></tr></thead>
      <tbody>${raw(reports.map(function (r) {
        return '<tr><td class="num">' + when(r.created_at) + '</td>' +
          '<td>' + esc(r.proofreader || '') + '</td>' +
          '<td class="num">' + (r.avg_stars == null ? '—' : String(r.avg_stars)) + '</td>' +
          '<td class="num">' + (r.stars == null ? '—' : num(r.stars) + ' ★') + '</td>' +
          '<td>' + esc(r.note || '—') + '</td>' +
          '<td>' + (r.status === 'open' ? 'مفتوح' : 'اتقفل') + '</td>' +
          '<td>' + (r.status === 'open' ? '<button type="button" class="ghost small" data-act="close-report" data-id="' + esc(r.id) + '">اقفله</button>' : '') + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش تقارير.</p>';

    var ratHtml = ratings.length ? h`<table class="stats-table">
      <thead><tr><th>المدقق</th><th>عدد التقييمات</th><th>المتوسط</th><th>تقارير مفتوحة</th></tr></thead>
      <tbody>${raw(ratings.map(function (r) {
        return '<tr><td>' + esc(r.display_name || '') + '</td><td class="num">' + num(r.jobs_rated) + '</td>' +
          '<td class="num">' + (r.avg_stars == null ? '—' : String(r.avg_stars)) + '</td>' +
          '<td class="num">' + num(r.open_reports) + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش مدققين متسجلين.</p>';

    return h`<div class="panel" style="overflow-x:auto">
        <h2>تقارير التقييم</h2>
        <p class="hint">أي مدقق متوسط تقييمه بينزل تحت 3.5 نجمة، بيتعمل تقرير هنا لوحده، ومعاه ملاحظات الكاتب على الشغل. المدقق ما بيتبلغش.</p>
        ${raw(repHtml)}
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>تقييمات المدققين</h2>
        ${raw(ratHtml)}
      </div>`;
  }

  function adminLedger(entries) {
    var rows = (entries || []).filter(function (e) { return e.kind !== 'payout' || e.state === 'settled'; });
    var html = rows.length ? h`<table class="stats-table">
      <thead><tr><th>التاريخ</th><th>الحساب</th><th>البند</th><th>الحالة</th><th>المبلغ</th><th>العمل</th><th></th></tr></thead>
      <tbody>${raw(rows.map(function (e) {
        var act = '';
        if (e.kind === 'debt' && e.state === 'open') {
          act = '<button type="button" class="ghost small" data-act="settle-debt" data-id="' + esc(String(e.id)) + '">اتسدد</button>';
        } else if (e.kind === 'earning' && (e.state === 'available' || (e.state === 'pending' && e.release_at && new Date(e.release_at) <= new Date()))) {
          act = '<button type="button" class="ghost small" data-act="pay-out" data-id="' + esc(e.user_id) + '" data-amount="' + e.amount + '">حوّل</button>';
        }
        return '<tr><td class="num">' + when(e.created_at) + '</td>' +
          '<td>' + esc(e.display_name || '') + '</td>' +
          '<td>' + kindLabel(e.kind) + '</td>' +
          '<td>' + stateLabel(e.state) + '</td>' +
          '<td class="num">' + egp(e.amount) + '</td>' +
          '<td>' + esc(e.work_title || '—') + '</td><td>' + act + '</td></tr>';
      }).join(''))}</tbody></table>` : '<p class="hint">مفيش حركة في الحسابات لسه.</p>';

    return h`<div class="panel" style="overflow-x:auto">
      <h2>الحسابات</h2>
      <p class="hint">كل سطر مربوط بشغل. «اتسدد» يسجل إن الكاتب دفع، و«حوّل» يسجل اللي اتحول للمدقق. الموقع مش بيحرك فلوس — ده سجل لما اتحرك بره.</p>
      ${raw(html)}
    </div>`;
  }

  async function settleDebt(id) {
    if (!confirm('تسجل إن المبلغ ده اتسدد؟')) return;
    var r = await sb.rpc('admin_settle_debt', { p_entry: Number(id) });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('اتسجل السداد.');
    renderStats();
  }

  async function payOut(userId, amount) {
    var v = prompt('المبلغ اللي اتحول (بالجنيه)، المتاح ' + egp(amount) + ':', (amount / 100).toFixed(2));
    if (v === null) return;
    var piastres = Math.round(parseFloat(v) * 100);
    if (isNaN(piastres) || piastres <= 0) { toast('اكتب مبلغ صحيح.', true); return; }
    var r = await sb.rpc('admin_record_payout', { p_user: userId, p_amount: piastres, p_note: 'تحويل من إدارة الموقع' });
    if (r.error) {
      toast(/more_than_available/.test(String(r.error.message)) ? 'المبلغ أكبر من المتاح للمدقق.' : msgFor(r.error), true);
      return;
    }
    toast('اتسجل التحويل.');
    renderStats();
  }

  async function closeReport(id) {
    var r = await sb.rpc('admin_close_report', { p_id: id });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('التقرير اتقفل.');
    renderStats();
  }

  /* ---------------- owner analytics ---------------- */
  async function renderStats() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    if (!S.admin) { app.innerHTML = h`<div class="wrap"><div class="panel"><h2>مش متاح</h2><p class="hint">الصفحة دي للمالك.</p></div></div>`; return; }
    var r = await sb.rpc('admin_workspace_stats');
    if (r.error) toast('أرقام الكتاب مش متاحة للحساب ده، بس الشغل والأسعار شغالين.', true);
    var rows = r.data || [];
    var pq = await sb.from('proof_requests')
      .select('id,word_count,chapter_count,kind,contact_name,contact,note,status,created_at,client_total,client_price_per_word')
      .order('created_at', { ascending: false }).limit(50);
    var proofs = pq.data || [];
    var leR = await sb.rpc('admin_ledger_entries', { p_limit: 200 });
    var entries = leR.data || [];
    var repR = await sb.rpc('admin_reports');
    var ratR = await sb.rpc('admin_staff_ratings');
    var reports = repR.data || [];
    var ratings = ratR.data || [];
    var jr = await sb.rpc('admin_jobs');
    var sr = await sb.rpc('admin_staff_summary');
    var lr = await sb.rpc('admin_staff_list');
    var rr = await sb.from('service_rates').select('id,service,role,client_price_per_word,payout_per_word,currency,active').eq('active', true);
    var jobs = jr.data || [], staffRows = sr.data || [], staffList = lr.data || [], rates = rr.data || [];
    var jobReq = {};
    jobs.forEach(function (j) { if (j.request_id) jobReq[j.request_id] = 1; });
    var asgOpts = staffList.map(function (x) {
      return '<option value="' + x.user_id + '">' + esc(x.display_name || x.username) + '</option>';
    }).join('');
    var withWork = rows.filter(function (x) { return (x.chapters_count || 0) > 0; });
    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>النشاط</h1>
        <p>${num(withWork.length)} كاتب شغال من ${num(rows.length)} حساب. أرقام وتواريخ بس — مفيش نص ولا عناوين.</p></div></div>
      <div class="panel" style="overflow-x:auto">
        ${raw(rows.length ? h`<table class="stats-table">
          <thead><tr>
            <th>الكاتب</th><th>أعمال</th><th>فصول</th><th>كلمات</th><th>آخر كتابة</th><th>تصدير</th><th>آخر تصدير</th><th>تواصل</th>
          </tr></thead>
          <tbody>${raw(rows.map(function (x) {
            return h`<tr>
              <td>${x.display_name}<br><span dir="ltr" style="color:var(--muted);font-size:.8rem;display:inline-block">@${x.username}</span></td>
              <td class="num">${num(x.works_count)}</td>
              <td class="num">${num(x.chapters_count)}</td>
              <td class="num">${num(x.words)}</td>
              <td class="num">${when(x.last_wrote_at)}</td>
              <td class="num">${num(x.exports_count)}</td>
              <td class="num">${when(x.last_export_at)}</td>
              <td>${x.has_contact ? 'فيه' : '—'}</td>
            </tr>`;
          }).join(''))}</tbody>
        </table>` : '<p class="hint">مفيش حسابات لسه.</p>')}
        <p class="stat-note">لو محتاج تكتب لكاتب، بيانات تواصله محفوظة في جدول لوحده ويقدر يقراها هو وإنت بس.</p>
      </div>
      <div class="panel" style="overflow-x:auto">
        <h2>طلبات التدقيق</h2>
        <p class="hint">كل طلب وصل بعدد الكلمات ووسيلة تواصل. مفيش نص مخطوطة هنا، ومفيش سعر — العرض انت اللي بتحدده.</p>
        ${raw(proofs.length ? h`<table class="stats-table">
          <thead><tr><th>التاريخ</th><th>الكاتب</th><th>النوع</th><th>كلمات</th><th>فصول</th><th>ملاحظة</th><th>الحالة</th><th>الشغل</th></tr></thead>
          <tbody>${raw(proofs.map(function (x) {
            var k = (KINDS[x.kind] || {}).label || x.kind || '—';
            var st = x.status === 'new' ? 'جديد' : x.status === 'answered' ? 'اترد' : 'مقفول';
            return h`<tr>
              <td class="num">${when(x.created_at)}</td>
              <td>${x.contact_name || '—'}<br><span style="color:var(--muted);font-size:.8rem">${x.contact || ''}</span></td>
              <td>${k}</td>
              <td class="num">${num(x.word_count)}</td>
              <td class="num">${num(x.chapter_count)}</td>
              <td>${x.note || '—'}</td>
              <td>${st}</td>
              <td>${raw(jobReq[x.id] ? '<span style="color:var(--muted);font-size:.8rem">اتعمل</span>' : '<span style="color:var(--gold);font-size:.8rem">مستني</span>')}</td>
            </tr>`;
          }).join(''))}</tbody>
        </table>` : '<p class="hint">مفيش طلبات لسه.</p>')}
      </div>
      ${raw(adminBlock(jobs, staffRows, staffList, rates, proofs, jobReq))}
      ${raw(adminExtras(reports, ratings))}
      ${raw(adminLedger(entries))}
    </div>`;
    chrome();
  }

  /* ---------------- events ---------------- */
  document.addEventListener('click', async function (e) {
    var btn = e.target.closest('[data-act]');
    if (!btn) return;
    var act = btn.getAttribute('data-act');
    var id = btn.getAttribute('data-id');
    e.preventDefault();

    if (act === 'logout') return signOut();
    if (act === 'new-work') { openKindPicker(); return; }
    if (act === 'close-kind') { var kp0 = $('#kindpick'); if (kp0) kp0.remove(); return; }
    if (act === 'pick-kind') { askWorkName(btn.getAttribute('data-kind')); return; }
    if (act === 'open-work') { var kp1 = $('#kindpick'); if (kp1) kp1.remove(); location.hash = '#/w/' + id; return; }
    if (act === 'open-kind') { var kp2 = $('#kindpick'); if (kp2) kp2.remove(); openKindPicker(); return; }
    if (act === 'retype-work') { retypeScreen(id); return; }
    if (act === 'apply-retype') { await applyRetype(id, btn.getAttribute('data-kind')); return; }
    if (act === 'create-work') { await createWork(btn.getAttribute('data-kind')); return; }
    if (act === 'open') { location.hash = '#/w/' + id; return; }
    if (act === 'del-work') {
      if (!confirm('تحذف «' + btn.getAttribute('data-title') + '» وكل فصوله؟ مفيش رجعة.')) return;
      var d = await sb.from('works').delete().eq('id', id);
      if (d.error) { toast(msgFor(d.error), true); return; }
      render();
      return;
    }
    if (act === 'add-chapter') { await addChapter(false); return; }
    if (act === 'toggle-chapters') { $('#ws').classList.toggle('show-chapters'); return; }
    if (act === 'pick-chapter') { await openChapter(id); return; }
    if (act === 'bold') return wrap('bold');
    if (act === 'italic') return wrap('italic');
    if (act === 'sep') return wrap('sep');
    if (act === 'rename-chapter') { var t = $('#chap-title'); if (t) { t.focus(); t.select(); } return; }
    if (act === 'move-up') { await moveChapter(-1); return; }
    if (act === 'move-down') { await moveChapter(1); return; }
    if (act === 'del-chapter') { await deleteChapter(); return; }
    if (act === 'export-work') { await exportWork(); return; }
    if (act === 'export-chapter') { await exportChapter(); return; }
    if (act === 'recover-yes') {
      var rec = S.recovery;
      if (rec && $('#editor')) {
        $('#editor').value = unstampText(rec.body);
        S.dirty = true;
        clearRecover();
        updateCounts();
        await flushSave(true);
      }
      return;
    }
    if (act === 'recover-no') { if (S.ch) dropDraft(S.ch.id); clearRecover(); return; }
    if (act === 'rescue-download') {
      var rs = S.ch && rescuedOf(S.ch.id);
      if (rs) downloadText(stampText(rs.body), safeName((S.work ? S.work.title : 'عمل') + ' - نسخة سابقة') + '.txt');
      return;
    }
    if (act === 'rescue-drop') { if (S.ch) { dropRescued(S.ch.id); renderRecover(); } return; }
    if (act === 'conflict-mine') { await resolveConflict(true); return; }
    if (act === 'conflict-server') { await resolveConflict(false); return; }
    if (act === 'wipe-works') { await wipeWorks(); return; }
    if (act === 'wipe-contact') { await wipeContact(); return; }
    if (act === 'staff-status') { await setJobStatus(id, btn.getAttribute('data-status')); return; }

    if (act === 'rate-save') { await saveRate(id); return; }
    if (act === 'proof-all') {
      S.sel = (selIds().length === S.chapters.length) ? [] : S.chapters.map(function (c) { return c.id; });
      var box = $('#proofbox');
      if (box) box.innerHTML = proofHtml();
      quoteFor();
      return;
    }
    if (act === 'accept-job') { await acceptJob(id); return; }
    if (act === 'open-job') { location.hash = '#/job/' + id; return; }
    if (act === 'job-chapter') { await openJobChapter(id); return; }
    if (act === 'job-submit') { await submitJob(); return; }
    if (act === 'jbold') return jwrap('bold');
    if (act === 'jitalic') return jwrap('italic');
    if (act === 'jsep') return jwrap('sep');
    if (act === 'rate-job') { await rateJob(id, parseInt(btn.getAttribute('data-stars'), 10)); return; }
    if (act === 'send-message') { await sendMessage(); return; }
    if (act === 'upload-delivery') { await uploadDelivery(); return; }
    if (act === 'order-service') { await orderService(id); return; }
    if (act === 'run-analysis') { await runAnalysis(id); return; }
    if (act === 'get-delivery') { var jb = (S.proof && S.proof.job) || null; if (jb) await downloadDelivery(jb); return; }
    if (act === 'settle-debt') { await settleDebt(id); return; }
    if (act === 'pay-out') { await payOut(id, parseInt(btn.getAttribute('data-amount'), 10)); return; }
    if (act === 'get-report') { await showReport(id); return; }
    if (act === 'close-report') { await closeReport(id); return; }
  });

  document.addEventListener('change', function (e) {
    var cb = e.target.closest ? e.target.closest('[data-act=pick-proof-chapter]') : null;
    if (!cb) return;
    var id = cb.getAttribute('data-id');
    var sel = selIds().slice();
    var i = sel.indexOf(id);
    if (cb.checked && i < 0) sel.push(id);
    if (!cb.checked && i >= 0) sel.splice(i, 1);
    S.sel = sel;
    quoteFor();
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.id) return;
    if (t.id === 'jeditor') {
      S.jobDirty = true;
      updateJobCounts();
      clearTimeout(jobTimer);
      jobTimer = setTimeout(function () { saveJobText(false); }, 1200);
      return;
    }
    if (t.id === 'j-size' || t.id === 'j-line') applyJobTypo();
    if (t.id === 'jreport' && S.job) {
      clearTimeout(reportTimer);
      reportTimer = setTimeout(async function () {
        var r = await sb.rpc('staff_save_report', { p_job: S.job.id, p_body: t.value });
        var st = $('#jsave'); if (st) st.textContent = r.error ? '' : 'اتحفظ';
      }, 1200);
    }
  });

  document.addEventListener('submit', async function (e) {
    var form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    var kind = form.getAttribute('data-form');
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    try {
      if (kind === 'cover-brief') { await sendCoverBrief(form); return; }
      if (kind === 'svc-order') { await sendServiceOrder(form); return; }
      if (kind === 'login') {
        var fd = new FormData(form);
        var ident = (fd.get('identifier') || '').toString().trim();
        var pw = (fd.get('password') || '').toString();
        if (!ident || !pw) return;
        var email = ident;
        if (ident.indexOf('@') === -1) {
          var lr = await sb.rpc('login_by_username', { p_identifier: ident, p_password: pw });
          if (lr.error) { toast(msgFor(lr.error), true); return; }
          if (!lr.data) { toast('الاسم أو كلمة السر غلط.', true); return; }
          email = lr.data;
        }
        var res = await sb.auth.signInWithPassword({ email: email, password: pw });
        if (res.error) { toast(msgFor(res.error), true); return; }
        if (!res.data.session) { toast('الحساب محتاج تأكيد الإيميل الأول. بص على بريدك.', true); return; }
        S.session = res.data.session;
        await loadProfile();
        if (!S.profile) { renderNoProfile(); return; }
        location.hash = '#/';
        route();
        return;
      }
      if (kind === 'contact') { await saveContact(form); return; }
      if (kind === 'proof') { await askProof(form); return; }
      if (kind === 'staff') { await addStaff(form); return; }
      if (kind === 'profile') { await saveProfile(form); return; }
      if (kind === 'job') { await createJob(form); return; }
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  var titleTimer = null, workTitleTimer = null;
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'editor') return onEditorInput();
    if (t.id === 'chap-title') {
      clearTimeout(titleTimer);
      titleTimer = setTimeout(saveTitle, 900);
      return;
    }
    if (t.id === 'work-name') {
      var mirror = $('#work-title');
      if (mirror) mirror.textContent = workName(t.value);
      clearTimeout(workTitleTimer);
      workTitleTimer = setTimeout(async function () {
        var v = workName(t.value);
        S.work.title = v;
        var wr = await sb.from('works').update({ title: v }).eq('id', S.work.id);
        if (wr.error) toast('مش قادر أحفظ اسم العمل.', true);
      }, 900);
      return;
    }
    /* the type is never written from inside the editor: it is chosen in the
       picker, outside, and that is the only place it can change. */
    if (t.id === 't-face') return saveTypo({ typeface: t.value });
    if (t.id === 't-size') return saveTypo({ font_size: parseInt(t.value, 10) });
    if (t.id === 't-line') return saveTypo({ line_height: parseFloat(t.value) });
  });

  document.addEventListener('keydown', function (e) {
    var ed = $('#editor');
    if (!ed || document.activeElement !== ed) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'b' || e.key === 'B') { e.preventDefault(); wrap('bold'); }
    if (e.key === 'i' || e.key === 'I') { e.preventDefault(); wrap('italic'); }
  });

  window.addEventListener('hashchange', route);
  window.addEventListener('beforeunload', function (e) {
    if (S.dirty) { flushOnHide(); }
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushOnHide();
  });
  window.addEventListener('online', function () {
    setSaveState('dirty', 'رجع النت — بنحفظ');
    if (S.dirty) flushSave();
  });
  window.addEventListener('offline', function () {
    if (S.dirty) setSaveState('err', 'غير متصل — محفوظ على الجهاز');
  });

  function renderNoProfile() {
    app.innerHTML = h`<div class="wrap"><div class="gate">
      <h1>الحساب جاهز، ناقص بس اسمك</h1>
      <p class="lede">دخلت بنجاح. اختار اسم مستخدم واسم يظهر للقراء، وبعدها مساحتك تفتح على طول.</p>
      <div class="card">
        <form data-form="profile">
          <div class="field">
            <label for="p-user">اسم المستخدم (حروف إنجليزي صغيرة وأرقام و_ من ٣ لـ٢٤)</label>
            <input id="p-user" type="text" name="username" dir="ltr" required>
          </div>
          <div class="field">
            <label for="p-disp">الاسم اللي يظهر</label>
            <input id="p-disp" type="text" name="display_name" required>
          </div>
          <div class="actions"><button type="submit">افتح المساحة</button></div>
        </form>
      </div>
      <p class="fine">ده نفس الملف اللي بيظهر في سوق السيناريوهات — حساب واحد للموقع كله.</p>
      <p class="fine"><a href="#" data-act="logout">خروج</a></p>
    </div></div>`;
    chrome();
  }

  async function saveProfile(form) {
    var fd = new FormData(form);
    var un = (fd.get('username') || '').toString().trim().toLowerCase();
    var dn = (fd.get('display_name') || '').toString().trim();
    if (!/^[a-z0-9_]{3,24}$/.test(un)) { toast('اسم المستخدم: حروف إنجليزي صغيرة وأرقام و_ من ٣ لـ٢٤.', true); return; }
    if (dn.length < 2) { toast('اكتب الاسم اللي يظهر.', true); return; }
    var r = await sb.rpc('create_my_profile', {
      p_username: un, p_display_name: dn, p_is_writer: true, p_is_buyer: false
    });
    if (r.error) { toast(msgFor(r.error), true); return; }
    await loadProfile();
    if (!S.profile) { toast('الملف ما اتعملش. جرّب تاني.', true); return; }
    toast('أهلاً ' + S.profile.display_name + '.');
    location.hash = '#/';
    route();
  }

  /* ---------------- boot ---------------- */
  async function boot() {
    var stored = storedSession();
    try {
      var r = await sb.auth.getSession();
      S.session = r.data.session || stored || null;
    } catch (e) { S.session = stored || null; }
    if (!S.session && stored) S.session = stored;
    /* an access token that is already past its hour is refreshed here, once,
       before anything renders, instead of showing the form and asking again */
    if (S.session && S.session.expires_at && S.session.expires_at * 1000 < Date.now() + 5000) {
      try {
        var rr = await sb.auth.refreshSession();
        if (rr && rr.data && rr.data.session) S.session = rr.data.session;
      } catch (e) {}
    }
    try {
      var ro = await sb.rpc('registration_open');
      S.regOpen = ro.error ? false : ro.data === true;
    } catch (e) { S.regOpen = false; }
    if (S.session) {
      try { await loadProfile(); } catch (e) { S.profile = null; }
    }
    sb.auth.onAuthStateChange(function (_ev, session) {
      if (session) { S.session = session; return; }
      /* a null here is only a real sign-out when he asked for one, or when
         nothing is left in storage; otherwise keep him where he was */
      if (!signedOutOnPurpose && storedSession()) return;
      S.session = null; S.profile = null; S.admin = false; render();
    });
    route();
  }

  boot();
})();
