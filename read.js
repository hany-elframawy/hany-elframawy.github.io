/* قسم «إقرأ» — المرحلة الأولى: رفع العمل ومراجعته قبل الظهور */
(function () {
  var URL = 'https://yjvwpdsirrdfumobttne.supabase.co';
  var KEY = 'sb_publishable_SVaffho9HRdfXtNFwbSePQ_ZhWsmi8J';
  var PDF = 'application/pdf';
  var MAX = 20 * 1024 * 1024;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ---------- الأعمال المعتمدة ---------- */
  var list = document.getElementById('rd-list');
  if (list) {
    fetch(URL + '/rest/v1/reading_works?select=id,user_id,author_name,work_title,work_type,word_count,printed,buy_url,blurb,created_at&order=created_at.desc&limit=60', {
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY }
    }).then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        if (!rows || !rows.length) {
          list.innerHTML = '<p class="hint">لسه مفيش أعمال معتمدة. أول عمل يوصل ويعتمد هيظهر هنا.</p>';
          return;
        }
        list.innerHTML = '<div class="rd-list">' + rows.map(function (w) {
          var meta = [w.work_type, w.word_count ? (w.word_count.toLocaleString('ar-EG') + ' كلمة') : '',
            w.printed === 'paper' ? 'مطبوع ورقيًا' : (w.printed === 'digital' ? 'منشور رقميًا' : 'غير مطبوع')]
            .filter(Boolean).join(' · ');
          return '<article class="rd-card">' +
            '<h3>' + esc(w.work_title) + '</h3>' +
            '<p class="rd-meta">' + (w.user_id
              ? '<span class="role-person" data-user="' + esc(w.user_id) + '" data-size="30"><span class="role-mark"></span><span class="role-person-txt"><span>' + esc(w.author_name) + '</span><span class="role-score" hidden></span></span></span>'
              : esc(w.author_name)) + (meta ? ' — ' + esc(meta) : '') + '</p>' +
            (w.blurb ? '<p>' + esc(w.blurb) + '</p>' : '') +
            (w.buy_url ? '<p><a href="' + esc(w.buy_url) + '" rel="nofollow noopener" target="_blank">اقرأ أو اشتري من المصدر</a></p>' : '') +
            '</article>';
        }).join('') + '</div>';
        if (window.SiteRole) window.SiteRole.paint(list);
      })
      .catch(function () { list.innerHTML = '<p class="hint">تعذّر تحميل القائمة الآن.</p>'; });
  }

  /* ---------- رفع العمل ---------- */
  var form = document.getElementById('rd-form');
  if (!form) return;
  var msg = document.getElementById('rd-msg');
  var btn = document.getElementById('rd-send');

  function say(text, bad) {
    msg.hidden = false;
    msg.textContent = text;
    msg.style.borderColor = bad ? '#a33' : '';
    msg.style.color = bad ? '#a33' : '';
  }

  function isPdf(file) {
    return file && (file.type === PDF || /\.pdf$/i.test(file.name || ''));
  }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (btn.disabled) return;

    var file = document.getElementById('rd-file').files[0];
    if (!isPdf(file)) return say('العمل لازم يكون ملف PDF.', true);
    if (file.size > MAX) return say('حجم الملف أكبر من ٢٠ ميجا. صغّر الملف وحاول تاني.', true);
    if (document.getElementById('rd-site').value) return say('تعذّر إرسال النموذج. حدّث الصفحة وحاول تاني.', true);

    var author = document.getElementById('rd-author').value.trim();
    var title = document.getElementById('rd-title').value.trim();
    var email = document.getElementById('rd-email').value.trim();
    var blurb = document.getElementById('rd-blurb').value.trim();
    if (!author || !title || !email || !blurb) return say('كمّل اسم الكاتب واسم العمل والنبذة والإيميل.', true);

    var path = uuid() + '/work-' + Date.now() + '.pdf';
    btn.disabled = true;
    say('جارٍ رفع الملف…');

    try {
      var up = await fetch(URL + '/storage/v1/object/reading/' + path, {
        method: 'POST',
        headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': PDF, 'x-upsert': 'false' },
        body: file
      });
      if (!up.ok) {
        var t = await up.text();
        throw new Error('رفع الملف (' + up.status + '): ' + t.slice(0, 120));
      }
    } catch (err) {
      btn.disabled = false;
      return say('ما وصلش الملف: ' + err.message, true);
    }

    say('جارٍ تسجيل العمل…');
    var body = {
      p_author: author,
      p_title: title,
      p_type: document.getElementById('rd-type').value,
      p_words: parseInt(document.getElementById('rd-words').value, 10) || null,
      p_printed: document.getElementById('rd-printed').value,
      p_buy: document.getElementById('rd-buy').value.trim() || null,
      p_blurb: blurb,
      p_email: email,
      p_phone: document.getElementById('rd-phone').value.trim() || null,
      p_country: document.getElementById('rd-country').value.trim() || null,
      p_file_path: path,
      p_file_name: file.name,
      p_honeypot: ''
    };

    try {
      var r = await fetch(URL + '/rest/v1/rpc/submit_reading_work', {
        method: 'POST',
        headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!r.ok) {
        var d = await r.text();
        throw new Error(d.slice(0, 160));
      }
    } catch (err) {
      btn.disabled = false;
      return say('الملف وصل لكن تسجيل العمل فشل: ' + err.message, true);
    }

    form.reset();
    btn.disabled = false;
    say('وصل عملك. مش هيظهر لأي حد قبل اعتماد الإدارة. الإيميل اللي كتبته محفوظ عند الإدارة للتواصل.');
  });
})();
