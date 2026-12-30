import json, re, pathlib

# Run from anywhere: the site root is this script's parent (tools/) or its own
# directory if it is copied next to the pages.
SITE = pathlib.Path(__file__).resolve().parent
if not (SITE / 'index.html').exists():
    SITE = SITE.parent

# One source of truth for the domain: domain.conf at the site root.
# (It used to be a second hardcoded copy, which is how a site ends up
#  half-migrated on the day the domain changes.)
_dom = SITE / 'domain.conf'
BASE = ((_dom.read_text(encoding='utf-8').strip().rstrip('/') + '/') if _dom.exists()
        else 'https://hany-elframawy.github.io/')
print('site:', SITE, '| base:', BASE)

# ---- reuse Organization + Person nodes from terms.html so they never drift
terms = (SITE/'terms.html').read_text(encoding='utf-8')
m = re.search(r'<script type="application/ld\+json">(.*?)</script>', terms, re.S)
graph = json.loads(m.group(1))['@graph']
print('terms nodes:', [n.get('@type') for n in graph])
keep = [n for n in graph if n.get('@type') in ('Organization', 'Person', 'WebSite')]

FAV = '''<link rel="icon" href="favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="icon-32.png">
<link rel="icon" type="image/png" sizes="48x48" href="icon-48.png">
<link rel="apple-touch-icon" href="apple-touch-icon.png">'''

FONTS_AR = '''<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Amiri:ital,wght@0,400;0,700;1,400&family=Noto+Naskh+Arabic:wght@400;500;600&display=swap" rel="stylesheet">'''
FONTS_LAT = '''<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;1,400&family=EB+Garamond:ital,wght@0,400;0,500;1,400&display=swap" rel="stylesheet">'''

FOUNDER = {
 'ar': '''  <section id="founder" class="founder">
    <div class="wrap">
      <h2>المؤسس</h2>
      <div class="founder-grid">
        <div class="founder-photo"><span>مكان الصورة<br><bdi dir="ltr">1200 × 1600</bdi></span></div>
        <div class="founder-body">
          <h3>هاني الفرماوي</h3>
          <p>كاتب فانتازيا وتاريخ وغموض، ومؤسس Egyptos Publishing. كتب «يويافرينيا: محظية يوشيوارا» الصادرة عن دار تنوين للنشر، و«مخطوطة العشاء الأخير» التي تدور في الإسكندرية سنة ٢٥٠ ميلادية وصدرت بالعربية والإنجليزية والفرنسية والألمانية والإسبانية والإيطالية، و«الماركيز» (٢٠٢٦). أسّس Egyptos Publishing لنشر رواياته وبيعها للقارئ مباشرة.</p>
        </div>
      </div>
    </div>
  </section>''',
 'en': '''  <section id="founder" class="founder">
    <div class="wrap">
      <h2>Founder</h2>
      <div class="founder-grid">
        <div class="founder-photo"><span>Photo slot<br><bdi dir="ltr">1200 &times; 1600</bdi></span></div>
        <div class="founder-body">
          <h3>Hany Elframawy</h3>
          <p>Egyptian novelist and screenwriter, and the founder of Egyptos Publishing. He is the author of <em>Yoyafrenia: Concubine of Yoshiwara</em> (Tanween Publishing House), <em>The Codex of the Last Supper</em>, set in Alexandria in 250 AD and published in Arabic, English, French, German, Spanish and Italian, and <em>The Marquis</em> (2026). He founded Egyptos Publishing to publish his novels and sell them directly to readers.</p>
        </div>
      </div>
    </div>
  </section>''',
 'es': '''  <section id="founder" class="founder">
    <div class="wrap">
      <h2>Fundador</h2>
      <div class="founder-grid">
        <div class="founder-photo"><span>Espacio para la foto<br><bdi dir="ltr">1200 &times; 1600</bdi></span></div>
        <div class="founder-body">
          <h3>Hany Elframawy</h3>
          <p>Escritor y guionista egipcio, y fundador de Egyptos Publishing. Es autor de <em>Yoyafrenia</em> (editorial Tanween), <em>El Códice de la Última Cena</em>, ambientada en Alejandría en el año 250 d.C. y publicada en árabe, inglés, francés, alemán, español e italiano, y «الماركيز» (2026). Fundó Egyptos Publishing para publicar sus novelas y venderlas directamente a los lectores.</p>
        </div>
      </div>
    </div>
  </section>''',
}

C = {}

