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

  function lock() {
    style();
    document.title = 'الموقع قيد الإنشاء — Egyptos Publishing and Writing Services';
    document.body.innerHTML =
      '<div class="lock-wrap"><div class="lock-card">' +
      '<img class="lock-mark" src="egyptos-mark.png" alt="" width="36" height="36">' +
      '<h1>الموقع قيد الإنشاء</h1>' +
      '<p>الموقع مفتوح لصاحبه ولمن يعمل معه فقط في الوقت الحالي. لو عندك حساب، ادخل من هنا.</p>' +
      '<form id="lock-form">' +
      '<label>البريد الإلكتروني<input id="lock-email" type="email" autocomplete="username" required></label>' +
      '<label>كلمة السر<input id="lock-pass" type="password" autocomplete="current-password" required></label>' +
      '<button type="submit">دخول</button>' +
      '</form>' +
      '<p class="lock-err" id="lock-err" hidden></p>' +
      '</div></div>';
    document.body.className = 'lock-body';
    var form = document.getElementById('lock-form');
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
      location.reload();
    });
  }

  (async function () {
    var s = read();
    if (s) {
      var now = Math.floor(Date.now() / 1000);
      if (s.expires_at && s.expires_at - 90 < now) s = await refresh(s);
      if (s && s.access_token) return;
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lock);
    else lock();
  })();
})();
