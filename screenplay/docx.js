/* تصدير وورد (.docx) للسيناريو — ZIP من غير مكتبات.
   العربي والاتجاه متكتوبين في الملف نفسه (w:bidi, w:rtl, خط الـcs)،
   وكل عنصر له هامشه زي ما هو على الشاشة، بالعكس (الهامش من اليمين). */
(function (root) {
  'use strict';

  var CRC = (function () {
    var t = new Int32Array(256), c, n, k;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })();

  function crc32(buf) {
    var c = -1;
    for (var i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC[(c ^ buf[i]) & 0xFF];
    return (c ^ -1) >>> 0;
  }

  var ENC = new TextEncoder();

  function zipStore(files) {
    var chunks = [], central = [], offset = 0;
    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() / 2)) & 0xFFFF;
    var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

    function u16(v) { return [v & 0xFF, (v >>> 8) & 0xFF]; }
    function u32(v) { return [v & 0xFF, (v >>> 8) & 0xFF, (v >>> 16) & 0xFF, (v >>> 24) & 0xFF]; }

    files.forEach(function (f) {
      var name = ENC.encode(f.name);
      var data = f.data;
      var crc = crc32(data);
      var local = [].concat(
        u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0)
      );
      chunks.push(new Uint8Array(local), name, data);
      central.push([].concat(
        u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(crc), u32(data.length), u32(data.length),
        u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset)
      ), name);
      offset += local.length + name.length + data.length;
    });

    var cdStart = offset, cdSize = 0;
    central.forEach(function (c) {
      var b = c instanceof Uint8Array ? c : new Uint8Array(c);
      chunks.push(b);
      cdSize += b.length;
    });
    chunks.push(new Uint8Array([].concat(
      u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
      u32(cdSize), u32(cdStart), u16(0)
    )));

    var total = 0;
    chunks.forEach(function (c) { total += c.length; });
    var out = new Uint8Array(total), p = 0;
    chunks.forEach(function (c) { out.set(c, p); p += c.length; });
    return out;
  }

  function xesc(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  var HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  var W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

  /* الخطوط: لاتيني آلة كاتبة، وعربي نسخ ويندوز. لو Traditional Arabic
     مش موجود، وورد بيبدّله بخط عربي عنده، والنص بيفضل سليم. */
  var F_LAT = 'Courier New';
  var F_AR = 'Traditional Arabic';
  /* ختم الدار في التذييل: sans زي اللي في الـPDF، بخط موجود على ويندوز وماك
     عشان ما يتستبدلش بخط تاني عند اللي بيقرا الملف. */
  var F_FOOT = 'Arial';
  var SZ = 24;      /* نصف بوينت: 12pt لاتيني */
  var SZ_AR = 28;   /* 14pt عربي */
  var LINE = 288;   /* 1.2 */

  /* هامش من اليمين بالـtwips، وكل عنصر زي هندسته على الشاشة */
  var EL = {
    scene: { bold: true, before: 280, after: 60, right: 0, left: 0 },
    action: { bold: false, before: 60, after: 60, right: 0, left: 0 },
    character: { bold: true, before: 200, after: 0, right: 2600, left: 0 },
    parenthetical: { bold: false, italic: true, before: 0, after: 0, right: 2100, left: 0 },
    dialogue: { bold: false, before: 0, after: 140, right: 1500, left: 1300 },
    transition: { bold: true, before: 200, after: 120, right: 0, left: 0, align: 'end' },
    shot: { bold: true, before: 160, after: 100, right: 0, left: 0 }
  };

  function rPr(bold, italic) {
    return '<w:rPr>' +
      (bold ? '<w:b/><w:bCs/>' : '') + (italic ? '<w:i/><w:iCs/>' : '') +
      '<w:rtl/>' +
      '<w:rFonts w:ascii="' + F_LAT + '" w:hAnsi="' + F_LAT + '" w:cs="' + F_AR + '"/>' +
      '<w:sz w:val="' + SZ + '"/><w:szCs w:val="' + SZ_AR + '"/>' +
      '</w:rPr>';
  }

  function run(text, bold, italic) {
    if (text === '') return '';
    return '<w:r>' + rPr(bold, italic) + '<w:t xml:space="preserve">' + xesc(text) + '</w:t></w:r>';
  }

  function para(text, el, opts) {
    opts = opts || {};
    var e = el || EL.action;
    var ppr = '<w:pPr>' + (opts.ltr ? '' : '<w:bidi/>') +
      '<w:jc w:val="' + (opts.align || e.align || 'start') + '"/>' +
      '<w:spacing w:before="' + (opts.before == null ? (e.before || 0) : opts.before) + '"' +
      ' w:after="' + (opts.after == null ? (e.after || 0) : opts.after) + '"' +
      ' w:line="' + LINE + '" w:lineRule="auto"/>' +
      (e.right || e.left ? '<w:ind w:start="' + (e.right || 0) + '" w:end="' + (e.left || 0) + '"/>' : '') +
      (opts.pageBreak ? '<w:pageBreakBefore/>' : '') +
      '</w:pPr>';
    return '<w:p>' + ppr + run(text, opts.bold != null ? opts.bold : e.bold, opts.italic != null ? opts.italic : e.italic) + '</w:p>';
  }

  function pageBreak() {
    return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  }

  var CONTENT_TYPES = HEAD +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
    '</Types>';

  var RELS = HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
    '</Relationships>';

  var DOC_RELS = HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
    '</Relationships>';

  function stylesXml() {
    return HEAD +
      '<w:styles ' + W + '>' +
      '<w:docDefaults>' +
      '<w:rPrDefault><w:rPr><w:rtl/>' +
      '<w:rFonts w:ascii="' + F_LAT + '" w:hAnsi="' + F_LAT + '" w:cs="' + F_AR + '"/>' +
      '<w:sz w:val="' + SZ + '"/><w:szCs w:val="' + SZ_AR + '"/><w:lang w:bidi="ar-EG"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:bidi/><w:jc w:val="start"/>' +
      '<w:spacing w:line="' + LINE + '" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
      '</w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
      '</w:styles>';
  }

  /* صورة العلامة في التذييل: inline drawing بعلاقة مع الصورة نفسها */
  function markDrawing(cx, cy, rid) {
    return '<w:drawing>' +
      '<wp:inline distT="0" distB="0" distL="0" distR="0" ' +
      'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
      '<wp:extent cx="' + cx + '" cy="' + cy + '"/>' +
      '<wp:docPr id="1" name="Egyptos mark"/>' +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
      '<pic:nvPicPr><pic:cNvPr id="1" name="Egyptos mark"/><pic:cNvPicPr/></pic:nvPicPr>' +
      '<pic:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
      '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm>' +
      '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>' +
      '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>';
  }

  var FOOTER_RELS = HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/mark-stamp.png"/>' +
    '</Relationships>';

  /* ختم الدار في هامش كل صفحة: العلامة، وبعدها الجملة، وبعدها رقم الصفحة.
     الجملة جاية من core.js (SP.STAMP)، مش مكتوبة هنا تاني. */
  function footerXml(STAMP, hasMark) {
    var rpr = '<w:rPr><w:rtl w:val="0"/><w:rFonts w:ascii="' + F_FOOT + '" w:hAnsi="' + F_FOOT + '" w:cs="' + F_AR + '"/>' +
      '<w:sz w:val="16"/><w:szCs w:val="16"/><w:color w:val="666666"/></w:rPr>';
    var fld = function (instr) {
      return '<w:fldSimple w:instr=" ' + instr + ' "><w:r>' + rpr + '<w:t>1</w:t></w:r></w:fldSimple>';
    };
    /* الختم في وسط الصفحة، ورقم الصفحة على الطرف الشمال: تاب وسط عند نص عرض النص */
    var half = 4706; /* نص عرض النص 9412 تويب ÷ ٢ */
    return HEAD +
      '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<w:p><w:pPr><w:bidi w:val="0"/><w:jc w:val="left"/>' +
      '<w:tabs><w:tab w:val="center" w:pos="' + half + '"/></w:tabs>' +
      '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
      fld('PAGE') +
      '<w:r>' + rpr + '<w:t xml:space="preserve"> / </w:t></w:r>' +
      fld('NUMPAGES') +
      '<w:r><w:tab/></w:r>' +
      (hasMark ? '<w:r>' + markDrawing(81636, 107950, 'rId1') + '</w:r>' +
        '<w:r>' + rpr + '<w:t xml:space="preserve">  </w:t></w:r>' : '') +
      '<w:r>' + rpr + '<w:t xml:space="preserve">' + xesc(STAMP) + '</w:t></w:r>' +
      '</w:p></w:ftr>';
  }

  function coreXml(title, author) {
    var iso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    return HEAD +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + xesc(title) + '</dc:title>' +
      '<dc:creator>' + xesc(author || '') + '</dc:creator>' +
      '<dc:publisher>Egyptos Publishing</dc:publisher>' +
      '<cp:lastModifiedBy>' + xesc(author || '') + '</cp:lastModifiedBy>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + iso + '</dcterms:created>' +
      '<dcterms:modified xsi:type="dcterms:W3CDTF">' + iso + '</dcterms:modified>' +
      '</cp:coreProperties>';
  }

  /* build({project, episodes, numbering}) -> Uint8Array */
  function build(opt) {
    var p = opt.project || {};
    var title = p.title || 'بلا عنوان';
    var author = p.author || '';
    var body = '';

    /* صفحة العنوان */
    body += para('', EL.action, { before: 1200, after: 0 });
    body += para(title, EL.action, { align: 'center', bold: true, before: 0, after: 240 });
    if (author) body += para(author, EL.action, { align: 'center', bold: false, before: 0, after: 120 });
    body += para(p.draft || 'المسودة الأولى', EL.action, { align: 'center', bold: false, before: 0, after: 120 });
    if (p.date) body += para(p.date, EL.action, { align: 'center', bold: false, before: 0, after: 0 });
    body += pageBreak();

    /* صفحة الحقوق: بتتحط في النسخة اللي رجعت من التدقيق بس،
       وبتسمّي المدقق والموقع. من غيرها الملف زي أي تصدير عادي. */
    if (opt.credits) {
      var cr = opt.credits;
      body += para('', EL.action, { before: 1200, after: 0 });
      body += para('حقوق العمل', EL.action, { align: 'center', bold: true, before: 0, after: 240 });
      if (cr.title) body += para(cr.title, EL.action, { align: 'center', bold: false, before: 0, after: 120 });
      if (cr.author) body += para(cr.author, EL.action, { align: 'center', bold: false, before: 0, after: 120 });
      body += para(cr.note || 'تدقيق لغوي', EL.action, { align: 'center', bold: false, before: 120, after: 120 });
      if (cr.proofreader) body += para('تدقيق: ' + cr.proofreader, EL.action, { align: 'center', bold: false, before: 0, after: 120 });
      if (cr.site) body += para(cr.site, EL.action, { align: 'center', bold: false, before: 0, after: 120, ltr: true });
      body += pageBreak();
    }

    (opt.episodes || []).forEach(function (ep, epIndex) {
      if (epIndex > 0) body += pageBreak();
      if (p.kind === 'series') {
        body += para(ep.title || ('الحلقة ' + (epIndex + 1)), EL.action, { align: 'center', bold: true, before: 240, after: 240 });
      }
      var sceneNo = 0;
      (ep.blocks || []).forEach(function (b) {
        var text = String(b.text || '').replace(/\s+$/, '');
        if (!text.trim()) return;
        if (b.type === 'scene') {
          sceneNo++;
          var num = opt.numbering === false ? '' : sceneNo + '. ';
          body += para(num + text, EL.scene);
          return;
        }
        if (b.type === 'parenthetical') {
          text = '(' + text.replace(/^[\(（]\s*/, '').replace(/\s*[\)）]$/, '') + ')';
        }
        body += para(text, EL[b.type] || EL.action, { ltr: b.dir === 'ltr' });
      });
    });

    var stamp = opt.stamp || (root.SP && root.SP.STAMP) || '';
    var mark = opt.mark || null;   /* بايتات صورة العلامة، اختيارية */
    var doc = HEAD + '<w:document ' + W + ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>' + body +
      '<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:bidi/><w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1361" w:right="1247" w:bottom="1361" w:left="1247" w:header="709" w:footer="709" w:gutter="0"/>' +
      '</w:sectPr></w:body></w:document>';

    var parts = [
      { name: '[Content_Types].xml', data: ENC.encode(CONTENT_TYPES) },
      { name: '_rels/.rels', data: ENC.encode(RELS) },
      { name: 'docProps/core.xml', data: ENC.encode(coreXml(title, author)) },
      { name: 'word/_rels/document.xml.rels', data: ENC.encode(DOC_RELS) },
      { name: 'word/styles.xml', data: ENC.encode(stylesXml()) },
      { name: 'word/footer1.xml', data: ENC.encode(footerXml(stamp, !!mark)) },
      { name: 'word/_rels/footer1.xml.rels', data: ENC.encode(FOOTER_RELS) },
      { name: 'word/document.xml', data: ENC.encode(doc) }
    ];
    if (mark) parts.push({ name: 'word/media/mark-stamp.png', data: mark });
    return zipStore(parts);
  }

  var api = { build: build, zipStore: zipStore, crc32: crc32 };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SP_DOCX = api;
})(typeof window !== 'undefined' ? window : globalThis);
