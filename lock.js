/* قفل الموقع: مفيش صفحة بتفتح غير لحسابات صاحب الموقع.
   الصفحة بتتخفي قبل أي حاجة، وبعدين بيتأكد من الجلسة. البيانات نفسها مقفولة في قاعدة البيانات كمان. */
(function () {
  var SB_URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var SB_KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var KEY = 'sb-yjvwpdsirrdfumobttne-auth-token';

  var st = document.createElement('style');
  st.textContent = 'html.sitelock body{visibility:hidden!important}';
  document.head.appendChild(st);
  document.documentElement.className += ' sitelock';

  function token() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || 'null');
      return s && s.access_token ? s : null;
    } catch (e) { return null; }
  }

  /* كل طلبات Supabase من الصفحة بقت بتحمل توكن صاحب الموقع،
     لأن الزائر المجهول مبقاش له أي صلاحية في قاعدة البيانات. */
  function patchFetch(s) {
    if (window.__sitelockPatched) return;
    window.__sitelockPatched = true;
    var of = window.fetch;
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (url.indexOf(SB_URL) === 0) {
          init = init || {};
          var h = new Headers(init.headers || (typeof input !== 'string' ? input.headers : undefined) || {});
          if (!h.get('Authorization') || h.get('Authorization') === 'Bearer ' + SB_KEY) {
            h.set('Authorization', 'Bearer ' + s.access_token);
          }
          if (!h.get('apikey')) h.set('apikey', SB_KEY);
          init.headers = h;
        }
      } catch (e) {}
      return of.call(this, input, init);
    };
  }

  function unlock() {
    document.documentElement.className = document.documentElement.className.replace(/\bsitelock\b/, '');
    patchFetch(token() || {});
  }

  function lockScreen() {
    var wrap = document.createElement('div');
    wrap.setAttribute('dir', 'rtl');
    wrap.innerHTML =
      '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f7f2e8;padding:24px">' +
      '<div style="max-width:420px;width:100%;background:#fffdf8;border:1px solid #d9cdb6;padding:28px">' +
      '<h1 style="margin:0 0 6px;font-size:1.4rem;color:#2b2118">الموقع مقفول</h1>' +
      '<p style="margin:0 0 18px;font-size:.95rem;color:#5b5346">الصفحات مفتوحة لصاحب الموقع بس دلوقتي.</p>' +
      '<label style="display:block;margin:0 0 10px;font-size:.9rem;color:#5b5346">البريد الإلكتروني' +
      '<input id="lk-email" type="email" autocomplete="username" style="display:block;width:100%;margin-top:4px;padding:10px 12px;border:1px solid #d9cdb6;background:#fff;font:inherit"></label>' +
      '<label style="display:block;margin:0 0 14px;font-size:.9rem;color:#5b5346">كلمة المرور' +
      '<input id="lk-pass" type="password" autocomplete="current-password" style="display:block;width:100%;margin-top:4px;padding:10px 12px;border:1px solid #d9cdb6;background:#fff;font:inherit"></label>' +
      '<button id="lk-in" style="width:100%;padding:11px;border:0;background:#8a3b2a;color:#fff;font:inherit;cursor:pointer">دخول</button>' +
      '<p id="lk-msg" style="margin:12px 0 0;font-size:.9rem;color:#7d1a15"></p>' +
      '</div></div>';
    document.body.innerHTML = '';
    document.body.appendChild(wrap);
    document.body.style.visibility = 'visible';
    document.documentElement.className = document.documentElement.className.replace(/\bsitelock\b/, '');

    var msg = document.getElementById('lk-msg');
    document.getElementById('lk-in').addEventListener('click', async function () {
      var email = document.getElementById('lk-email').value.trim();
      var pass = document.getElementById('lk-pass').value;
      if (!email || !pass) { msg.textContent = 'اكتب البريد وكلمة المرور.'; return; }
      msg.textContent = '';
      try {
        var r = await fetch(SB_URL + '/auth/v1/token?grant_type=password', {
          method: 'POST',
          headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email, password: pass })
        });
        var d = await r.json();
        if (!r.ok || !d.access_token) { msg.textContent = 'البريد أو كلمة السر غلط.'; return; }
        localStorage.setItem(KEY, JSON.stringify({
          access_token: d.access_token, refresh_token: d.refresh_token,
          expires_at: d.expires_at, expires_in: d.expires_in, token_type: d.token_type,
          user: d.user
        }));
        location.reload();
      } catch (e) { msg.textContent = 'تعذّر الدخول. جرّب تاني.'; }
    });
  }

  async function check() {
    var s = token();
    if (!s) { lockScreen(); return; }
    try {
      var r = await fetch(SB_URL + '/rest/v1/rpc/is_owner', {
        method: 'POST',
        headers: { apikey: SB_KEY, Authorization: 'Bearer ' + s.access_token, 'Content-Type': 'application/json' },
        body: '{}'
      });
      var ok = await r.json();
      if (ok === true) { unlock(); return; }
    } catch (e) {}
    lockScreen();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', check);
  } else { check(); }
})();
