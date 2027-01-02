/* موسيقى الموقع: زر صغير، مقفول افتراضيًا، مش بيشتغل لوحده أبدًا،
   وبيفتكر اختيار الزائر بين الصفحات. الملف ما بيتحمّلش غير لما الزائر يشغّله. */
(function () {
  var KEY = 'site-music';        /* 'on' أو 'off' */
  var POS = 'site-music-pos';    /* آخر ثانية وصلها */
  var SRC = '/audio/calm-loop.mp3';

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'music-btn';
  btn.setAttribute('aria-label', 'موسيقى');
  btn.innerHTML = '<span aria-hidden="true">♪</span>';
  btn.style.cssText = 'position:fixed;inset-block-end:16px;inset-inline-start:16px;z-index:60;' +
    'width:38px;height:38px;border-radius:50%;border:1px solid #d9cdb6;background:#fffdf8;' +
    'color:#8a3b2a;font-size:1.05rem;line-height:1;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.08);' +
    'opacity:.85';

  var audio = null;

  function state() { try { return localStorage.getItem(KEY) || 'off'; } catch (e) { return 'off'; } }
  function setState(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  function pos() { var n = parseFloat(localStorage.getItem(POS) || '0'); return isFinite(n) ? n : 0; }
  function setPos(t) { try { localStorage.setItem(POS, String(t)); } catch (e) {} }

  function paint(on) {
    btn.style.background = on ? '#8a3b2a' : '#fffdf8';
    btn.style.color = on ? '#fff' : '#8a3b2a';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function ensure() {
    if (audio) return audio;
    audio = new Audio();
    audio.src = SRC;
    audio.loop = true;
    audio.preload = 'none';
    audio.volume = 0.35;
    window.__music = audio;
    audio.addEventListener('timeupdate', function () { if (audio.currentTime > 1) setPos(audio.currentTime); });
    return audio;
  }

  function play() {
    var a = ensure();
    var t = pos();
    if (t > 0 && Math.abs(a.currentTime - t) > 2) {
      try { a.currentTime = t; } catch (e) {}
    }
    var p = a.play();
    if (p && p.catch) {
      p.catch(function () {
        /* المتصفح رفض التشغيل التلقائي: بنستنى أول لمسة من الزائر */
        paint(false);
        var once = function () {
          document.removeEventListener('pointerdown', once);
          document.removeEventListener('keydown', once);
          if (state() === 'on') { a.play().then(function () { paint(true); }).catch(function () {}); }
        };
        document.addEventListener('pointerdown', once);
        document.addEventListener('keydown', once);
      });
    }
    paint(true);
  }

  function stop() {
    if (audio) { setPos(audio.currentTime); audio.pause(); }
    paint(false);
  }

  btn.addEventListener('click', function () {
    if (state() === 'on') { setState('off'); stop(); }
    else { setState('on'); play(); }
  });

  function mount() { if (!document.body.contains(btn)) document.body.appendChild(btn); paint(state() === 'on' && !!audio && !audio.paused); }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mount(); if (state() === 'on') play(); });
  else { mount(); if (state() === 'on') play(); }

  window.addEventListener('pagehide', function () { if (audio && !audio.paused) setPos(audio.currentTime); });
})();
