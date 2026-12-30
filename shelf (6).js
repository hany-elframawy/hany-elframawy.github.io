/* رفّ القراء + روايتي — أدوات مشتركة */
(function () {
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';

  function headers(extra) {
    var h = { apikey: KEY, Authorization: 'Bearer ' + KEY };
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }

  async function get(path) {
    var r = await fetch(URL + '/rest/v1/' + path, { headers: headers() });
    if (!r.ok) throw new Error('تعذّر تحميل البيانات (' + r.status + ')');
    return r.json();
  }

  async function rpc(name, body) {
    var r = await fetch(URL + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });
    var text = await r.text();
    var data = null;
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!r.ok) {
      var msg = (data && (data.message || data.hint || data.details)) || ('تعذّر الإرسال (' + r.status + ')');
      throw new Error(msg);
    }
    return data;
  }

  async function getPage(path) {
    var r = await fetch(URL + '/rest/v1/' + path, { headers: headers({ Prefer: 'count=exact' }) });
    if (!r.ok) throw new Error('تعذّر تحميل البيانات (' + r.status + ')');
    var rows = await r.json();
    var total = null;
    var cr = r.headers.get('Content-Range') || r.headers.get('content-range') || '';
    if (cr.indexOf('/') > -1) {
      var t = cr.split('/')[1];
      if (t && t !== '*') total = parseInt(t, 10);
    }
    return { rows: rows, total: total };
  }

  /* تطبيع عربي/لاتيني للبحث */
  function norm(s) {
    return (s || '')
      .toLowerCase()
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[^a-z0-9\u0621-\u064a]+/g, ' ')
      .trim();
  }

  var AR = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
  function ar(n) {
    return String(n).replace(/[0-9]/g, function (d) { return AR[+d]; });
  }
  function arDec(v) {
    return ar((Math.round(v * 10) / 10).toFixed(1)).replace('.', '٫');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function stars(avg, big) {
    var pct = Math.max(0, Math.min(100, (avg / 5) * 100));
    var s = '★★★★★';
    return '<span class="stars' + (big ? ' lg' : '') + '" role="img" aria-label="' + arDec(avg) + ' من ٥">' +
      '<span class="fill" style="width:' + pct.toFixed(1) + '%">' + s + '</span>' + s + '</span>';
  }

  /* الغلاف البديل: علامة الموقع وحدها في نفس مقاس الغلاف.
     العنوان والمؤلف مكتوبان تحت البطاقة، فلا يُكرران داخل الصندوق. */
  function fallbackHtml(title, author) {
    return '<span class="fallback" title="' + esc(title || '') + '">' +
      '<img class="fb-logo" src="egyptos-mark.png" alt="" width="34" height="34" loading="lazy">' +
      '</span>';
  }

  function cover(url, title, author, cls) {
    var t = esc(title || ''), a = esc(author || '');
    if (!url) {
      return '<div class="shelf-cover is-placeholder ' + (cls || '') + '">' + fallbackHtml(title, author) + '</div>';
    }
    return '<div class="shelf-cover ' + (cls || '') + '" data-title="' + t + '" data-author="' + a + '">' +
      '<img src="' + esc(url) + '" alt="غلاف ' + t + '" loading="lazy">' +
      '</div>';
  }

  /* أي غلاف لا يُحمّل يُستبدل بعنوان الكتاب بدل أيقونة مكسورة */
  function coverFallbacks(root) {
    (root || document).querySelectorAll('.shelf-cover img').forEach(function (img) {
      img.addEventListener('error', function () {
        var box = img.parentNode;
        box.classList.add('is-placeholder');
        box.innerHTML = fallbackHtml(box.getAttribute('data-title') || '', box.getAttribute('data-author') || '');
      }, { once: true });
    });
  }

  var months = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return ar(d.getDate()) + ' ' + months[d.getMonth()] + ' ' + ar(d.getFullYear());
  }

  window.Shelf = {
    url: URL, key: KEY, get: get, getPage: getPage, rpc: rpc, norm: norm, ar: ar, arDec: arDec,
    esc: esc, stars: stars, cover: cover, coverFallbacks: coverFallbacks, fmtDate: fmtDate
  };
})();