C['ar'] = dict(
 lang='ar', dir='rtl', fname='services.html', bodycls='',
 title='خدمات النشر — Egyptos Publishing | هاني الفرماوي',
 desc='أمازون لا يطبع الكتاب العربي ورقياً: كيندل فقط. ثلاث باقات لنشر كتابك العربي: نسخة رقمية تعمل، وملف جاهز للطبع، وحضور للمؤلف حول الكتاب.',
 ogdesc='أمازون لا يطبع الكتاب العربي ورقياً. ثلاث باقات: كيندل، والكاتب الكامل، والإصدار الدولي.',
 kicker='Egyptos Publishing · خدمات النشر',
 h1='كتابك العربي، منشوراً كما ينبغي',
 lede='تنضيد عربي، وملف يعمل على أمازون كيندل، وملف جاهز لأي مطبعة، وحضور للكتاب والمؤلف حوله. ثلاث باقات، والشروط تُتفق عليها مباشرة.',
 navlabel='خدمات النشر', navhref='services.html',
 truth_h2='أولاً، الحقيقة قبل أي شيء',
 claim='أمازون لا يطبع الكتاب العربي ورقياً.',
 truth_ps=['خدمة النشر الذاتي عند أمازون (KDP) تقبل اللغة العربية في نسخة كيندل الرقمية فقط. والنص العربي المرفوع بهذه الصفة لا يمكن تحويله إلى كتاب ورقي.',
  'من يبيعك «نشر كتابك على أمازون» دون أن يذكر لك هذه الجملة يتركك تكتشفها في اللحظة التي ترفع فيها ملفك: الكتاب يُقبل رقمياً، ولا ورق. أقولها لك قبل أن تدفع شيئاً: الكتاب العربي على أمازون يبقى رقمياً، والورقي له طريق آخر نرتّبه على انفراد.',
  'ما أقدّمه يبدأ من هذه الحقيقة: أن يوجد كتابك بصورة صحيحة في الصيغة التي تقبل العربية، وأن يوجد ملف جاهز لأي مطبعة تختارها، وأن يوجد حول الكتاب ما يجعل القارئ يجده.'],
 packs_h2='الباقات',
 packs_note='ما يشمله كل مستوى، والمدة التي يستغرقها العمل.',
 packs=[
   dict(days='٥ أيام', name='كيندل', items=[
     'تنضيد عربي من اليمين إلى اليسار، بخطوط تصلح للقراءة الطويلة',
     'فهرس يعمل داخل الكتاب',
     'غلاف للنسخة الرقمية',
     '٧ كلمات مفتاحية و٣ تصنيفات على أمازون',
     'ملف EPUB مُختبَر قبل الرفع']),
   dict(days='١٢ يوماً', name='الكاتب الكامل', items=[
     'كل ما في باقة كيندل',
     'ملف PDF جاهز للطبع',
     'صفحة مؤلف على أمازون',
     'سجل الكتاب على Goodreads، منظّماً ومصحّحاً',
     'صفحة للكتاب على أبجد',
     'وصف للكتاب بالعربية والإنجليزية']),
   dict(days='', name='الإصدار الدولي', items=[
     'كل ما في باقة الكاتب الكامل',
     'ترجمة الكتاب إلى لغة ثانية',
     'إصدار منفصل بتلك اللغة']),
 ],
 terms='الشروط: التفاصيل والمدة وما يستحق الدفع ومتى، تُتفق عليها مباشرة قبل البدء.',
 need_h2='ما أحتاجه منك قبل البدء',
 need_items=['المخطوطة النهائية، ملف Word أو PDF.',
   'وصف الكتاب كما تريده أن يُقرأ في المتجر.',
   'الغلاف إن كان جاهزاً، وإن لم يكن نتفق على غلاف.',
   'الاسم الذي يُنشر به الكتاب.'],
 give_h2='ما تستلمه في النهاية',
 give_p='ملف EPUB يعمل على كيندل، وملف PDF جاهز للطبع، وبيانات الكتاب كاملة في ملف واحد: الوصف، والكلمات المفتاحية، والتصنيفات. الملفات والحقوق تبقى لك.',
 pub_h2='عرض الرواية على الناشرين المصريين',
 pub_lead='هذه الصفحة قالت في أولها إن أمازون لا يطبع الكتاب العربي ورقياً، وإن للورق طريقاً آخر. هذا هو الطريق: أن تُعرَض روايتك على ناشر مصري يُصدر ورقياً، بعقد بينك وبينه مباشرة.',
 pub_what_h='ما يُقدَّم',
 pub_what=['ملف تقديم كامل: ملخّص الرواية، ونبذة عنك، ومقتطف منها، وخطاب تقديم بالشكل الذي يطلبه كل ناشر.',
   'تقديم الرواية إلى الناشرين الذين يقبلون التقديم في وقتها.',
   'متابعة حتى يصل جواب: قبول أو رفض، لا صمت.'],
 pub_not_h='ما ليس منه',
 pub_not=['ليس ضماناً بالقبول. القبول قرار الناشر وحده، ويقوم على جودة العمل ومعايير النشر عنده.',
   'ليس وساطة في القرار ولا نفوذاً فيه.',
   'ليس عقداً مع الناشر باسمك. العقد بينك وبين الناشر مباشرة.',
   'ليس أجراً من الناشر. ما يُدفع مقابل هذا العمل يُتفق عليه معك وحدك قبل البدء.'],
 pub_mid='أنا الوسيط في التقديم وحده: أرسل العمل وأتابعه، ولست طرفاً في العقد، ولا أضمن القبول.',
 pub_list_h='دور النشر التي نتوسط لديها',
 pub_list_items=['Egyptos Publishing'],
 pub_list_grow='القائمة تكبر مع كل اتفاق يُعقد، وأقول لك من هم الناشرون المتاحون في وقت تواصلك.',
 pub_terms='التقديم يبدأ بمخطوطة كاملة. الشروط تُتفق عليها مباشرة قبل البدء.',
 cta_h2='ابدأ بسؤال',
 cta_p='اكتب لي عن كتابك: عدد كلماته، ولغته، وهل عندك غلاف، وأي باقة تناسبك. أردّ عليك بما أنصح به، ولو كان الأنصح ألا تنشر معي.',
 nav_contact='#contact', nav_home='index.html',
 alts=[('ar','services.html'),('en','en-services.html'),('es','es-services.html')],
)

