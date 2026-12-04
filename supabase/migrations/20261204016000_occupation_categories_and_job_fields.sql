-- Populate the existing hierarchy with 10 groups and 113 profession categories.
-- Safe to rerun: rows are upserted by their stable slug.
-- Correct, repeatable seed for 10 occupation groups and 113 profession categories.
-- Parent rows are groups; child rows are selectable professions.
insert into public.job_categories (slug, name_ar, profession_fields, sort_order)
values
  ('group-health', 'الصحة والطب', '[]'::jsonb, 1),
  ('group-engineering', 'الهندسة', '[]'::jsonb, 2),
  ('group-education', 'التعليم والتدريب', '[]'::jsonb, 3),
  ('group-construction', 'البناء والحرف', '[]'::jsonb, 4),
  ('group-technology', 'التقنية والإبداع', '[]'::jsonb, 5),
  ('group-transport', 'النقل والقيادة', '[]'::jsonb, 6),
  ('group-hospitality', 'الضيافة والمطاعم', '[]'::jsonb, 7),
  ('group-business', 'الإدارة والمال', '[]'::jsonb, 8),
  ('group-retail', 'التجارة والخدمات', '[]'::jsonb, 9),
  ('group-agriculture', 'الزراعة والصناعة', '[]'::jsonb, 10)
on conflict (slug) do update
set name_ar = excluded.name_ar, profession_fields = excluded.profession_fields, sort_order = excluded.sort_order;

