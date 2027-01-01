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
/* بوابة الموقع — القفل الحقيقي في الداتابيز، وده اللي الزائر بيشوفه */
(function () {
  var KEY_STORE = 'sb-yjvwpdsirrdfumobttne-auth-token';
  var U = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var K = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';

  function read() { try { return JSON.parse(localStorage.getItem(KEY_STORE) || 'null'); } catch (e) { return null; } }
  function save(s) { localStorage.setItem(KEY_STORE, JSON.stringify(s)); }

  window.SiteAuth = {
    token: function () { var s = read(); return (s && s.access_token) || ''; },
    signedIn: function () { return !!read(); }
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

  function style() {
    var css = '.lock-body{background:#f6f1e7;margin:0}' +
      '.lock-wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;font-family:"Noto Naskh Arabic",serif}' +
      '.lock-card{background:#fffdf8;border:1px solid #e3d9c8;border-radius:16px;padding:32px 28px;max-width:420px;width:100%;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.06)}' +
      '.lock-mark{margin-bottom:12px}' +
      '.lock-card h1{font-family:"Amiri",serif;font-size:1.7rem;margin:0 0 10px;color:#3a2a1a}' +
      '.lock-card p{color:#6b5c4a;line-height:1.8;margin:0 0 18px}' +
      '.lock-card label{display:block;text-align:right;font-size:.9rem;color:#6b5c4a;margin-bottom:12px}' +
      '.lock-card input{width:100%;padding:11px 12px;border:1px solid #ddd2bf;border-radius:10px;font:inherit;margin-top:6px;background:#fff}' +
      '.lock-card button{width:100%;padding:12px;border:0;border-radius:10px;background:#8a4b25;color:#fff;font:inherit;font-size:1rem;cursor:pointer}' +
      '.lock-err{color:#a33;font-size:.9rem;margin-top:12px}';
    var t = document.createElement('style');
    t.textContent = css;
    document.head.appendChild(t);
  }

  function siteBase() {
    /* مسار الصفحة الحالية: اللوجو ورابط استعادة كلمة السر لازم يشتغلوا من أي مجلد (write/ وmarket/). */
    try {
      var s = document.querySelector('script[src$="auth.js"]');
      if (s) return String(s.getAttribute('src') || '').replace(/auth\.js.*$/, '');
    } catch (e) {}
    return '';
  }

  function lock(reason) {
    /* الصفحة ممكن تتقفل قبل ما الـbody يتولد (سكربت في الهيد وقت تنقّل) */
    if (!document.body) {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { lock(reason); }, { once: true });
      }
      return;
    }
    style();
    document.title = 'الموقع قيد الإنشاء — Egyptos Publishing and Writing Services';
    var base = siteBase();
    document.body.innerHTML =
      '<div class="lock-wrap"><div class="lock-card">' +
      '<img class="lock-mark" src="' + base + 'egyptos-mark.png" alt="" width="36" height="36">' +
      '<h1>الموقع قيد الإنشاء</h1>' +
      '<p>الدخول مسموح لأعضاء إدارة الموقع فقط حاليًا.</p>' +
      (reason ? '<p class="lock-err">' + reason + '</p>' : '') +
      '<form id="lock-form">' +
      '<label>البريد الإلكتروني<input id="lock-email" type="email" autocomplete="username" required></label>' +
      '<label>كلمة السر<input id="lock-pass" type="password" autocomplete="current-password" required></label>' +
      '<p style="margin:6px 0 0;font-size:.9rem"><a href="' + base + 'reset.html" style="color:inherit">نسيت كلمة السر؟</a></p>' +
      '<button type="submit">دخول</button>' +
      '</form>' +
      '<p class="lock-err" id="lock-err" hidden></p>' +
      '</div></div>';
    document.body.className = 'lock-body';
    window.__siteGateLocked = true;
    var form = document.getElementById('lock-form');
    if (!form) return;
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var err = document.getElementById('lock-err');
      err.hidden = true;
      var r = await fetch(U + '/auth/v1/token?grant_type=password', {
        method: 'POST',
        headers: { apikey: K, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: document.getElementById('lock-email').value.trim(),
          password: document.getElementById('lock-pass').value
        })
      });
      var j = await r.json().catch(function () { return null; });
      if (!r.ok || !j || !j.access_token) {
        err.textContent = 'البريد أو كلمة السر غير صحيح.';
        err.hidden = false;
        return;
      }
      save(j);
      var admin = await hasAccess(j);
      var home = location.pathname === '/' || /index\.html$/.test(location.pathname);
      if (admin && home) { location.href = 'admin.html'; return; }
      location.reload();
    });
  }

  (async function () {
    var s = read();
    if (s) {
      var now = Math.floor(Date.now() / 1000);
      if (s.expires_at && s.expires_at - 90 < now) s = await refresh(s);
      if (s && s.access_token && await hasAccess(s)) return;
      if (s && s.access_token) { lock('الحساب اللي داخل بيه مش من أعضاء إدارة الموقع.'); return; }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { lock(); });
    else lock();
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
      var a = document.createElement('a');
      a.href = 'write/index.html';
      a.textContent = 'مساحة الكاتب';
      box.appendChild(a);
      if (window.SiteAuth && window.SiteAuth.signedIn && window.SiteAuth.signedIn()) {
        box.appendChild(document.createTextNode(' · '));
        var b = document.createElement('a');
        b.href = 'profile.html';
        b.textContent = 'حسابي';
        box.appendChild(b);
      }
      (f.lastElementChild || f).appendChild(box);
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
})();
