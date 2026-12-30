/* نموذج رأي القارئ: الإرسال إلى قاعدة الموقع، والقراءة في admin.html.
   لا يُرسل شيء إلى بريد شخصي، ولا يُنشر شيء من هذا النموذج على الموقع. */
(function () {
  var S = window.Shelf;
  var form = document.getElementById('reader-form');
  if (!form || !S) return;

  var lang = (document.documentElement.lang || 'ar').slice(0, 2);
  var T = {
    ar: {
      sending: 'جارٍ الإرسال…',
      send: 'أرسل رأيي',
      ok: 'وصل رأيك إلى إدارة الموقع. شكرًا لك.',
      bad: 'تعذّر الإرسال. جرّب مرة أخرى.',
      short: 'اكتب رأيك أولًا.',
      name: 'اكتب اسمك.',
      rating: 'اختر تقييمك من خمس نجوم.',
      finished: 'قل لنا هل أكملت الفصل الأول.',
      net: 'تعذّر الوصول إلى الموقع. تأكد من الاتصال وجرّب مرة أخرى.'
    },
    en: {
      sending: 'Sending…',
      send: 'Send my reply',
      ok: 'Your reply reached the site administration. Thank you.',
      bad: 'Could not send. Please try again.',
      short: 'Write your opinion first.',
      name: 'Please write your name.',
      rating: 'Choose your rating from one to five.',
      finished: 'Tell us whether you finished the first chapter.',
      net: 'Could not reach the site. Check your connection and try again.'
    }
  }[lang] || null;
  if (!T) T = { sending: '…', send: '', ok: '', bad: '', short: '', name: '', rating: '', finished: '', net: '' };

  var box = document.getElementById('reader-msg');
  var thanks = document.getElementById('thanks');
  var btn = form.querySelector('button[type=submit]');
  var label = btn ? btn.textContent : '';

  function say(text, kind) {
    if (!box) return;
    box.textContent = text;
    box.className = 'form-msg' + (kind ? ' is-' + kind : '');
    box.hidden = false;
  }

  function code(err) {
    var m = String((err && err.message) || '');
    if (m.indexOf('name_required') > -1) return 'name';
    if (m.indexOf('note_too_short') > -1) return 'short';
    if (m.indexOf('bad_rating') > -1) return 'rating';
    if (/Failed to fetch|NetworkError|تعذّر الإرسال/.test(m)) return 'net';
    return 'bad';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (box) box.hidden = true;

    var fd = new FormData(form);
    var val = function (k) { return ((fd.get(k) || '') + '').trim(); };
    var body = val('opinion');
    var name = val('name');
    var rating = val('rating');

    if (name.length < 2) { say(T.name, 'err'); form.querySelector('[name=name]').focus(); return; }
    if (body.length < 3) { say(T.short, 'err'); form.querySelector('[name=opinion]').focus(); return; }
    if (!rating) { say(T.rating, 'err'); return; }
    if (!val('finished')) { say(T.finished, 'err'); return; }

    if (btn) { btn.disabled = true; btn.textContent = T.sending; }

    S.rpc('submit_reader_note', {
      p_name: name,
      p_email: val('email') || null,
      p_edition: val('edition') || null,
      p_finished: val('finished') || null,
      p_rating: parseInt(rating, 10),
      p_newsletter: val('newsletter') !== '',
      p_body: body,
      p_honeypot: val('_honey') || null
    }).then(function () {
      form.hidden = true;
      if (thanks) {
        thanks.hidden = false;
        thanks.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (btn) { btn.disabled = false; btn.textContent = label || T.send; }
    }).catch(function (err) {
      var k = code(err);
      say(T[k] || T.bad, 'err');
      if (btn) { btn.disabled = false; btn.textContent = label || T.send; }
    });
  });
})();
