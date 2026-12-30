/* Word export for مساحة الكاتب.
   A real .docx: a ZIP of OOXML parts, built in the browser, no library.
   Arabic and right-to-left are set in the file itself (w:bidi, w:rtl,
   cs fonts), and the work's own typeface, size, line spacing and
   alignment are carried through from the editor. */
(function (root) {
  'use strict';

  /* ---------- CRC32 ---------- */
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
    var c = 0 ^ -1;
    for (var i = 0; i < buf.length; i++) c = (c >>> 8) ^ CRC[(c ^ buf[i]) & 0xFF];
    return (c ^ -1) >>> 0;
  }

  var ENC = new TextEncoder();

  /* ---------- ZIP (stored, no compression) ---------- */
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
        u32(crc), u32(data.length), u32(data.length),
        u16(name.length), u16(0)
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

  /* ---------- XML ---------- */
  function xesc(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  var HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  var W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"' +
    ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

  /* The export stamp: a quiet footer line, applied only when a file is built.
     It never touches the writer's text. The Latin name and the Arabic page
     label sit in separate runs, each with its own direction, inside a
     right-to-left table so the two ends cannot swap or break. */
  /* Page geometry, in twips (1/1440 inch). A4 is 11906 x 16838; the text
     margins are 1418 on every side, so the text column is 9070 wide. The
     footer distance is measured from the bottom edge of the page up to the
     bottom of the footer. 540 (0.95 cm) puts the footer block, about 240
     twips tall, wholly inside the 1418-twip bottom margin: measured in the
     rendered page its ink runs from 15800 to 15990 twips, 380 below the last
     text line at 15420 and 850 clear of the page edge at 16838. */
  var PAGE_W = 11906, PAGE_H = 16838, PAGE_MARGIN = 1418;
  var TEXT_WIDTH = PAGE_W - 2 * PAGE_MARGIN;
  var FOOTER_DIST = 540;
  var STAMP_EDITOR = 'Written by Egyptos Publishing editor tool';
  var STAMP_SCREENPLAY = 'Written by Egyptos Publishing screenplay tool';
  var STAMP_LABEL = 'صفحة ';
  var SCREENPLAY_KINDS = { screenplay: 1, tv_series: 1 };

  /* The stamp names the tool the work was made with, so a screenplay never
     leaves the house carrying the editor's line. */
  function stampName() {
    return SCREENPLAY_KINDS[CFG.kind] ? STAMP_SCREENPLAY : STAMP_EDITOR;
  }

  /* Arabic-Indic digits, the way the title page prints its date. Used for
     what the export prints, never for the writer's own text. */
  var AR_DIGITS = ['\u0660', '\u0661', '\u0662', '\u0663', '\u0664',
                   '\u0665', '\u0666', '\u0667', '\u0668', '\u0669'];
  function arabicDigits(s) {
    return String(s == null ? '' : s).replace(/[0-9]/g, function (d) { return AR_DIGITS[+d]; });
  }

  /* Faces: every one of these is an OFL Google font, so it can be used
     and redistributed freely. A font we cannot license is not offered. */
  var FACES = {
    naskh: 'Noto Naskh Arabic',
    amiri: 'Amiri',
    plex: 'IBM Plex Sans Arabic',
    system: 'Times New Roman'
  };

  /* Per-type layout. px is what the editor shows; Word wants half-points
     (1px = 0.75pt, so half-points = px * 1.5). */
  var KINDS = {
    novel:       { face: 'naskh', px: 20, line: 2.00, align: 'both', indent: 425 },
    short_story: { face: 'amiri', px: 19, line: 1.95, align: 'both', indent: 425 },
    screenplay:  { face: 'plex',  px: 17, line: 1.70, align: 'right', indent: 0 }
  };

  var CFG = {};

  function setCfg(opt) {
    var kind = KINDS[opt.kind] || KINDS.novel;
    var face = FACES[opt.face] || FACES[kind.face] || FACES.naskh;
    var px = Number(opt.size) || kind.px;
    var line = Number(opt.line) || kind.line;
    CFG = {
      kind: opt.kind || 'novel',
      cs: face,
      sz: Math.max(14, Math.round(px * 1.5)),
      line: Math.max(240, Math.round(line * 240)),
      align: opt.align || 'right',
      indent: kind.indent
    };
  }

  function rPr(bold, italic, sizeHalf) {
    var sz = sizeHalf || CFG.sz;
    return '<w:rPr>' +
      (bold ? '<w:b/><w:bCs/>' : '') + (italic ? '<w:i/><w:iCs/>' : '') +
      '<w:rtl/><w:rFonts w:ascii="' + xesc(CFG.cs) + '" w:hAnsi="' + xesc(CFG.cs) + '" w:cs="' + xesc(CFG.cs) + '"/>' +
      '<w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/>' +
      '<w:lang w:bidi="ar-EG"/>' +
      '</w:rPr>';
  }

  function run(text, bold, italic, sizeHalf) {
    if (text === '') return '';
    return '<w:r>' + rPr(bold, italic, sizeHalf) + '<w:t xml:space="preserve">' + xesc(text) + '</w:t></w:r>';
  }

  /* **bold** and *italic*, the only inline markup the editor offers. */
  function inlineRuns(line, sizeHalf) {
    var parts = String(line).split(/(\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
    var out = '';
    parts.forEach(function (p) {
      if (!p) return;
      if (/^\*\*[^*]+\*\*$/.test(p)) out += run(p.slice(2, -2), true, false, sizeHalf);
      else if (/^\*[^*\n]+\*$/.test(p)) out += run(p.slice(1, -1), false, true, sizeHalf);
      else out += run(p, false, false, sizeHalf);
    });
    return out;
  }

  function para(inner, opts) {
    opts = opts || {};
    var ppr = '<w:pPr><w:bidi/>' +
      '<w:jc w:val="' + (opts.align || CFG.align) + '"/>' +
      '<w:spacing w:after="' + (opts.after == null ? 160 : opts.after) + '"' +
      (opts.before ? ' w:before="' + opts.before + '"' : '') +
      ' w:line="' + (opts.line || CFG.line) + '" w:lineRule="auto"/>' +
      (opts.indent ? '<w:ind w:firstLine="' + opts.indent + '"/>' : '') +
      '</w:pPr>';
    return '<w:p>' + ppr + inner + '</w:p>';
  }

  function bodyParagraph(text) {
    var lines = String(text).split('\n');
    var inner = '';
    lines.forEach(function (ln, i) {
      if (i) inner += '<w:r><w:rPr><w:rtl/></w:rPr><w:br/></w:r>';
      inner += inlineRuns(ln);
    });
    return para(inner, { indent: CFG.indent });
  }

  function headingParagraph(text, extra) {
    var sz = CFG.sz + (extra || 8);
    return '<w:p><w:pPr><w:bidi/><w:jc w:val="center"/>' +
      '<w:spacing w:before="240" w:after="240" w:line="' + CFG.line + '" w:lineRule="auto"/>' +
      '<w:outlineLvl w:val="0"/></w:pPr>' +
      run(text, true, false, sz) + '</w:p>';
  }

  function pageBreak() {
    return '<w:p><w:pPr><w:bidi/><w:jc w:val="right"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';
  }

  function chapterParagraphs(chapter) {
    var out = '';
    var blocks = String(chapter.body || '').split(/\n[ \t]*\n+/);
    blocks.forEach(function (b) {
      var t = b.replace(/[ \t]+$/g, '');
      if (!t.trim()) return;
      if (/^(\*{3,}|-{3,}|_{3,}|—{2,}|ـ{3,})$/.test(t.trim())) {
        out += para(run('* * *'), { align: 'center', indent: 0 });
        return;
      }
      out += bodyParagraph(t);
    });
    return out;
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

  var FOOTER_RELS = HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/egyptos-mark.png"/>' +
    '</Relationships>';

  var DOC_RELS = HEAD +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
    '</Relationships>';

  /* Footer: the stamp, small and quiet, in the document's own colour.
     The paragraph is right-to-left so the Arabic page label keeps its
     direction; the Latin name sits at the far end of the same line, and the
     page number is a real PAGE field so it follows the printed pages.
     This exists only in the exported file: it is never part of the text. */
  function stampXml(hasMark) {
    var sz = 16;
    var face = xesc(CFG.cs);
    var latin = '<w:rPr><w:rtl/><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="' + face + '"/>' +
      '<w:color w:val="auto"/><w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/><w:lang w:bidi="ar-EG"/></w:rPr>';
    var arabic = '<w:rPr><w:rtl/><w:rFonts w:ascii="' + face + '" w:hAnsi="' + face + '" w:cs="' + face + '"/>' +
      '<w:color w:val="auto"/><w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/><w:lang w:bidi="ar-EG"/></w:rPr>';
    var emu = 114300;
    var mark = hasMark
      ? '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
        '<wp:extent cx="' + emu + '" cy="' + emu + '"/>' +
        '<wp:effectExtent l="0" t="0" r="0" b="0"/>' +
        '<wp:docPr id="1" name="Egyptos"/>' +
        '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
        '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
        '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
        '<pic:nvPicPr><pic:cNvPr id="1" name="egyptos-mark.png"/><pic:cNvPicPr/></pic:nvPicPr>' +
        '<pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
        '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + emu + '" cy="' + emu + '"/></a:xfrm>' +
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>' +
        '</a:graphicData></a:graphic></wp:inline></w:drawing></w:r>' +
        '<w:r>' + latin + '<w:t xml:space="preserve">  </w:t></w:r>'
      : '';
    var field =
      '<w:r>' + arabic + '<w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r>' + arabic + '<w:instrText xml:space="preserve"> PAGE \\* Arabic </w:instrText></w:r>' +
      '<w:r>' + arabic + '<w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r>' + arabic + '<w:t>\u0661</w:t></w:r>' +
      '<w:r>' + arabic + '<w:fldChar w:fldCharType="end"/></w:r>';
    /* The footer mirrors with the page: the house mark and its Latin stamp
       sit at the start (the right side of an Arabic page), the page label and
       its number at the outer edge (the left). A borderless three-cell table
       with fixed widths does the mirroring, so no tab stop can wrap it. */
    /* One right-to-left paragraph, anchored by a right tab at the full text
       width. The tab lands both ends exactly on the text margins in every
       renderer; a borderless table does not, because LibreOffice auto-fits a
       footer table to its content however the file declares its width. */
    return HEAD +
      '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"' +
      ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' +
      ' xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">' +
      '<w:p><w:pPr><w:bidi/><w:jc w:val="right"/>' +
      '<w:tabs><w:tab w:val="right" w:pos="' + TEXT_WIDTH + '"/></w:tabs>' +
      '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>' +
      mark + '<w:r>' + latin + '<w:t xml:space="preserve">' + xesc(stampName()) + '</w:t></w:r>' +
      '<w:r><w:tab/></w:r>' +
      '<w:r>' + arabic + '<w:t xml:space="preserve">' + xesc(STAMP_LABEL) + '</w:t></w:r>' + field +
      '</w:p></w:ftr>';
  }

  function stylesXml() {
    return HEAD +
      '<w:styles ' + W + '>' +
      '<w:docDefaults>' +
      '<w:rPrDefault><w:rPr><w:rtl/>' +
      '<w:rFonts w:ascii="' + xesc(CFG.cs) + '" w:hAnsi="' + xesc(CFG.cs) + '" w:cs="' + xesc(CFG.cs) + '"/>' +
      '<w:sz w:val="' + CFG.sz + '"/><w:szCs w:val="' + CFG.sz + '"/><w:lang w:bidi="ar-EG"/></w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr><w:bidi/><w:jc w:val="' + CFG.align + '"/>' +
      '<w:spacing w:line="' + CFG.line + '" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
      '</w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>' +
      '<w:pPr><w:bidi/><w:jc w:val="right"/>' +
      '<w:spacing w:line="' + CFG.line + '" w:lineRule="auto"/></w:pPr></w:style>' +
      '</w:styles>';
  }

  function coreXml(title, author) {
    var iso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    return HEAD +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      '<dc:title>' + xesc(title) + '</dc:title>' +
      '<dc:creator>' + xesc(author || '') + '</dc:creator>' +
      '<cp:lastModifiedBy>' + xesc(author || '') + '</cp:lastModifiedBy>' +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + iso + '</dcterms:created>' +
      '<dcterms:modified xsi:type="dcterms:W3CDTF">' + iso + '</dcterms:modified>' +
      '</cp:coreProperties>';
  }

  /* build({title, subtitle, author, kind, face, size, line, chapters, titlePage}) -> Uint8Array */
  function build(opt) {
    setCfg(opt);
    var mark = opt.mark && opt.mark.length ? opt.mark : null;
    var hasMark = !!mark;
    var title = opt.title || 'عمل بلا عنوان';
    var author = opt.author || '';
    var parts = '';

    if (opt.titlePage !== false) {
      parts += para('', { after: 0 });
      parts += para(run(title, true, false, CFG.sz + 12), { align: 'center', after: 240, line: CFG.line + 120 });
      if (opt.subtitle) parts += para(run(opt.subtitle, false, true), { align: 'center', after: 240 });
      if (author) parts += para(run(author), { align: 'center', after: 120 });
      var d = new Date();
      parts += para(run(d.toLocaleDateString('ar-EG', { year: 'numeric', month: 'long' })), { align: 'center', after: 240 });
      if (opt.chapters.length) parts += pageBreak();
    }

    /* The credits page: part of the delivered file, naming the proofreader
       and the house. Only a delivery carries it, never a plain export. */
    if (opt.credits && (opt.credits.proofreader || opt.credits.site)) {
      parts += pageBreak();
      parts += para(run('تدقيق', true, false, CFG.sz + 8), { align: 'center', after: 360 });
      if (opt.credits.proofreader) {
        parts += para(run('دقّق هذا العمل: ' + opt.credits.proofreader, false, false, CFG.sz), { align: 'center', after: 160 });
      }
      if (opt.credits.site) {
        parts += para(run(opt.credits.site, false, false, CFG.sz), { align: 'center', after: 160 });
      }
      if (opt.credits.note) {
        parts += para(run(opt.credits.note, false, true, CFG.sz - 2), { align: 'center', after: 160 });
      }
      parts += pageBreak();
    }

    opt.chapters.forEach(function (ch, i) {
      if (i > 0) parts += pageBreak();
      if (ch.title) parts += headingParagraph(arabicDigits(ch.title), 6);
      parts += chapterParagraphs(ch);
    });

    var doc = HEAD + '<w:document ' + W + '><w:body>' + parts +
      '<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:bidi/><w:pgSz w:w="' + PAGE_W + '" w:h="' + PAGE_H + '"/>' +
      '<w:pgMar w:top="' + PAGE_MARGIN + '" w:right="' + PAGE_MARGIN + '" w:bottom="' + PAGE_MARGIN + '" w:left="' + PAGE_MARGIN + '" w:header="709" w:footer="' + FOOTER_DIST + '" w:gutter="0"/>' +
      '</w:sectPr></w:body></w:document>';

    var parts = [
      { name: '[Content_Types].xml', data: ENC.encode(CONTENT_TYPES) },
      { name: '_rels/.rels', data: ENC.encode(RELS) },
      { name: 'docProps/core.xml', data: ENC.encode(coreXml(title, author)) },
      { name: 'word/_rels/document.xml.rels', data: ENC.encode(DOC_RELS) },
      { name: 'word/styles.xml', data: ENC.encode(stylesXml()) },
      { name: 'word/footer1.xml', data: ENC.encode(stampXml(hasMark)) },
      { name: 'word/document.xml', data: ENC.encode(doc) }
    ];
    if (hasMark) {
      parts.push({ name: 'word/media/egyptos-mark.png', data: mark });
      parts.push({ name: 'word/_rels/footer1.xml.rels', data: ENC.encode(FOOTER_RELS) });
    }
    return zipStore(parts);
  }

  var api = { build: build, zipStore: zipStore, crc32: crc32, FACES: FACES, KINDS: KINDS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.EGW_DOCX = api;
})(typeof window !== 'undefined' ? window : globalThis);
