/* حسابي — يقرأ ما يخصّ صاحب الجلسة وحده، والصلاحيات يقرّرها الخادم لا الصفحة. */
(function () {
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var el = function (id) { return document.getElementById(id); };
  var msg = function (kind, text) {
    var m = el('pf-msg');
    if (!m) return; /* البوابة قفلت الصفحة ومحتواها مش موجود */
    m.className = 'pf-msg ' + kind; m.innerHTML = text; m.hidden = false;
  };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var AR = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
  var ar = function (n) { return String(n).replace(/[0-9]/g, function (d) { return AR[+d]; }); };
  var fmt = function (iso) {
    if (!iso) return '';
    var d = new Date(iso);
    try { return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }).format(d); }
    catch (e) { return d.toISOString().slice(0, 10); }
  };

  function token() { return (window.SiteAuth && window.SiteAuth.token && window.SiteAuth.token()) || ''; }
  function hdrs(extra) {
    var h = { apikey: KEY, Authorization: 'Bearer ' + (token() || KEY) };
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  async function get(path) {
    var r = await fetch(URL + '/rest/v1/' + path, { headers: hdrs() });
    if (!r.ok) throw new Error('تعذّر تحميل البيانات (' + r.status + ')');
    return r.json();
  }
  async function rpc(name, body) {
    var r = await fetch(URL + '/rest/v1/rpc/' + name, {
      method: 'POST', headers: hdrs({ 'Content-Type': 'application/json' }), body: JSON.stringify(body || {})
    });
    var t = await r.text(); var d = null;
    try { d = t ? JSON.parse(t) : null; } catch (e) {}
    if (!r.ok) throw new Error((d && (d.message || d.hint)) || ('تعذّر الطلب (' + r.status + ')'));
    return d;
  }
  async function whoami() {
    var r = await fetch(URL + '/auth/v1/user', { headers: hdrs() });
    if (!r.ok) return null;
    return r.json();
  }
  async function signIn(email, pass) {
    var r = await fetch(URL + '/auth/v1/token?grant_type=password', {
      method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: pass })
    });
    var d = await r.json();
    if (!r.ok) throw new Error(d.error_description || d.msg || 'البريد أو كلمة السر غير صحيحة.');
    localStorage.setItem('sb-yjvwpdsirrdfumobttne-auth-token', JSON.stringify(d));
    return d;
  }
  function signOut() {
    localStorage.removeItem('sb-yjvwpdsirrdfumobttne-auth-token');
    location.reload();
  }

  async function render() {
    if (window.__siteGateLocked || !el('pf-body')) return;
    var user = await whoami();
    if (!user || !user.id) { el('pf-gate').hidden = false; el('pf-body').hidden = true; return; }
    el('pf-gate').hidden = true; el('pf-body').hidden = false;

    var prof = null;
    try {
      var rows = await get('profiles?select=id,username,display_name,bio,country&id=eq.' + encodeURIComponent(user.id) + '&limit=1');
      prof = rows && rows[0] ? rows[0] : null;
    } catch (e) {}

    var name = (prof && (prof.display_name || prof.username)) || (user.email || '').split('@')[0];
    el('pf-name').innerHTML = '';
    var wrap = document.createElement('span');
    wrap.className = 'role-person';
    wrap.setAttribute('data-user', user.id);
    wrap.setAttribute('data-size', '52');
    wrap.innerHTML = '<span class="role-mark"></span><span class="role-person-txt"><span class="pf-name-txt"></span><span class="role-score" data-score hidden></span></span>';
    el('pf-name').appendChild(wrap);
    wrap.querySelector('.pf-name-txt').textContent = name;
    if (window.SiteRole) window.SiteRole.paint(el('pf-name'));
    var meta = [];
    if (prof && prof.username) meta.push('@' + prof.username);
    meta.push(user.email || '');
    if (prof && prof.country) meta.push(prof.country);
    el('pf-meta').innerHTML = meta.filter(Boolean).map(function (x) { return '<bdi>' + esc(x) + '</bdi>'; }).join(' · ');
    el('pf-bio').textContent = (prof && prof.bio) ? prof.bio : '';
    el('pf-bio').hidden = !(prof && prof.bio);

    var chips = [], actions = [];
    try {
      if (await rpc('is_admin')) {
        chips.push('مدير');
        actions.push(['admin.html', 'إدارة الرفّ والمراجعات والطلبات']);
      }
    } catch (e) {}
    for (var role of [['editor', 'محرّر'], ['proofreader', 'مدقّق']]) {
      try {
        if (await rpc('has_role', { p_role: role[0] })) chips.push(role[1]);
      } catch (e) {}
    }
    el('pf-chips').innerHTML = chips.length
      ? chips.map(function (c) { return '<span class="pf-chip">' + esc(c) + '</span>'; }).join('')
      : '<span class="pf-chip">قارئ</span>';

    actions.push(['write/index.html', 'مساحة الكاتب — أعمالك وفصولك']);
    actions.push(['competition.html', 'المسابقة وشروطها']);
    el('pf-actions').innerHTML = actions.map(function (a) {
      return '<li><a href="' + a[0] + '">' + esc(a[1]) + '</a></li>';
    }).join('');

    try {
      var myReviews = await get('reviews?select=rating,body,status,created_at,novels(title,slug)&order=created_at.desc&limit=50');
      if (myReviews && myReviews.length) {
        el('pf-reviews').innerHTML = myReviews.map(function (r) {
          var n = r.novels || {};
          var st = r.status === 'published' ? 'منشورة' : (r.status === 'hidden' ? 'محجوبة' : 'قيد المراجعة');
          return '<li><a href="reviews.html?novel=' + esc(n.slug || '') + '">' + esc(n.title || 'رواية') + '</a>' +
            '<span class="pf-meta">' + '★'.repeat(r.rating) + ' · ' + esc(st) + '</span>' +
            '<span class="when">' + esc(fmt(r.created_at)) + '</span></li>';
        }).join('');
        el('pf-reviews-note').hidden = true;
      } else {
        el('pf-reviews').innerHTML = '';
        el('pf-reviews-note').hidden = false;
        el('pf-reviews-note').textContent = 'لا مراجعات بعد. اكتب مراجعتك من رفّ القراء.';
      }
    } catch (e) {
      el('pf-reviews-note').hidden = false;
      el('pf-reviews-note').textContent = 'تعذّر تحميل المراجعات الآن.';
    }

    try {
      var works = await get('works?select=id,title,subtitle,kind,updated_at&order=updated_at.desc&limit=50');
      if (works && works.length) {
        el('pf-works').innerHTML = works.map(function (w) {
          var kind = w.kind === 'screenplay' ? 'سيناريو' : 'رواية';
          return '<li><a href="write/index.html#/work/' + esc(w.id) + '">' + esc(w.title || 'بلا عنوان') + '</a>' +
            '<span class="pf-meta">' + kind + '</span>' +
            '<span class="when">آخر كتابة: ' + esc(fmt(w.updated_at)) + '</span></li>';
        }).join('');
        el('pf-works-note').hidden = true;
      } else {
        el('pf-works').innerHTML = '';
        el('pf-works-note').hidden = false;
        el('pf-works-note').textContent = 'لا أعمال بعد. ابدأ رواية أو سيناريو من مساحة الكاتب.';
      }
    } catch (e) {
      el('pf-works').innerHTML = '';
      el('pf-works-note').hidden = false;
      el('pf-works-note').textContent = 'تعذّر تحميل الأعمال الآن.';
    }
  }

  el('pf-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var b = el('pf-submit'); b.disabled = true; b.textContent = 'جارٍ الدخول…';
    try {
      await signIn(el('pf-email').value.trim(), el('pf-pass').value);
      await render();
    } catch (err) { msg('err', esc(err.message)); }
    finally { b.disabled = false; b.textContent = 'دخول'; }
  });
  el('pf-out').addEventListener('click', signOut);

  render().catch(function (e) { msg('err', esc(e.message)); });
})();
