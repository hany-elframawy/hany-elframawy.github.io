-- سوق السيناريوهات للزائر غير المسجّل: أضيق صلاحية تكفي لعرض الإعلان وإرسال الاستفسار.
-- تنفيذ مرة واحدة على قاعدة المشروع. لا تُفتح أي قراءة على الاستفسارات، ولا تعديل أو حذف لأحد.

-- ١) الزائر يقرأ اسم الكاتب ومسمّاه فقط (الاسم المختصر + المعرّف الذي يربط الإعلان بكاتبه).
--    البايو والصورة والبلد واللغات تبقى للمسجّلين.
grant select (id, username, display_name) on public.profiles to anon;

-- ٢) الزائر يرسل استفسارًا: أعمدة النموذج فقط، وبقيمة status = 'new' كما تفرضها سياسة enquiries_insert.
grant insert (listing_id, name, email, message, trap, kind, offer_amount, offer_currency)
  on public.enquiries to anon;