with profession_rows(slug, name_ar, parent_slug, profession_fields, sort_order) as (
values
  ('health-01', 'طبيب عام', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 1),
  ('health-02', 'طبيب أسنان', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 2),
  ('health-03', 'طبيب أطفال', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 3),
  ('health-04', 'طبيب نساء وولادة', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 4),
  ('health-05', 'طبيب باطنية', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 5),
  ('health-06', 'طبيب عظام', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 6),
  ('health-07', 'طبيب عيون', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 7),
  ('health-08', 'صيدلي', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 8),
  ('health-09', 'ممرض', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 9),
  ('health-10', 'فني مختبر', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 10),
  ('health-11', 'فني أشعة', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 11),
  ('health-12', 'قابلة', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 12),
  ('health-13', 'أخصائي علاج طبيعي', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 13),
  ('health-14', 'أخصائي تغذية', 'group-health', '[["specialty","التخصص"],["qualification","المؤهل العلمي"],["license_number","رقم الترخيص المهني"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"]]'::jsonb, 14),
  ('engineering-01', 'مهندس مدني', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 15),
  ('engineering-02', 'مهندس معماري', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 16),
  ('engineering-03', 'مهندس كهرباء', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 17),
  ('engineering-04', 'مهندس ميكانيكا', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 18),
  ('engineering-05', 'مهندس اتصالات', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 19),
  ('engineering-06', 'مهندس شبكات', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 20),
  ('engineering-07', 'مهندس مساحة', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 21),
  ('engineering-08', 'مهندس طرق', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 22),
  ('engineering-09', 'مهندس سلامة', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 23),
  ('engineering-10', 'مهندس زراعي', 'group-engineering', '[["engineering_discipline","التخصص الهندسي"],["qualification","المؤهل العلمي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات"],["experience_years","سنوات الخبرة"]]'::jsonb, 24),
  ('education-01', 'معلم ابتدائي', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 25),
  ('education-02', 'معلم رياضيات', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 26),
  ('education-03', 'معلم علوم', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 27),
  ('education-04', 'معلم لغة عربية', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 28),
  ('education-05', 'معلم لغة إنجليزية', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 29),
  ('education-06', 'معلم حاسوب', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 30),
  ('education-07', 'معلم قرآن', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 31),
  ('education-08', 'مدرس جامعي', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 32),
  ('education-09', 'مدرب مهني', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 33),
  ('education-10', 'مشرف تربوي', 'group-education', '[["subject","المادة"],["education_level","المرحلة الدراسية"],["qualification","المؤهل العلمي"],["teaching_experience","سنوات التدريس"],["curriculum","المنهج"]]'::jsonb, 34),
  ('construction-01', 'عامل بناء', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 35),
  ('construction-02', 'مبلط سيراميك', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 36),
  ('construction-03', 'نجار', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 37),
  ('construction-04', 'حداد', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 38),
  ('construction-05', 'سباك', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 39),
  ('construction-06', 'كهربائي مبانٍ', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 40),
  ('construction-07', 'فني ألمنيوم', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 41),
  ('construction-08', 'فني زجاج', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 42),
  ('construction-09', 'دهان مبانٍ', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 43),
  ('construction-10', 'عامل جبس وديكور', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 44),
  ('construction-11', 'عامل رخام', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 45),
  ('construction-12', 'عامل عزل', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 46),
  ('construction-13', 'فني تكييف', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 47),
  ('construction-14', 'فني مصاعد', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 48),
  ('construction-15', 'عامل تحميل وتنزيل', 'group-construction', '[["trade_specialty","التخصص الحرفي"],["tools_available","الأدوات المتوفرة"],["work_samples","نماذج أعمال"],["experience_years","سنوات الخبرة"],["can_work_site","العمل في الموقع"]]'::jsonb, 49),
  ('technology-01', 'مبرمج تطبيقات', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 50),
  ('technology-02', 'مطور مواقع', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 51),
  ('technology-03', 'مصمم جرافيك', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 52),
  ('technology-04', 'مصمم واجهات UI/UX', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 53),
  ('technology-05', 'مسؤول قواعد بيانات', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 54),
  ('technology-06', 'مختص أمن معلومات', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 55),
  ('technology-07', 'فني حاسوب', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 56),
  ('technology-08', 'فني هواتف', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 57),
  ('technology-09', 'مصور فوتوغرافي', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 58),
  ('technology-10', 'محرر فيديو', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 59),
  ('technology-11', 'كاتب محتوى', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 60),
  ('technology-12', 'مسوق رقمي', 'group-technology', '[["specialty","التخصص التقني"],["technology_stack","التقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["experience_years","سنوات الخبرة"],["work_mode","حضوري أو عن بعد"]]'::jsonb, 61),
  ('transport-01', 'سائق سيارة', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 62),
  ('transport-02', 'سائق أجرة', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 63),
  ('transport-03', 'سائق حافلة', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 64),
  ('transport-04', 'سائق شاحنة', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 65),
  ('transport-05', 'سائق مقطورة', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 66),
  ('transport-06', 'سائق دراجة نارية', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 67),
  ('transport-07', 'سائق لودر', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 68),
  ('transport-08', 'مشغل معدات ثقيلة', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 69),
  ('transport-09', 'مندوب توصيل', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 70),
  ('transport-10', 'عامل نقل أثاث', 'group-transport', '[["vehicle_type","نوع المركبة أو المعدة"],["license_type","نوع رخصة القيادة"],["license_expiry","انتهاء الرخصة"],["years_driving","سنوات القيادة"],["route_experience","خبرة خطوط السير"]]'::jsonb, 71),
  ('hospitality-01', 'طباخ', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 72),
  ('hospitality-02', 'مساعد طباخ', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 73),
  ('hospitality-03', 'خباز', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 74),
  ('hospitality-04', 'عامل مطعم', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 75),
  ('hospitality-05', 'مقدم طعام', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 76),
  ('hospitality-06', 'عامل مقهى', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 77),
  ('hospitality-07', 'عامل فندق', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 78),
  ('hospitality-08', 'موظف استقبال', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 79),
  ('hospitality-09', 'عامل نظافة', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 80),
  ('hospitality-10', 'مغسل ملابس', 'group-hospitality', '[["specialty","التخصص"],["food_safety_certificate","شهادة صحة وسلامة"],["experience_years","سنوات الخبرة"],["shift","فترة العمل"],["uniform_required","الزي المطلوب"]]'::jsonb, 81),
  ('business-01', 'محاسب', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 82),
  ('business-02', 'مراجع حسابات', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 83),
  ('business-03', 'أمين صندوق', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 84),
  ('business-04', 'مدير إداري', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 85),
  ('business-05', 'موظف موارد بشرية', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 86),
  ('business-06', 'سكرتير', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 87),
  ('business-07', 'مدخل بيانات', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 88),
  ('business-08', 'موظف مشتريات', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 89),
  ('business-09', 'مندوب مبيعات', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 90),
  ('business-10', 'موظف خدمة عملاء', 'group-business', '[["specialty","مجال العمل"],["qualification","المؤهل"],["software_skills","البرامج المكتبية"],["experience_years","سنوات الخبرة"],["language_skills","اللغات"]]'::jsonb, 91),
  ('retail-01', 'بائع متجر', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 92),
  ('retail-02', 'بائع ملابس', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 93),
  ('retail-03', 'بائع مواد غذائية', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 94),
  ('retail-04', 'بائع قات', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 95),
  ('retail-05', 'موزع قات', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 96),
  ('retail-06', 'أمين مستودع', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 97),
  ('retail-07', 'عامل مخازن', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 98),
  ('retail-08', 'حارس أمن', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 99),
  ('retail-09', 'عامل محطة وقود', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 100),
  ('retail-10', 'حلاق', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 101),
  ('retail-11', 'خياط', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 102),
  ('retail-12', 'عامل صيانة عامة', 'group-retail', '[["sales_area","مجال البيع أو الخدمة"],["product_experience","خبرة المنتجات"],["cash_handling","خبرة التعامل مع النقد"],["shift","فترة العمل"],["experience_years","سنوات الخبرة"]]'::jsonb, 103),
  ('agriculture-01', 'مزارع', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 104),
  ('agriculture-02', 'عامل مزرعة', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 105),
  ('agriculture-03', 'مربي مواشٍ', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 106),
  ('agriculture-04', 'عامل دواجن', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 107),
  ('agriculture-05', 'فني ري', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 108),
  ('agriculture-06', 'عامل مصنع', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 109),
  ('agriculture-07', 'مشغل آلة إنتاج', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 110),
  ('agriculture-08', 'فني لحام', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 111),
  ('agriculture-09', 'عامل تعبئة وتغليف', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 112),
  ('agriculture-10', 'عامل منحل', 'group-agriculture', '[["specialty","مجال الزراعة أو الصناعة"],["equipment_experience","خبرة المعدات"],["safety_training","تدريب السلامة"],["experience_years","سنوات الخبرة"],["work_location","موقع العمل"]]'::jsonb, 113)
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


-- Extend the privacy-limited public view with category information needed by the app.
create or replace view public.public_job_listings
with (security_barrier = true)
as
select
  j.id,
  j.employer_id,
  j.title,
  j.description,
  j.city,
  j.district,
  j.employment_type,
  j.work_shift,
  j.salary_min,
  j.salary_max,
  j.requirements,
  j.published_at,
  coalesce(nullif(ep.organization_name, ''), 'جهة عمل موثقة') as organization_name,
  j.category_id,
  c.name_ar as category_name,
  parent.name_ar as category_group,
  j.profession_fields,
  c.profession_fields as profession_field_definitions
from public.jobs j
left join public.employer_profiles ep on ep.user_id = j.employer_id
left join public.job_categories c on c.id = j.category_id
left join public.job_categories parent on parent.id = c.parent_id
where j.status = 'published'
  and ep.verification_status = 'verified';

grant select on public.public_job_listings to anon, authenticated;
