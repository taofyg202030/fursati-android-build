-- Expand the selectable profession catalog from 113 to 128 professions.
-- Additive and repeatable: stable slugs preserve existing job/category references.
-- This migration is committed to the feature branch only; it is not deployed here.

insert into public.job_categories (slug, name_ar, profession_fields, sort_order)
values ('group-security', 'الأمن والحراسة', '[]'::jsonb, 11)
on conflict (slug) do update
set name_ar = excluded.name_ar,
    profession_fields = excluded.profession_fields,
    sort_order = excluded.sort_order;

with profession_rows(slug, name_ar, parent_slug, profession_fields, sort_order) as (
values
  ('construction-16', 'عامل صبّيات', 'group-construction',
   '[["concrete_work","أعمال الصبّيات التي تتقنها"],["formwork","خبرة الشدّات والقوالب"],["equipment","المعدات التي تستخدمها"],["site_safety","تدريب السلامة في مواقع البناء"],["experience_years","سنوات الخبرة"]]'::jsonb, 114),
  ('construction-17', 'ميكانيكي سيارات', 'group-construction',
   '[["vehicle_specialty","تخصص صيانة المركبات"],["diagnostic_tools","أجهزة الفحص والتشخيص"],["vehicle_systems","أنظمة المحرك والكهرباء والفرامل"],["workshop_experience","خبرة الورش ومراكز الصيانة"],["experience_years","سنوات الخبرة"]]'::jsonb, 115),
  ('agriculture-11', 'مزارع قات', 'group-agriculture',
   '[["qat_farming_experience","خبرة زراعة القات والعناية به"],["irrigation_methods","طرق الري المستخدمة"],["farm_tasks","أعمال الزراعة والتقليم والحصاد"],["farm_equipment","المعدات الزراعية التي تستخدمها"],["experience_years","سنوات الخبرة"]]'::jsonb, 116),
  ('transport-11', 'عامل توصيل طلبات', 'group-transport',
   '[["delivery_types","أنواع الطلبات التي توصلها"],["delivery_area","مناطق التوصيل"],["vehicle_type","وسيلة التوصيل"],["cash_handling","خبرة تحصيل قيمة الطلبات"],["experience_years","سنوات الخبرة"]]'::jsonb, 117),
  ('transport-12', 'موزع بضائع', 'group-transport',
   '[["goods_types","أنواع البضائع التي توزعها"],["distribution_area","مناطق التوزيع"],["vehicle_type","وسيلة النقل"],["loading_experience","خبرة التحميل والتسليم"],["experience_years","سنوات الخبرة"]]'::jsonb, 118),
  ('transport-13', 'مندوب توصيل طلبات', 'group-transport',
   '[["delivery_platforms","خبرة تطبيقات ومنصات التوصيل"],["delivery_area","مناطق التوصيل"],["vehicle_type","وسيلة التوصيل"],["customer_service","خبرة التعامل مع العملاء"],["experience_years","سنوات الخبرة"]]'::jsonb, 119),
  ('transport-14', 'موزع مواد غذائية', 'group-transport',
   '[["food_products","المنتجات الغذائية التي توزعها"],["distribution_area","مناطق التوزيع"],["storage_transport","خبرة حفظ ونقل المواد الغذائية"],["vehicle_type","وسيلة النقل"],["experience_years","سنوات الخبرة"]]'::jsonb, 120),
  ('agriculture-12', 'مبزغ قات', 'group-agriculture',
   '[["qat_harvest_experience","خبرة تبزيغ وتجهيز القات"],["qat_varieties","أنواع القات التي تتعامل معها"],["farm_tasks","المهام الزراعية التي تجيدها"],["work_location","موقع العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 121),
  ('security-02', 'حارس منشآت', 'group-security',
   '[["facility_types","أنواع المنشآت التي عملت بها"],["access_control","خبرة تنظيم الدخول والخروج"],["shift","فترات العمل المتاحة"],["security_training","الدورات الأمنية"],["experience_years","سنوات الخبرة"]]'::jsonb, 122),
  ('retail-13', 'موزع منتجات', 'group-retail',
   '[["product_types","المنتجات التي تقوم بتوزيعها"],["sales_area","منطقة التوزيع"],["customer_network","خبرة التعامل مع المتاجر والعملاء"],["vehicle_type","وسيلة النقل"],["experience_years","سنوات الخبرة"]]'::jsonb, 123),
  ('transport-15', 'مندوب توزيع', 'group-transport',
   '[["distribution_products","المنتجات التي توزعها"],["distribution_routes","خطوط ومناطق التوزيع"],["customer_accounts","خبرة التعامل مع نقاط البيع"],["vehicle_type","وسيلة النقل"],["experience_years","سنوات الخبرة"]]'::jsonb, 124),
  ('transport-16', 'موزع طلبات', 'group-transport',
   '[["order_types","أنواع الطلبات"],["delivery_area","مناطق التوزيع والتوصيل"],["vehicle_type","وسيلة التوصيل"],["cash_handling","خبرة استلام وتسليم الطلبات"],["experience_years","سنوات الخبرة"]]'::jsonb, 125),
  ('transport-17', 'عامل توصيل مطاعم', 'group-transport',
   '[["restaurant_delivery","خبرة توصيل طلبات المطاعم"],["delivery_area","مناطق التوصيل"],["vehicle_type","وسيلة التوصيل"],["customer_service","التعامل مع العملاء"],["experience_years","سنوات الخبرة"]]'::jsonb, 126),
  ('transport-18', 'موزع مياه', 'group-transport',
   '[["water_delivery_types","أنواع وأحجام عبوات المياه"],["distribution_area","مناطق التوزيع"],["vehicle_type","وسيلة النقل"],["loading_experience","خبرة التحميل والتنزيل"],["experience_years","سنوات الخبرة"]]'::jsonb, 127),
  ('transport-19', 'موزع غاز', 'group-transport',
   '[["gas_distribution_area","مناطق التوزيع"],["safety_training","التدريب على سلامة نقل وتداول أسطوانات الغاز"],["vehicle_type","وسيلة النقل"],["customer_service","خبرة التعامل مع العملاء"],["experience_years","سنوات الخبرة"]]'::jsonb, 128)
)
insert into public.job_categories (slug, name_ar, parent_id, profession_fields, sort_order)
select p.slug, p.name_ar, parent.id, p.profession_fields, p.sort_order
from profession_rows p
join public.job_categories parent on parent.slug = p.parent_slug
on conflict (slug) do update
set name_ar = excluded.name_ar,
    parent_id = excluded.parent_id,
    profession_fields = excluded.profession_fields,
    sort_order = excluded.sort_order;

-- Keep the existing security-guard slug and ID, but place it in the security group.
update public.job_categories c
set parent_id = parent.id,
    profession_fields = '[["security_experience","خبرة الحراسة والأمن"],["work_sites","أنواع المواقع التي عملت بها"],["shift","فترات العمل المتاحة"],["first_aid","معرفة الإسعافات الأولية"],["experience_years","سنوات الخبرة"]]'::jsonb
from public.job_categories parent
where c.slug = 'retail-08'
  and parent.slug = 'group-security';
