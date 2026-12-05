-- Owner verification and profession-field cleanup.
-- This migration is intentionally scoped to the confirmed platform-owner admin UUID.
begin;

do $$
begin
  if not exists (
    select 1 from public.profiles
    where id = '7e2c5714-46dd-4d7c-8402-9fd7b61ba7d2'::uuid
      and role = 'admin'
      and is_active = true
  ) then
    raise exception 'Platform owner admin account was not found or is not active; no changes applied.';
  end if;
end
$$;

insert into public.employer_profiles (
  user_id, organization_name, organization_type, description,
  verification_status, verified_at, updated_at
)
values (
  '7e2c5714-46dd-4d7c-8402-9fd7b61ba7d2'::uuid,
  'منصة فرصتي للعمل',
  'منصة توظيف إلكترونية',
  'الجهة المالكة والمشغلة لمنصة فرصتي للعمل.',
  'verified',
  now(),
  now()
)
on conflict (user_id) do update
set organization_name = case
      when nullif(btrim(public.employer_profiles.organization_name), '') is null
        then excluded.organization_name
      else public.employer_profiles.organization_name
    end,
    organization_type = coalesce(nullif(btrim(public.employer_profiles.organization_type), ''), excluded.organization_type),
    description = coalesce(nullif(btrim(public.employer_profiles.description), ''), excluded.description),
    verification_status = 'verified',
    verified_at = coalesce(public.employer_profiles.verified_at, now()),
    updated_at = now();

insert into public.audit_logs(actor_id, action, entity_type, entity_id, metadata)
values (
  '7e2c5714-46dd-4d7c-8402-9fd7b61ba7d2'::uuid,
  'platform_owner_employer_verified',
  'employer_profile',
  '7e2c5714-46dd-4d7c-8402-9fd7b61ba7d2',
  jsonb_build_object('scope', 'platform_owner_only', 'reason', 'Owner account verification requested')
);

-- Keep the universal experience_years field as the single years-of-experience input.
-- Remove duplicate occupation-specific years fields from category definitions.
update public.job_categories c
set profession_fields = coalesce((
  select jsonb_agg(field order by ord)
  from jsonb_array_elements(c.profession_fields) with ordinality as x(field, ord)
  where field ->> 0 not in ('experience_years', 'years_driving', 'teaching_experience')
), '[]'::jsonb)
where jsonb_typeof(c.profession_fields) = 'array';

-- Technical roles receive role-specific fields rather than one generic technology template.
update public.job_categories
set profession_fields = case slug
  when 'technology-01' then '[["programming_languages","لغات البرمجة"],["platforms","منصات تطوير التطبيقات"],["frameworks","الأطر والمكتبات"],["portfolio_url","رابط نماذج التطبيقات"]]'::jsonb
  when 'technology-02' then '[["programming_languages","لغات البرمجة"],["frontend_backend","تخصص الواجهات أو الخوادم"],["frameworks","الأطر وأنظمة إدارة المحتوى"],["portfolio_url","رابط المواقع المنفذة"]]'::jsonb
  when 'technology-03' then '[["design_tools","برامج التصميم"],["design_specialty","مجال التصميم"],["portfolio_url","رابط معرض التصاميم"]]'::jsonb
  when 'technology-04' then '[["design_tools","أدوات UI/UX"],["prototyping_tools","أدوات النماذج الأولية"],["portfolio_url","رابط نماذج الواجهات"]]'::jsonb
  when 'technology-05' then '[["database_systems","أنظمة قواعد البيانات"],["query_languages","لغات الاستعلام"],["data_tools","أدوات إدارة وتحليل البيانات"]]'::jsonb
  when 'technology-06' then '[["security_specialty","مجال أمن المعلومات"],["security_tools","أدوات الحماية والاختبار"],["certifications","الشهادات المهنية"]]'::jsonb
  when 'technology-07' then '[["hardware_skills","صيانة مكونات الحاسوب"],["operating_systems","أنظمة التشغيل"],["network_skills","الشبكات والدعم الفني"]]'::jsonb
  when 'technology-08' then '[["phone_brands","ماركات الهواتف التي تتقن صيانتها"],["repair_specialty","تخصص الصيانة"],["repair_tools","أجهزة وأدوات الصيانة"]]'::jsonb
  when 'technology-09' then '[["photography_type","أنواع التصوير"],["camera_equipment","الكاميرات ومعدات التصوير"],["editing_software","برامج معالجة الصور"],["portfolio_url","رابط معرض الصور"]]'::jsonb
  when 'technology-10' then '[["editing_software","برامج المونتاج"],["video_specialty","نوع إنتاج الفيديو"],["motion_graphics","الموشن جرافيك والمؤثرات"],["portfolio_url","رابط نماذج الفيديو"]]'::jsonb
  when 'technology-11' then '[["content_types","أنواع المحتوى"],["writing_languages","لغات الكتابة"],["seo_skills","تحسين محركات البحث"],["portfolio_url","رابط نماذج الكتابة"]]'::jsonb
  when 'technology-12' then '[["marketing_channels","قنوات التسويق"],["marketing_tools","أدوات التسويق والتحليل"],["campaign_types","أنواع الحملات"],["portfolio_url","رابط نماذج الحملات"]]'::jsonb
  else profession_fields
end
where slug between 'technology-01' and 'technology-12';

commit;
