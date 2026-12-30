/* مساحة الكاتب — phase one.
   Static page + Supabase. Manuscript text is readable only by its owner:
   every table is gated by row-level security on owner_id = auth.uid(),
   and the admin path is an aggregate RPC that never returns text.
   All user text reaches the DOM through esc()/h``, never as raw HTML. */
(function () {
  'use strict';

  var SB_URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var SB_KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var sb = window.supabase.createClient(SB_URL, SB_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  var app = document.getElementById('app');
  var LS = 'egw:draft:';
  var RESC = 'egw:rescued:';
  var S = {
    session: null, profile: null, admin: false, regOpen: false,
    works: [], work: null, chapters: [], ch: null, chBody: '',
    dirty: false, saving: false, conflict: null, recovery: null,
    offline: !navigator.onLine, pendingWork: false, lastSavedAt: null,
    proof: null, proofreader: false, staffAdmin: false, staff: null, profileMissing: false
  };
  var saveTimer = null, mirrorTimer = null, retryTimer = null;

  /* Work types. Each one carries its own face, size and line spacing,
     because a screenplay set in a novel's face is unusable. Every face
     below is an OFL Google font: free to use and to ship. */
  var KINDS = {
    novel:       { label: 'رواية', face: 'naskh', size: 20, line: 2.0 },
    short_story: { label: 'مجموعة قصص', face: 'amiri', size: 19, line: 1.95 },
    screenplay:  { label: 'سيناريو', face: 'plex', size: 17, line: 1.7 }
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
  function num(n) {
    try { return new Intl.NumberFormat('ar-EG').format(n || 0); } catch (e) { return String(n || 0); }
  }
  function egp(piastres) {
    var n = (Number(piastres) || 0) / 100;
    try {
      return new Intl.NumberFormat('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + ' ج.م';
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
    if (parts[0] === 'w' && parts[1]) return renderEditor(parts[1]);
    if (parts[0] === 'profile') return renderNoProfile();
    if (parts[0] === 'staff') return renderStaff();
    if (parts[0] === 'stats') return renderStats();
    if (parts[0] === 'contact') return renderContact();
    return renderWorks();
  }

  function localName(email) {
    var e = String(email || '').split('@')[0];
    return e || 'كاتب';
  }

  function profileBanner() {
    if (!S.profileMissing) return '';
    return h`<div class="soon-line" style="margin:14px 0 0">
      <span class="soon-badge">ملاحظة</span>
      <span>ملفك العام لسه ما اتعملش، والكتابة شغالة عادي. الاسم اللي هيطلع في ملف الوورد هو «${S.profile.display_name}» — <a href="#/profile">اعمل ملفك</a> لو عايز اسمك يظهر.</span>
    </div>`;
  }

  function render() { route(); }

  /* ---------------- gate ---------------- */
  function renderGate() {
    var reg = S.regOpen;
    app.innerHTML = h`<div class="wrap"><div class="gate">
      <h1>مساحة الكاتب</h1>
      <p class="lede">مكان خاص تكتب فيه روايتك فصلاً فصلاً، ويُحفظ أولاً بأول، وتصدّره ملف وورد جاهزًا. اللي بتكتبه لا يقرأه أحد غيرك.</p>
      ${raw(reg ? '' : '<div class="closed"><b>التسجيل مقفول دلوقتي.</b><br>المساحة شغالة للحسابات الموجودة. لو عندك حساب في سوق السيناريوهات، سجّل الدخول بنفس البيانات.</div>')}
      <div class="card">
        <form data-form="login" autocomplete="on">
          <div class="field">
            <label for="lg-id">الإيميل أو اسم المستخدم</label>
            <input id="lg-id" type="text" name="identifier" autocomplete="username" required>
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
      <p class="fine">الحساب واحد للموقع كله: مساحة الكاتب وسوق السيناريوهات.${raw(reg ? ' <a href="../market/index.html#/signup">مفيش حساب؟ اعمل واحد من السوق.</a>' : '')}</p>
    </div></div>`;
    chrome();
  }

  /* ---------------- works list ---------------- */
  async function loadWorks() {
    S.worksError = null;
    var r = await sb.from('works')
      .select('id,title,subtitle,created_at,updated_at,last_wrote_at')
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
          <div class="sub">${w._n ? num(w._n) + ' فصل · ' + num(w._words) + ' كلمة' : 'فاضي'} · آخر كتابة ${when(w.last_wrote_at || w.updated_at)}</div>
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
      ${raw(profileBanner())}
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
      ${raw(profileBanner())}
      <div class="ws" id="ws">
        <aside class="ws-side">
          <div class="side-top">
            <a class="back" href="#/">→ كل الأعمال</a>
            <input class="work-title" id="work-title" type="text" value="${w.title}" aria-label="عنوان العمل">
            <div class="side-meta" id="work-meta">${num(S.chapters.length)} فصل · ${num(total)} كلمة</div>
          </div>
          <ul class="chap-list" id="chap-list"></ul>
          <div class="side-foot">
            <button type="button" class="ghost small" data-act="add-chapter">+ فصل</button>
            <button type="button" class="ghost small" data-act="toggle-chapters" id="ch-toggle">الفصول</button>
          </div>
        </aside>
        <section class="ws-main">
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
              <label>نوع العمل
                <select id="t-kind">${raw(FACES_KINDS())}</select>
              </label>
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
        <span class="cw">${num(c.word_count || 0)} كلمة</span>
      </button></li>`;
    }).join('');
    var meta = $('#work-meta');
    if (meta) {
      var total = S.chapters.reduce(function (a, c) { return a + (c.word_count || 0); }, 0);
      meta.textContent = num(S.chapters.length) + ' فصل · ' + num(total) + ' كلمة';
    }
  }

  function FACES_KINDS() {
    return Object.keys(KINDS).map(function (k) {
      return '<option value="' + k + '">' + esc(KINDS[k].label) + '</option>';
    }).join('');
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
    if ($('#t-kind')) $('#t-kind').value = S.work.kind || 'novel';
    if ($('#t-face')) $('#t-face').value = S.work.typeface || 'naskh';
    if ($('#t-size')) $('#t-size').value = S.work.font_size || 20;
    if ($('#t-line')) $('#t-line').value = S.work.line_height || 2;
    var note = $('#typo-note');
    if (note) {
      var base = 'الخط والحجم والتباعد بيتنقلوا لملف الوورد زي ما هما هنا. ولو الخط مش متسطب على جهاز اللي هيفتح الملف، وورد بيستبدله بخط تاني — الحجم والتباعد بيفضلوا زي ما هما.';
      var scr = (S.work.kind === 'screenplay')
        ? ' السيناريو بيطلع بخط السيناريو وحجمه وتباعده، لكن من غير تنسيق عناصر السيناريو (سلاگلاين، أسماء المتكلمين، إندنتات الحوار) — ده لسه مش مبني.'
        : '';
      note.textContent = base + scr;
    }
  }

  /* ---------------- chapters ---------------- */
  async function addChapter(silent) {
    await flushSave(true);
    var maxPos = S.chapters.length ? Math.max.apply(null, S.chapters.map(function (c) { return c.position; })) : -1;
    var r = await sb.from('chapters').insert({
      work_id: S.work.id, owner_id: S.session.user.id,
      title: 'فصل جديد', body: '', position: maxPos + 1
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
    var mine = (jb.data || []).filter(function (j) { return j.work_id === S.work.id; })[0] || null;
    S.proof = { last: last, contact: ct.data || null, job: mine };
    var box = $('#proofbox');
    if (box) box.innerHTML = proofHtml();
  }

  function proofHtml() {
    var c = S.proof && S.proof.contact;
    var name = (c && c.full_name) || (S.profile && S.profile.display_name) || '';
    var reach = (c && (c.email || c.phone)) || '';
    var last = S.proof && S.proof.last;
    var job = S.proof && S.proof.job;
    var priceLine = job ? h`<div class="price-line">
        <b>السعر: ${egp(job.client_total)}</b>
        <span>${num(job.client_price_per_word)} قرش للكلمة × ${num(job.word_count)} كلمة.${job.status === 'done' ? ' الشغل خلص.' : ' الشغل لسه ماشي.'}</span>
        <span class="price-note">ده اللي بتدفعه إنت. مفيش دفع على الموقع — الدار بتتفق معاك على طريقة السداد.</span>
      </div>` : '';
    return h`<section class="panel proof">
      <div class="soon-line"><span class="soon-badge">قريبًا</span>
        <span>التدقيق مش مفتوح للطلبات لسه. الطلب بيتسجل، والدار بترد بعرض سعر لما الخدمة تفتح.</span></div>
      <h2>اطلب عرض سعر للتدقيق</h2>
      ${priceLine}
      <p class="hint">الطلب بياخد <b>عدد الكلمات</b> ووسيلة تواصل معاك، وبس. <b>مفيش حرف واحد من مخطوطتك بيخرج من المساحة</b> عشان عرض سعر — المخطوطة تفضل هنا، ولو الخدمة اتفقتوا عليها بعدين إنت اللي هتقرر إزاي تبعتها. وعدد الكلمات هو اللي بيتحدد على أساسه السعر، عشان كده هو اللي بيتبعت. السعر نفسه لسه ما اتحددش، ومفيش دفع على الموقع.</p>
      <div class="proof-facts">
        <div><b>${num(totalWords())}</b><span>كلمة في العمل</span></div>
        <div><b>${num(S.chapters.length)}</b><span>فصل</span></div>
        <div><b>${num(0)}</b><span>حرف من نصك بيتبعت</span></div>
      </div>
      ${raw(last ? '<p class="proof-state">آخر طلب على العمل ده: ' + num(last.word_count) + ' كلمة، ' + when(last.created_at) + ' — ' + (last.status === 'new' ? 'مستني رد الدار' : last.status === 'answered' ? 'اترد عليه' : 'مقفول') + '.</p>' : '')}
      <form data-form="proof">
        <div class="grid">
          <div class="field"><label for="p-name">اسمك</label>
            <input id="p-name" type="text" name="contact_name" value="${name}"></div>
          <div class="field"><label for="p-reach">إيميل أو تليفون للرد</label>
            <input id="p-reach" type="text" name="contact" value="${reach}" required></div>
        </div>
        <div class="field" style="margin-top:14px"><label for="p-note">حاجة تحب تقولها (اختياري)</label>
          <textarea id="p-note" name="note" rows="2" style="width:100%;padding:10px 13px;font-size:.96rem"></textarea></div>
        <div class="actions"><button type="submit">اطلب عرض سعر للتدقيق</button></div>
      </form>
    </section>`;
  }

  async function askProof(form) {
    await flushSave(true);
    var fd = new FormData(form);
    function v(k) { var x = (fd.get(k) || '').toString().trim(); return x || null; }
    var reach = v('contact');
    if (!reach) { toast('سيب إيميل أو تليفون عشان نقدر نرد.', true); return; }
    var r = await sb.from('proof_requests').insert({
      owner_id: S.session.user.id,
      work_id: S.work.id,
      kind: S.work.kind || 'novel',
      word_count: totalWords(),
      chapter_count: S.chapters.length,
      contact_name: v('contact_name'),
      contact: reach,
      note: v('note')
    });
    if (r.error) { toast(msgFor(r.error), true); return; }
    toast('الطلب وصل. هنرد عليك بعرض سعر.');
    await loadProof();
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

  async function exportWork() {
    await flushSave(true);
    var r = await sb.from('chapters').select('title,body,position')
      .eq('work_id', S.work.id).order('position', { ascending: true });
    if (r.error) { toast(msgFor(r.error), true); return; }
    var chs = (r.data || []).map(function (c) { return { title: c.title, body: c.body || '' }; });
    if (!chs.length) { toast('مفيش فصل يتصدّر.', true); return; }
    var words = chs.reduce(function (a, c) { return a + counts(c.body).words; }, 0);
    var bytes = window.EGW_DOCX.build({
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
    var bytes = window.EGW_DOCX.build({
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
  async function changeKind(kind) {
    var k = KINDS[kind];
    if (!k || !S.work) return;
    S.work.kind = kind;
    await saveTypo({ kind: kind, typeface: k.face, font_size: k.size, line_height: k.line });
    toast('ظبطت المساحة على مقاس ' + k.label + '. تقدر تعدّل الخط والحجم بعد كده.');
  }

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
          <div class="field" style="margin-top:14px"><label for="c-note">حاجة تحب الدار تعرفها</label>
            <textarea id="c-note" name="note" rows="3" style="width:100%;padding:10px 13px;font-size:.98rem">${c.note || ''}</textarea></div>
          <div class="actions"><button type="submit">حفظ</button></div>
        </form>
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
    var er = await sb.rpc('my_staff_earnings');
    var jr = await sb.rpc('my_staff_jobs');
    if (jr.error) { toast(msgFor(jr.error), true); }
    var jobs = jr.data || [];
    var e = (er.data && er.data[0]) || { jobs_done: 0, words_done: 0, earned: 0, pending: 0, jobs_open: 0 };
    app.innerHTML = h`<div class="wrap">
      <div class="ws-head"><div><h1>شغلي</h1>
        <p>${S.profile ? S.profile.display_name : ''} · الشغل المسند ليك وعدّادك.</p></div></div>
      <div class="panel">
        <div class="proof-facts">
          <div><b>${num(e.jobs_done)}</b><span>شغل خلص</span></div>
          <div><b>${num(e.words_done)}</b><span>كلمة اتدققت</span></div>
          <div><b>${egp(e.earned)}</b><span>مستحق ليك</span></div>
          <div><b>${egp(e.pending)}</b><span>شغل مفتوح (${num(e.jobs_open)})</span></div>
        </div>
        <p class="ledger-note"><b>ده سجل مش محفظة.</b> المبلغ المستحق بيتحسب من الشغل اللي خلص، والدار بتسدد معاك بنفسها. الموقع مش بيدفع ومش بيستقبل فلوس.</p>
        <div style="overflow-x:auto">
          ${raw(jobs.length ? h`<table class="stats-table">
            <thead><tr><th>التاريخ</th><th>كلمات</th><th>سعر الكلمة</th><th>المستحق</th><th>الحالة</th><th></th></tr></thead>
            <tbody>${raw(jobs.map(function (j) {
              var open = j.status === 'assigned' || j.status === 'in_progress';
              return h`<tr>
                <td class="num">${when(j.created_at)}</td>
                <td class="num">${num(j.word_count)}</td>
                <td class="num">${num(j.payout_per_word)} قرش</td>
                <td class="num">${egp(j.payout_total)}</td>
                <td>${statusLabel(j.status)}</td>
                <td>${raw(open ? '<button type="button" class="ghost small" data-act="staff-status" data-id="' + esc(j.id) + '" data-status="' + (j.status === 'assigned' ? 'in_progress' : 'done') + '">' + (j.status === 'assigned' ? 'ابدأ' : 'خلّص') + '</button>' : '')}</td>
              </tr>`;
            }).join(''))}</tbody>
          </table>` : '<p class="hint">مفيش شغل مسند ليك لسه.</p>')}
        </div>
      </div>
    </div>`;
    chrome();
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
        <p class="hint">اللي كل واحد مستحق له من الشغل اللي خلص. الدار بتسدد بنفسها — مفيش دفع على الموقع.</p>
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

  /* ---------------- owner analytics ---------------- */
  async function renderStats() {
    app.innerHTML = '<div class="wrap"><p class="boot">جارٍ التحميل…</p></div>';
    if (!S.admin) { app.innerHTML = h`<div class="wrap"><div class="panel"><h2>مش متاح</h2><p class="hint">الصفحة دي للمالك.</p></div></div>`; return; }
    var r = await sb.rpc('admin_workspace_stats');
    if (r.error) toast('أرقام الكتاب مش متاحة للحساب ده، بس الشغل والأسعار شغالين.', true);
    var rows = r.data || [];
    var pq = await sb.from('proof_requests')
      .select('id,word_count,chapter_count,kind,contact_name,contact,note,status,created_at')
      .order('created_at', { ascending: false }).limit(50);
    var proofs = pq.data || [];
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
    if (act === 'new-work') {
      var r = await sb.from('works').insert({ owner_id: S.session.user.id, title: 'عمل جديد' })
        .select('id').maybeSingle();
      if (r.error) { toast(msgFor(r.error), true); return; }
      location.hash = '#/w/' + r.data.id;
      return;
    }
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
        $('#editor').value = rec.body;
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
      if (rs) downloadText(rs.body, safeName((S.work ? S.work.title : 'عمل') + ' - نسخة سابقة') + '.txt');
      return;
    }
    if (act === 'rescue-drop') { if (S.ch) { dropRescued(S.ch.id); renderRecover(); } return; }
    if (act === 'conflict-mine') { await resolveConflict(true); return; }
    if (act === 'conflict-server') { await resolveConflict(false); return; }
    if (act === 'wipe-works') { await wipeWorks(); return; }
    if (act === 'wipe-contact') { await wipeContact(); return; }
    if (act === 'staff-status') { await setJobStatus(id, btn.getAttribute('data-status')); return; }

    if (act === 'rate-save') { await saveRate(id); return; }
  });

  document.addEventListener('submit', async function (e) {
    var form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    var kind = form.getAttribute('data-form');
    var btn = form.querySelector('button[type=submit]');
    if (btn) btn.disabled = true;
    try {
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
    if (t.id === 'work-title') {
      clearTimeout(workTitleTimer);
      workTitleTimer = setTimeout(async function () {
        var v = t.value.trim() || 'عمل بلا عنوان';
        S.work.title = v;
        await sb.from('works').update({ title: v }).eq('id', S.work.id);
      }, 900);
      return;
    }
    if (t.id === 't-kind') return changeKind(t.value);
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
    S.profileMissing = false;
    toast('أهلاً ' + S.profile.display_name + '.');
    location.hash = '#/';
    route();
  }

  /* ---------------- boot ---------------- */
  async function boot() {
    try {
      var r = await sb.auth.getSession();
      S.session = r.data.session || null;
    } catch (e) { S.session = null; }
    try {
      var ro = await sb.rpc('registration_open');
      S.regOpen = ro.error ? false : ro.data === true;
    } catch (e) { S.regOpen = false; }
    if (S.session) {
      try { await loadProfile(); } catch (e) { S.profile = null; }
    }
    sb.auth.onAuthStateChange(function (_ev, session) {
      if (!session) { S.session = null; S.profile = null; S.admin = false; render(); }
    });
    if (S.session && !S.profile) {
      /* Registration is closed, so an account made in the dashboard has no
         market profile and cannot make one. The workspace does not need that
         row to work: it falls back to the email and offers the form. */
      S.profileMissing = true;
      S.profile = { id: S.session.user.id, display_name: localName(S.session.user.email), username: null };
    }
    route();
  }

  boot();
})();