C['en'] = dict(
 lang='en', dir='ltr', fname='en-services.html', bodycls=' class="en"',
 title='Publishing services — Egyptos Publishing | Hany Elframawy',
 desc='Amazon does not print Arabic paperbacks: Kindle only. Three packages to publish your Arabic book: an ebook that works, a print-ready file, and an author presence around it.',
 ogdesc='Amazon does not print Arabic paperbacks. Three packages: Kindle, the full author, the international edition.',
 kicker='Egyptos Publishing · Publishing services',
 h1='Your Arabic book, published the way it should be',
 lede='Arabic typesetting, a file that works on Amazon Kindle, a print-ready file for any press, and a presence around the book and its author. Three packages; terms are agreed directly.',
 navlabel='Services', navhref='en-services.html',
 truth_h2='First, the fact that comes before anything else',
 claim='Amazon does not print Arabic paperbacks.',
 truth_ps=['Amazon\u2019s self-publishing service (KDP) accepts Arabic in the Kindle ebook only. Arabic text uploaded that way cannot be turned into a paperback.',
  'Anyone selling you \u201cpublish your book on Amazon\u201d without telling you this leaves you to find it out at upload: the book is accepted digitally, and there is no paper. I tell you before you pay anything. An Arabic book on Amazon stays digital; paper has another route, and we arrange it separately.',
  'What I do starts from that fact: your book exists correctly in the format that accepts Arabic, a file is ready for any press you choose, and there is something around the book that helps a reader find it.'],
 packs_h2='The packages',
 packs_note='What each level includes, and how long the work takes.',
 packs=[
   dict(days='5 days', name='Kindle', items=[
     'Arabic right-to-left typesetting, in fonts that hold up over a long read',
     'A table of contents that works inside the book',
     'A cover for the digital edition',
     '7 keywords and 3 categories on Amazon',
     'A verified EPUB']),
   dict(days='12 days', name='The full author', items=[
     'Everything in the Kindle package',
     'A print-ready PDF',
     'An Amazon author page',
     'The book\u2019s Goodreads record, cleaned up and corrected',
     'A book page on Abjjad',
     'A description in Arabic and English']),
   dict(days='', name='International edition', items=[
     'Everything in the full author package',
     'Translation of the book into a second language',
     'A separate edition in that language']),
 ],
 terms='The terms (the detail, the timeline, what is paid and when) are agreed directly, before we start.',
 need_h2='What I need from you before starting',
 need_items=['The final manuscript, a Word file or a PDF.',
   'The book description as you want it to read in the store.',
   'The cover, if you have one; if not, we agree on one.',
   'The name the book is published under.'],
 give_h2='What you get at the end',
 give_p='An EPUB that works on Kindle, a print-ready PDF, and the book\u2019s data in one file: the description, the keywords, the categories. The files and the rights stay yours.',
 pub_h2='Presenting your novel to Egyptian publishers',
 pub_lead='This page said at the start that Amazon does not print Arabic paperbacks, and that paper has another route. This is that route: your novel put in front of an Egyptian publisher who issues in print, under a contract between you and that publisher directly.',
 pub_what_h='What is delivered',
 pub_what=['A complete submission package: a synopsis, a bio, a sample of the book, and a cover letter in the form that publisher asks for.',
   'Submission to the publishers that are open to submissions at the time.',
   'Follow-up until there is an answer: accepted or declined, not silence.'],
 pub_not_h='What it is not',
 pub_not=['Not a guarantee of acceptance. Acceptance is the publisher\u2019s decision alone, on the quality of the work and the publisher\u2019s own submission criteria.',
   'Not influence over that decision.',
   'Not a contract with the publisher on your behalf. The contract is between you and the publisher directly.',
   'Not a fee from the publisher. What is paid for this work is agreed with you alone, before we start.'],
 pub_mid='I handle the submission only: I send the work and follow it up. I am not a party to the contract, and I do not guarantee acceptance.',
 pub_list_h='Publishers I submit to on your behalf',
 pub_list_items=['Egyptos Publishing'],
 pub_list_grow='The list grows as agreements are made, and I tell you who is available at the time you get in touch.',
 pub_terms='The submission starts with a complete manuscript. The terms are agreed directly, before we start.',
 cta_h2='Start with a question',
 cta_p='Tell me about your book: how many words, what language, whether you have a cover, and which package fits. I answer with what I would advise, even if the advice is not to publish with me.',
 nav_contact='#contact', nav_home='en.html',
 alts=[('ar','services.html'),('en','en-services.html'),('es','es-services.html')],
)

