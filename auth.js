(function () {
  /* روابط الاستعادة: التوكن بيوصل في الهاش على الصفحة الرئيسية، فنحوّله لصفحة كلمة السر الجديدة. */
  try {
    var h = location.hash || '';
    if (h.indexOf('type=recovery') !== -1 && h.indexOf('access_token=') !== -1 && !/reset-confirm\.html$/.test(location.pathname)) {
      location.replace('reset-confirm.html' + h);
      return;
    }
  } catch (e) {}
})();
/* جلسة الحساب: بتستخدمها صفحات الرفّ وحسابي ومساحة الكاتب */
(function () {
  var KEY_STORE = 'sb-yjvwpdsirrdfumobttne-auth-token';
  var U = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var K = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';

  function read() { try { return JSON.parse(localStorage.getItem(KEY_STORE) || 'null'); } catch (e) { return null; } }
  function save(s) { localStorage.setItem(KEY_STORE, JSON.stringify(s)); }

  window.SiteAuth = {
    token: function () { var s = read(); return (s && s.access_token) || ''; },
    signedIn: function () { return !!read(); },
    /* الخروج بيمسح كل حاجة: جلسة الموقع، وتوكن الإدارة، وكاش الصلاحيات.
       من غير كده حساب تاني على نفس الجهاز بيفتح admin.html. */
    signOut: function () {
      try {
        localStorage.removeItem(KEY_STORE);
        localStorage.removeItem('shelf_jwt');
        localStorage.removeItem(ACCESS_KEY);
        sessionStorage.removeItem('shelf_jwt');
      } catch (e) {}
    }
  };

  async function refresh(s) {
    if (!s || !s.refresh_token) return null;
    var r = await fetch(U + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: K, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token })
    });
    var j = await r.json().catch(function () { return null; });
    if (!r.ok || !j || !j.access_token) return null;
    var merged = Object.assign({}, s, j);
    save(merged);
    return merged;
  }

  /* مين مسموح له: صاحب الموقع، أو أي حساب مدير أعطاه دور من صفحة الإدارة. */
  var ROLES = ['admin', 'editor', 'proofreader', 'designer', 'reader'];
  var ACCESS_KEY = 'site_access_v1';

  function cachedAccess(uid) {
    try {
      var c = JSON.parse(localStorage.getItem(ACCESS_KEY) || 'null');
      if (c && c.uid === uid && c.until > Date.now()) return c.ok;
    } catch (e) {}
    return null;
  }
  function setAccess(uid, ok) {
    localStorage.setItem(ACCESS_KEY, JSON.stringify({ uid: uid, ok: ok, until: Date.now() + 10 * 60 * 1000 }));
  }

  async function hasAccess(s) {
    var uid = (s && s.user && s.user.id) || '';
    var c = cachedAccess(uid);
    if (c !== null) return c;
    var H = { apikey: K, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' };
    async function call(name, body) {
      try {
        var r = await fetch(U + '/rest/v1/rpc/' + name, { method: 'POST', headers: H, body: JSON.stringify(body || {}) });
        if (!r.ok) return false;
        return (await r.json()) === true;
      } catch (e) { return false; }
    }
    var ok = await call('is_admin');
    if (!ok) {
      var res = await Promise.all(ROLES.map(function (r) { return call('has_role', { p_role: r }); }));
      ok = res.some(Boolean);
    }
    setAccess(uid, ok);
    return ok;
  }

  /* الموقع مفتوح للعامة: البوابة اتشالت، وفضل بس تجديد الجلسة لو فيه حساب داخل،
     لأن صفحات الرفّ وحسابي بتقرأ التوكن من نفس المكان. */
  (async function () {
    var s = read();
    if (!s || !s.refresh_token) return;
    var now = Math.floor(Date.now() / 1000);
    if (s.expires_at && s.expires_at - 90 < now) { try { await refresh(s); } catch (e) {} }
  })();
})();

/* روابط التذييل: مساحة الكاتب دائمًا، وحسابي لمن سجّل الدخول */
(function () {
  function add() {
    try {
      var f = document.querySelector('footer');
      if (!f || f.querySelector('[data-writer-link]')) return;
      var box = document.createElement('span');
      box.setAttribute('data-writer-link', '');
      box.style.cssText = 'display:block;margin-top:12px;font-size:.85em;opacity:.7;';
      var up = location.pathname.replace(/[^/]*$/, '').split('/').filter(Boolean).length;
      var base = up ? new Array(up + 1).join('../') : '';
      var a = document.createElement('a');
      a.href = base + 'write/index.html';
      a.textContent = 'مساحة الكاتب';
      box.appendChild(a);
      if (window.SiteAuth && window.SiteAuth.signedIn && window.SiteAuth.signedIn()) {
        box.appendChild(document.createTextNode(' · '));
        var b = document.createElement('a');
        b.href = base + 'profile.html';
        b.textContent = 'حسابي';
        box.appendChild(b);
      }
      (f.lastElementChild || f).appendChild(box);
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();
