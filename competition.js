(function () {
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var PENDING = 'بانتظار قرار الإدارة';
  var nf = new Intl.NumberFormat('ar-EG');

  function row(place, amount, currency) {
    return '<div class="prize-row"><span>المركز ' + place + '</span><strong>' +
      nf.format(amount) + ' ' + (currency === 'EGP' ? 'جنيهًا' : currency) + '</strong></div>';
  }

  function render(s) {
    var box = document.getElementById('comp-prizes');
    if (!box) return;
    var places = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'];
    var out = '';
    for (var i = 0; i < 5; i++) {
      var v = s['prize_' + (i + 1)];
      if (typeof v === 'number' && v > 0) out += row(places[i], v, s.currency);
    }
    box.innerHTML = out || '<p class="hint">' + PENDING + '</p>';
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

  fetch(URL + '/rest/v1/competition_settings?select=*&id=eq.1', {
    headers: { apikey: KEY, Authorization: 'Bearer ' + KEY }
  }).then(function (r) { return r.ok ? r.json() : null; })
    .then(function (rows) { if (rows && rows.length) render(rows[0]); })
    .catch(function () {});
})();
