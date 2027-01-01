/* حلقة الأدوار: شعار إيجيبتوس جوه حلقة، شريحة لكل دور نشط بلونه.
   مفيش أرقام ولا كلام جوه الحلقة. الدرجة والرقم بيتكتبوا جنب الاسم في نص صغير. */
(function () {
  var U = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var K = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';

  var COLORS = {
    reader: '#2F6F8F',
    writer: '#3E7A4E',
    competitor: '#C4703A',
    proofreader: '#6B5B8F',
    designer: '#A85B62',
    screenwriter: '#3F7A73'
  };
  var ORDER = ['reader', 'writer', 'competitor', 'proofreader', 'designer', 'screenwriter'];
  var TRACK = '#E6DAC6';
  var GAP_DEG = 6;

  function polar(cx, cy, r, deg) {
    var a = (deg - 90) * Math.PI / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }

  function arc(cx, cy, r, a0, a1) {
    var p0 = polar(cx, cy, r, a0), p1 = polar(cx, cy, r, a1);
    var large = (a1 - a0) > 180 ? 1 : 0;
    return 'M' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) +
           'A' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2);
  }

  /* segs: [{role, state}] — state: on | dim */
  function ring(segs, size) {
    size = size || 40;
    var cx = 20, cy = 20, r = 16.4, sw = 4.2;
    var live = (segs || []).filter(function (s) { return s.state !== 'off'; });
    var out = '<svg class="role-ring" width="' + size + '" height="' + size + '" viewBox="0 0 40 40" aria-hidden="true" focusable="false">' +
      '<circle cx="20" cy="20" r="' + r + '" fill="none" stroke="' + TRACK + '" stroke-width="' + sw + '"/>';
    if (live.length) {
      var step = 360 / live.length;
      live.forEach(function (s, i) {
        var a0 = i * step + (live.length > 1 ? GAP_DEG / 2 : 0);
        var a1 = (i + 1) * step - (live.length > 1 ? GAP_DEG / 2 : 0);
        if (a1 <= a0) a1 = a0 + 1;
        out += '<path d="' + arc(cx, cy, r, a0, a1) + '" fill="none" stroke="' + (COLORS[s.role] || TRACK) +
               '" stroke-width="' + sw + '"' + (s.state === 'dim' ? ' opacity=".38"' : '') + '/>';
      });
    }
    out += '<image href="/egyptos-mark.png" x="11.2" y="11.2" width="17.6" height="17.6" preserveAspectRatio="xMidYMid meet"/>';
    out += '</svg>';
    return out;
  }

  function fmt(n) {
    try { return Number(n).toLocaleString('ar-EG'); } catch (e) { return String(n); }
  }

  /* نص تحت الاسم. المستوى بس في العلن؛ الرقم بيظهر لصاحبه في صفحة حسابه
     (العنصر اللي عليه data-score). الصيغ: 'level_only' أو 'level_and_score'. */
  var LEVEL_FORMAT = 'level_only';

  /* المستوى بيتحسب من النتيجة وقت العرض، مش محفوظ، فمستحيل يختلف عنها. */
  function levelOf(score) { return 1 + Math.floor(Math.max(0, Number(score) || 0) / 100); }

  function scoreText(card, withScore) {
    var level = (card.level != null) ? card.level : levelOf(card.score);
    var only = LEVEL_FORMAT === 'level_only' && !withScore;
    if (only) return 'مستوى ' + fmt(level);
    return 'مستوى ' + fmt(level) + ' · ' + fmt(Math.round(Number(card.score) || 0));
  }

  function fill(el, card) {
    var mark = el.querySelector('.role-mark');
    if (mark) mark.innerHTML = ring(card ? card.segs : [], el.getAttribute('data-size') || 40);
    var txt = el.querySelector('.role-score');
    if (txt) {
      if (card && card.score != null) {
        txt.textContent = scoreText(card, txt.hasAttribute('data-score'));
        txt.hidden = false;
      } else {
        txt.hidden = true;
      }
    }
  }

  function token() {
    try { return (window.SiteAuth && window.SiteAuth.token && window.SiteAuth.token()) || ''; } catch (e) { return ''; }
  }

  function paint(root) {
    var scope = root || document;
    /* الحلقة بترسم من حساب مربوط بس. لو مفيش حساب، مفيش حلقة ولا دايرة فاضية. */
    var nodes = Array.prototype.slice.call(scope.querySelectorAll('.role-person[data-user]')).filter(function (n) {
      return (n.getAttribute('data-user') || '').trim() !== '';
    });
    var ids = [];
    nodes.forEach(function (n) {
      var id = n.getAttribute('data-user');
      if (id && ids.indexOf(id) === -1) ids.push(id);
    });
    nodes.forEach(function (n) { if (!n.querySelector('.role-ring')) fill(n, null); });
    if (!ids.length) return Promise.resolve();

    var h = { apikey: K, 'Content-Type': 'application/json' };
    var t = token();
    if (t) h.Authorization = 'Bearer ' + t;
    return fetch(U + '/rest/v1/rpc/role_cards', {
      method: 'POST', headers: h, body: JSON.stringify({ p_users: ids })
    }).then(function (r) { return r.ok ? r.json() : []; }).then(function (rows) {
      var map = {};
      (rows || []).forEach(function (c) { map[c.user_id] = c; });
      nodes.forEach(function (n) { fill(n, map[n.getAttribute('data-user')] || null); });
    }).catch(function () {});
  }

  window.SiteRole = {
    colors: COLORS,
    ring: ring,
    paint: paint,
    html: function (userId, size) {
      if (!userId) return '';
      return '<span class="role-person" data-user="' + userId + '" data-size="' + (size || 40) + '">' +
             '<span class="role-mark">' + ring([], size) + '</span></span>';
    }
  };
})();