C['es'] = dict(
 lang='es', dir='ltr', fname='es-services.html', bodycls=' class="en"',
 title='Servicios de publicación — Egyptos Publishing | Hany Elframawy',
 desc='Amazon no imprime libros en árabe en papel: solo Kindle. Tres paquetes para publicar tu libro árabe: un ebook que funciona, un archivo listo para imprenta y una presencia alrededor del libro.',
 ogdesc='Amazon no imprime libros en árabe en papel. Tres paquetes: Kindle, el autor completo, la edición internacional.',
 kicker='Egyptos Publishing · Servicios de publicación',
 h1='Tu libro en árabe, publicado como debe ser',
 lede='Composición árabe, un archivo que funciona en Amazon Kindle, un archivo listo para cualquier imprenta y una presencia alrededor del libro y su autor. Tres paquetes; las condiciones se acuerdan directamente.',
 navlabel='Servicios', navhref='es-services.html',
 truth_h2='Primero, el hecho que va antes que todo',
 claim='Amazon no imprime libros en árabe en papel.',
 truth_ps=['El servicio de autopublicación de Amazon (KDP) acepta el árabe solo en el ebook de Kindle. Un texto árabe subido así no puede convertirse en libro en papel.',
  'Quien te vende «publica tu libro en Amazon» sin decirte esto te deja descubrirlo al subir el archivo: el libro se acepta en digital y no hay papel. Te lo digo antes de que pagues nada. Un libro en árabe en Amazon sigue siendo digital; el papel tiene otro camino, y lo organizamos aparte.',
  'Lo que hago parte de ese hecho: que tu libro exista correctamente en el formato que acepta el árabe, que haya un archivo listo para la imprenta que elijas y que haya algo alrededor del libro que ayude al lector a encontrarlo.'],
 packs_h2='Los paquetes',
 packs_note='Lo que incluye cada nivel y cuánto tiempo lleva el trabajo.',
 packs=[
   dict(days='5 días', name='Kindle', items=[
     'Composición árabe de derecha a izquierda, con fuentes que resisten una lectura larga',
     'Un índice que funciona dentro del libro',
     'Una portada para la edición digital',
     '7 palabras clave y 3 categorías en Amazon',
     'Un EPUB verificado']),
   dict(days='12 días', name='El autor completo', items=[
     'Todo lo del paquete Kindle',
     'Un PDF listo para imprenta',
     'Una página de autor en Amazon',
     'La ficha del libro en Goodreads, ordenada y corregida',
     'Una página del libro en Abjjad',
     'Una descripción en árabe y en inglés']),
   dict(days='', name='Edición internacional', items=[
     'Todo lo del paquete Autor completo',
     'Traducción del libro a un segundo idioma',
     'Una edición aparte en ese idioma']),
 ],
 terms='Las condiciones (el detalle, el plazo y qué se paga y cuándo) se acuerdan directamente, antes de empezar.',
 need_h2='Lo que necesito de ti antes de empezar',
 need_items=['El manuscrito final, un archivo Word o un PDF.',
   'La descripción del libro tal como quieres que se lea en la tienda.',
   'La portada, si la tienes; si no, acordamos una.',
   'El nombre con el que se publica el libro.'],
 give_h2='Lo que recibes al final',
 give_p='Un EPUB que funciona en Kindle, un PDF listo para imprenta y los datos del libro en un solo archivo: la descripción, las palabras clave y las categorías. Los archivos y los derechos son tuyos.',
 pub_h2='Presentar tu novela a editoriales egipcias',
 pub_lead='Esta página dijo al principio que Amazon no imprime libros en árabe en papel y que el papel tiene otro camino. Este es ese camino: tu novela puesta delante de una editorial egipcia que publica en papel, con un contrato entre tú y ella directamente.',
 pub_what_h='Lo que se entrega',
 pub_what=['Un dosier de presentación completo: sinopsis, biografía, un fragmento de la obra y una carta de presentación en la forma que pide cada editorial.',
   'Presentación a las editoriales que aceptan manuscritos en ese momento.',
   'Seguimiento hasta que haya una respuesta: aceptada o rechazada, no silencio.'],
 pub_not_h='Lo que no es',
 pub_not=['No es una garantía de aceptación. La aceptación es decisión solo de la editorial, según la calidad de la obra y sus propios criterios de recepción.',
   'No es influencia sobre esa decisión.',
   'No es un contrato con la editorial en tu nombre. El contrato es entre tú y la editorial directamente.',
   'No es un pago de la editorial. Lo que se paga por este trabajo se acuerda contigo, antes de empezar.'],
 pub_mid='Me ocupo solo de la presentación: envío la obra y hago el seguimiento. No soy parte del contrato y no garantizo la aceptación.',
 pub_list_h='Editoriales ante las que presento por ti',
 pub_list_items=['Egyptos Publishing'],
 pub_list_grow='La lista crece con cada acuerdo, y te digo quiénes están disponibles cuando te pongas en contacto.',
 pub_terms='La presentación empieza con el manuscrito completo. Las condiciones se acuerdan directamente, antes de empezar.',
 cta_h2='Empieza con una pregunta',
 cta_p='Cuéntame de tu libro: cuántas palabras tiene, en qué idioma está, si tienes portada y qué paquete te encaja. Te contesto con lo que te aconsejaría, aunque el consejo sea no publicar conmigo.',
 nav_contact='#contact', nav_home='es.html',
 alts=[('ar','services.html'),('en','en-services.html'),('es','es-services.html')],
)

NAV_TAIL = {
 'ar': '''''',
 'en': '''''',
 'es': '''''',
}

BANNER_HTML = """
<div class="site-notice" id="siteNotice">
  <div class="wrap">
    <p><strong>الموقع يُبنى في العلن</strong> — الكتب والمقتطفات ورفّ القراء تعمل الآن. خدمات النشر معروضة للتعريف، والسوق للتصفح، ومساحة الكاتب لم تُفتح بعد.</p>
    <button type="button" class="site-notice-x" aria-label="إغلاق التنبيه" onclick="document.getElementById('siteNotice').hidden=true">&times;</button>
  </div>
</div>
"""

SOON_HTML = """  <section class="svc-soon-sec">
    <div class="wrap">
      <div class="svc-soon" role="note">
        <strong>قريبًا</strong>
        <span>خدمة النشر تحت الإنشاء. ما تقرأه في هذه الصفحة تعريف بها، والتواصل مفتوح.</span>
      </div>
    </div>
  </section>
"""

# ---------------- the site nav, in one place ----------------
NAV_GROUPS = {
 'ar': [
   ('الدار', [('founder.html','المؤسس',None),('founder.html#contact','تواصل',None)]),
   ('الكتب', [('founder.html#works','الأعمال',None),('sample.html','مقتطف',None),('articles.html','مقالات',None),('quotes.html','اقتباسات',None)]),
   ('القراء', [('reviews.html','رفّ القراء','ar'),('announce.html','روايتي','ar'),('readers.html','للقراء',None)]),
   ('الخدمات', [('services.html','خدمات النشر',None),('market/index.html','سوق السيناريوهات',None),('write/index.html','مساحة الكاتب',None)]),
 ],
 'en': [
   ('The house', [('en.html#about','About',None),('en.html#founder','Founder',None),('en.html#contact','Contact',None)]),
   ('Books', [('en.html#works','Works',None),('en-sample.html','Excerpt',None)]),
   ('Readers', [('reviews.html','رفّ القراء','ar'),('announce.html','روايتي','ar'),('en-readers.html','Readers',None)]),
   ('Services', [('market/index.html','Screenplays',None),('en-services.html','Services',None)]),
 ],
 'es': [
   ('La casa', [('es.html#libro','El libro',None),('es.html#comprar','Comprar',None),('es.html#autor','El autor',None),('es.html#founder','Fundador',None)]),
   ('Lectores', [('reviews.html','رفّ القراء','ar'),('announce.html','روايتي','ar')]),
   ('Servicios', [('market/index.html','Guiones',None),('es-services.html','Servicios',None)]),
 ],
}
NAV_LABEL = {'ar':'أقسام الموقع','en':'Sections','es':'Secciones'}

def nav_block(c):
    lang = c['lang']
    out = ['    <nav class="site-nav" aria-label="%s">' % NAV_LABEL[lang],
           '      <button class="nav-btn" type="button" aria-expanded="false" aria-controls="nav-panel">%s</button>' % NAV_LABEL[lang],
           '      <div class="nav-panel" id="nav-panel">']
    for label, items in NAV_GROUPS[lang]:
        out.append('        <div class="nav-grp">')
        out.append('          <span class="nav-grp-t">%s</span>' % label)
        for href, text, hl in items:
            attrs = (' hreflang="%s" lang="%s"' % (hl, hl)) if hl else ''
            if href == c['fname']:
                attrs += ' aria-current="page"'
            out.append('          <a href="%s"%s>%s</a>' % (href, attrs, text))
        out.append('        </div>')
    out.append('      </div>')
    out.append('    </nav>')
    return chr(10).join(out)

def page(c):
    url = BASE + c['fname']
    web = {"@type": "WebPage", "@id": url + "#page", "url": url, "name": c['h1'],
           "description": c['desc'], "inLanguage": c['lang'],
           "isPartOf": {"@id": BASE + "#website"},
           "about": {"@id": url + "#service"}}
    svc = {"@type": "Service", "@id": url + "#service", "name": c['navlabel'],
           "serviceType": c['navlabel'], "url": url, "description": c['desc'],
           "provider": {"@id": BASE + "#org"},
           "hasOfferCatalog": {"@type": "OfferCatalog", "name": c['packs_h2'],
             "itemListElement": [{"@type": "Offer",
                "itemOffered": {"@type": "Service", "name": p['name'],
                                "description": " · ".join(p['items'])}}
                for p in c['packs']]}}
    crumbs = {"@type": "BreadcrumbList", "@id": url + "#crumbs", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": c['nav_home'] == 'index.html' and 'الرئيسية' or (c['lang'] == 'en' and 'Home' or 'Inicio'), "item": BASE + ('' if c['nav_home']=='index.html' else c['nav_home'])},
        {"@type": "ListItem", "position": 2, "name": c['navlabel'], "item": url}]}
    graph = [web, svc] + keep + [crumbs]
    ld = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False, indent=1)
    alts = '<link rel="alternate" hreflang="ar" href="%sservices.html">' % BASE
    alts += '\n<link rel="alternate" hreflang="x-default" href="%sservices.html">' % BASE
    packs = []
    for p in c['packs']:
        lis = '\n'.join('        <li>%s</li>' % i for i in p['items'])
        days = '\n        <p class="days">%s</p>' % p['days'] if p['days'] else ''
        packs.append('''      <div class="pack">%s
        <h3>%s</h3>
        <ul>
%s
        </ul>
      </div>''' % (days, p['name'], lis))
    need = '\n'.join('          <li>%s</li>' % i for i in c['need_items'])
    what = '\n'.join('            <li>%s</li>' % i for i in c['pub_what'])
    nots = '\n'.join('            <li>%s</li>' % i for i in c['pub_not'])
    names = '\n'.join('            <li>%s</li>' % i for i in c['pub_list_items'])
    return f'''<!doctype html>
<html lang="{c['lang']}" dir="{c['dir']}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{'' if c['lang']=='ar' else '<meta name="robots" content="noindex, nofollow">'}
<title>{c['title']}</title>
<meta name="description" content="{c['desc']}">
{FONTS_AR if c['lang']=='ar' else FONTS_LAT}
<link rel="stylesheet" href="style.css">
<link rel="stylesheet" href="theme.css">
<script src="nav.js"></script>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Egyptos Publishing">
<meta property="og:locale" content="{'ar_AR' if c['lang']=='ar' else ('en_US' if c['lang']=='en' else 'es_ES')}">
<meta property="og:title" content="{c['title'].split(' — ')[0]} — Egyptos Publishing">
<meta property="og:description" content="{c['ogdesc']}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{BASE}share-home.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{c['title'].split(' — ')[0]} — Egyptos Publishing">
<meta name="twitter:description" content="{c['ogdesc']}">
<meta name="twitter:image" content="{BASE}share-home.jpg">
<link rel="canonical" href="{url}">
{alts}
{FAV}
<script type="application/ld+json">{ld}</script>
</head>
<body{c['bodycls']}>

{'' if c['lang']!='ar' else BANNER_HTML}

<header class="site-head">
  <div class="wrap">
    <a class="mark" href="{'index.html' if c['lang']=='ar' else c['nav_home']}"><img class="mark-logo" src="egyptos-mark.png" alt="" width="26" height="26"><span class="mark-imprint">Egyptos Publishing</span><span class="mark-author">{'هاني الفرماوي' if c['lang']=='ar' else 'Hany Elframawy'}</span></a>
{nav_block(c)}
  </div>
</header>

<main>
  <section class="svc">
    <div class="wrap">
      <div class="svc-head">
        <p class="kicker">{c['kicker']}</p>
        <h1>{c['h1']}</h1>
        <p class="lede">{c['lede']}</p>
      </div>
    </div>
  </section>

  <section class="truth">
    <div class="wrap">
      <h2>{c['truth_h2']}</h2>
      <p class="claim">{c['claim']}</p>
{chr(10).join('      <p>%s</p>' % p for p in c['truth_ps'])}
    </div>
  </section>

{'' if c['lang']!='ar' else SOON_HTML}

  <section id="packages">
    <div class="wrap">
      <h2>{c['packs_h2']}</h2>
      <p class="sec-note">{c['packs_note']}</p>
      <div class="packs">
{chr(10).join(packs)}
      </div>
      <p class="svc-terms">{c['terms']}</p>
    </div>
  </section>

  <section>
    <div class="wrap">
      <div class="svc-cols">
        <h2>{c['need_h2']}</h2>
        <div class="prose">
          <ul class="svc-list">
{need}
          </ul>
        </div>
      </div>
    </div>
  </section>

  <section>
    <div class="wrap">
      <div class="svc-cols">
        <h2>{c['give_h2']}</h2>
        <div class="prose">
          <p>{c['give_p']}</p>
        </div>
      </div>
    </div>
  </section>

  <section id="publishers">
    <div class="wrap">
      <h2>{c['pub_h2']}</h2>
      <p class="svc-lead">{c['pub_lead']}</p>
      <div class="duo">
        <div>
          <h3>{c['pub_what_h']}</h3>
          <ul class="svc-list">
{what}
          </ul>
        </div>
        <div>
          <h3>{c['pub_not_h']}</h3>
          <ul class="svc-list neg">
{nots}
          </ul>
        </div>
      </div>
      <p class="svc-mid">{c['pub_mid']}</p>
      <div class="pub-names">
        <h3>{c['pub_list_h']}</h3>
        <ul class="svc-list">
{names}
        </ul>
        <p class="pub-grow">{c['pub_list_grow']}</p>
      </div>
      <p class="svc-terms">{c['pub_terms']}</p>
    </div>
  </section>

  <section id="contact" class="contact">
    <div class="wrap">
      <h2>{c['cta_h2']}</h2>
      <div class="prose">
        <p>{c['cta_p']}</p>
        <p class="mail"><a href="mailto:Hany.elframawy@hotmail.com">Hany.elframawy@hotmail.com</a></p>
      </div>
    </div>
  </section>

{FOUNDER[c['lang']]}
</main>

<footer>
  <div class="wrap">
    <span>{'© ٢٠٢٦ Egyptos Publishing. جميع الحقوق محفوظة.' if c['lang']=='ar' else ('© 2026 Egyptos Publishing. All rights reserved.' if c['lang']=='en' else '© 2026 Egyptos Publishing. Todos los derechos reservados.')}</span>
    <span class="sec-links"><a href="reviews.html" lang="ar" hreflang="ar">رفّ القراء</a> · <a href="announce.html" lang="ar" hreflang="ar">روايتي</a> · <a href="{c['fname']}" aria-current="page">{c['navlabel']}</a> · <a href="{'founder.html' if c['lang']=='ar' else ('en.html#founder' if c['lang']=='en' else 'es.html#founder')}">{'المؤسس' if c['lang']=='ar' else ('Founder' if c['lang']=='en' else 'Fundador')}</a></span>
    <span class="legal-links">{'<a href="terms.html">الشروط والأحكام</a> · <a href="privacy.html">سياسة الخصوصية</a>' if c['lang']=='ar' else ('<a href="en-terms.html">Terms</a> · <a href="en-privacy.html">Privacy</a>' if c['lang']=='en' else '<a href="en-terms.html">Términos (en inglés)</a> &middot; <a href="en-privacy.html">Privacidad (en inglés)</a>')}</span>
    <span class="pub-line"><img class="pub-mark" src="egyptos-mark.png" alt="" width="14" height="14">Egyptos Publishing</span>
  </div>
</footer>

</body>
</html>
'''

for k, c in C.items():
    (SITE/c['fname']).write_text(page(c), encoding='utf-8')
    print('wrote', c['fname'])

# ---------------- patch nav + footer on every existing page ----------------
AR_PAGES = ['index.html','sample.html','readers.html','quotes.html','articles.html',
            'article-almakhtuta.html','reviews.html','announce.html','privacy.html','terms.html']
EN_PAGES = ['en.html','en-sample.html','en-readers.html','en-privacy.html','en-terms.html']
ES_PAGES = ['es.html']
LABEL = {'ar':('خدمات النشر','services.html'),'en':('Services','en-services.html'),'es':('Servicios','es-services.html')}

def patch(fname, lang):
    p = SITE/fname
    s = p.read_text(encoding='utf-8')
    if 'services.html' in s:
        print('skip', fname); return
    label, href = LABEL[lang]
    # nav: insert before the first .lang link inside <nav>
    nav_m = re.search(r'(<nav>.*?)(\n\s*<a class="lang")', s, re.S)
    assert nav_m, fname
    ins = '\n      <a href="%s">%s</a>' % (href, label)
    s = s[:nav_m.end(1)] + ins + s[nav_m.end(1):]
    # footer sec-links
    fm = re.search(r'(<span class="sec-links">.*?)(</span>)', s, re.S)
    assert fm, fname
    s = s[:fm.end(1)] + ' · <a href="%s">%s</a>' % (href, label) + s[fm.end(1):]
    s = s.replace('<body', '<!-- nav-services-added -->\n<body', 1) if False else s
    p.write_text(s, encoding='utf-8')
    print('patched', fname)

for f in AR_PAGES: patch(f, 'ar')
for f in EN_PAGES: patch(f, 'en')
for f in ES_PAGES: patch(f, 'es')

# ---------------- sitemap ----------------
sm = SITE/'sitemap.xml'
s = sm.read_text(encoding='utf-8')
if 'services.html' not in s:
    entries = ''
    for f in ['services.html','en-services.html','es-services.html']:
        entries += '''  <url>
    <loc>https://hany-elframawy.github.io/%s</loc>
    <lastmod>2026-12-30</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>
''' % f
    s = s.replace('</urlset>', entries + '</urlset>')
    sm.write_text(s, encoding='utf-8')
    print('sitemap updated')

# ---------------- css ----------------
css = SITE/'style.css'
c = css.read_text(encoding='utf-8')
if 'publishing services page' not in c:
    c += '''

/* ---------- publishing services page ---------- */

.svc{padding:64px 0 66px}
.svc-head{max-width:64ch}
.svc-head .kicker{margin:0 0 10px}
.svc-head h1{
  font-family:"Amiri",serif;font-weight:700;font-size:clamp(2rem,4.6vw,2.9rem);
  line-height:1.4;margin:0 0 18px;
}
body.en .svc-head h1{font-family:"Cormorant Garamond",serif;font-weight:400;font-size:clamp(2.1rem,5vw,3.1rem);line-height:1.15}
.svc-head .lede{font-size:1.08rem;line-height:1.95;color:var(--ink-soft);margin:0}
body.en .svc-head .lede{font-size:1.15rem;line-height:1.7}

.truth{background:var(--tint)}
.truth .wrap{max-width:74ch}
.truth .claim{
  font-family:"Amiri",serif;font-weight:700;font-size:1.3rem;line-height:1.7;
  color:var(--ink);margin:0 0 22px;
}
body.en .truth .claim{font-family:"Cormorant Garamond",serif;font-weight:500;font-size:1.5rem;line-height:1.35}
.truth p{color:var(--ink-soft);line-height:1.95;margin:0 0 1.1em}
body.en .truth p{line-height:1.75}
.truth p:last-child{margin-bottom:0}

.packs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:26px 24px;margin-top:8px}
.pack{border:1px solid var(--line);background:#fbf7ee;padding:24px 22px 26px;display:flex;flex-direction:column}
.pack .days{font-size:.76rem;letter-spacing:.12em;color:var(--gold);margin:0 0 8px}
body.en .pack .days{font-family:"Cormorant Garamond",serif;font-size:.86rem;letter-spacing:.16em;text-transform:uppercase}
.pack h3{font-family:"Amiri",serif;font-size:1.32rem;margin:0 0 16px;line-height:1.4}
body.en .pack h3{font-family:"Cormorant Garamond",serif;font-weight:500;font-size:1.52rem;margin-bottom:14px}
.pack ul{list-style:none;margin:0;padding:0;font-size:.95rem;line-height:1.85;color:var(--ink-soft)}
body.en .pack ul{font-size:.98rem;line-height:1.7}
.pack li{position:relative;padding-inline-start:16px;margin:0 0 9px}
.pack li::before{content:"·";position:absolute;inset-inline-start:0;color:var(--gold);font-weight:700}
.pack li:last-child{margin-bottom:0}
.svc-lead{max-width:70ch;color:var(--ink-soft);line-height:1.95;margin:0 0 34px;font-size:1.02rem}
body.en .svc-lead{line-height:1.75}
.duo{display:grid;grid-template-columns:1fr 1fr;gap:24px 46px;margin:0 0 30px}
.duo h3{font-family:"Amiri",serif;font-size:1.14rem;margin:0 0 14px}
body.en .duo h3{font-family:"Cormorant Garamond",serif;font-weight:500;font-size:1.32rem}
.svc-list.neg li::before{content:"×";color:var(--accent);font-weight:400}
.svc-mid{max-width:70ch;color:var(--ink);line-height:1.95;margin:0 0 14px;font-size:1rem}
body.en .svc-mid{line-height:1.75}
.svc-terms{max-width:66ch;margin:34px 0 0;color:var(--muted);font-size:.94rem;line-height:1.8}

.pub-names{margin:26px 0 0;max-width:70ch}
.pub-names h3{font-family:"Amiri",serif;font-size:1.14rem;margin:0 0 12px}
body.en .pub-names h3{font-family:"Cormorant Garamond",serif;font-weight:500;font-size:1.32rem}
.pub-names .svc-list{margin:0}
.pub-names .svc-list li{margin:0 0 6px}
.pub-grow{margin:12px 0 0;color:var(--muted);font-size:.94rem;line-height:1.8}
.svc-soon-sec{padding:26px 0 0}
.svc-soon{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 12px;border:1px solid var(--gold);background:#f7ece5;color:var(--ink);padding:14px 18px;line-height:1.8;font-size:.98rem}
.svc-soon strong{color:var(--gold);font-weight:700}

.svc-cols{display:grid;grid-template-columns:240px minmax(0,1fr);gap:16px 56px;align-items:start}
.svc-cols h2{margin:6px 0 0}
.svc-list{list-style:none;margin:0;padding:0;color:var(--ink-soft);line-height:1.9}
.svc-list li{position:relative;padding-inline-start:18px;margin:0 0 10px}
.svc-list li::before{content:"·";position:absolute;inset-inline-start:0;color:var(--gold);font-weight:700}
@media (max-width:860px){
  .packs{grid-template-columns:1fr;gap:20px}
  .duo{grid-template-columns:1fr;gap:26px}
  .svc-cols{grid-template-columns:1fr;gap:14px}
  .svc{padding:48px 0 54px}
}
'''
    css.write_text(c, encoding='utf-8')
    print('css updated')
'''
'''
