export type ProfessionField = { key: string; label: string; options?: string[]; inputType?: string; required?: boolean; placeholder?: string };
export type ProfessionCategory = { slug: string; nameAr: string; groupAr: string; fields: ProfessionField[] };

const fieldSets: Record<string, [string, string][]> = {
  "health": [
    [
      "specialty",
      "التخصص"
    ],
    [
      "qualification",
      "المؤهل العلمي"
    ],
    [
      "license_number",
      "رقم الترخيص المهني"
    ],
    [
      "shift",
      "فترة العمل"
    ]
  ],
  "engineering": [
    [
      "engineering_discipline",
      "التخصص الهندسي"
    ],
    [
      "qualification",
      "المؤهل العلمي"
    ],
    [
      "professional_license",
      "الاعتماد المهني"
    ],
    [
      "software_tools",
      "البرامج والأدوات"
    ],
  ],
  "education": [
    [
      "subject",
      "المادة"
    ],
    [
      "education_level",
      "المرحلة الدراسية"
    ],
    [
      "qualification",
      "المؤهل العلمي"
    ],
    [
      "curriculum",
      "المنهج"
    ]
  ],
  "trade": [
    [
      "trade_specialty",
      "التخصص الحرفي"
    ],
    [
      "tools_available",
      "الأدوات المتوفرة"
    ],
    [
      "work_samples",
      "نماذج أعمال"
    ],
    [
      "can_work_site",
      "العمل في الموقع"
    ]
  ],
  "digital": [
    [
      "specialty",
      "التخصص التقني"
    ],
    [
      "technology_stack",
      "التقنيات والبرامج"
    ],
    [
      "portfolio_url",
      "رابط معرض الأعمال"
    ],
    [
      "work_mode",
      "حضوري أو عن بعد"
    ]
  ],
  "driver": [
    [
      "vehicle_type",
      "نوع المركبة أو المعدة"
    ],
    [
      "license_type",
      "نوع رخصة القيادة"
    ],
    [
      "license_expiry",
      "انتهاء الرخصة"
    ],
    [
      "route_experience",
      "خبرة خطوط السير"
    ]
  ],
  "hospitality": [
    [
      "specialty",
      "التخصص"
    ],
    [
      "food_safety_certificate",
      "شهادة صحة وسلامة"
    ],
    [
      "shift",
      "فترة العمل"
    ],
    [
      "uniform_required",
      "الزي المطلوب"
    ]
  ],
  "office": [
    [
      "specialty",
      "مجال العمل"
    ],
    [
      "qualification",
      "المؤهل"
    ],
    [
      "software_skills",
      "البرامج المكتبية"
    ],
    [
      "language_skills",
      "اللغات"
    ]
  ],
  "retail": [
    [
      "sales_area",
      "مجال البيع أو الخدمة"
    ],
    [
      "product_experience",
      "خبرة المنتجات"
    ],
    [
      "cash_handling",
      "خبرة التعامل مع النقد"
    ],
    [
      "shift",
      "فترة العمل"
    ],
  ],
  "agri": [
    [
      "specialty",
      "مجال الزراعة أو الصناعة"
    ],
    [
      "equipment_experience",
      "خبرة المعدات"
    ],
    [
      "safety_training",
      "تدريب السلامة"
    ],
    [
      "work_location",
      "موقع العمل"
    ]
  ]
};

// 113 initial occupation categories. Extend this catalog without changing existing slugs.
export const professionCategories: ProfessionCategory[] = [
  {
    "slug": "health-01",
    "nameAr": "طبيب عام",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-02",
    "nameAr": "طبيب أسنان",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-03",
    "nameAr": "طبيب أطفال",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-04",
    "nameAr": "طبيب نساء وولادة",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-05",
    "nameAr": "طبيب باطنية",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-06",
    "nameAr": "طبيب عظام",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-07",
    "nameAr": "طبيب عيون",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-08",
    "nameAr": "صيدلي",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-09",
    "nameAr": "ممرض",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-10",
    "nameAr": "فني مختبر",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-11",
    "nameAr": "فني أشعة",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-12",
    "nameAr": "قابلة",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-13",
    "nameAr": "أخصائي علاج طبيعي",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "health-14",
    "nameAr": "أخصائي تغذية",
    "groupAr": "الصحة والطب",
    "fields": []
  },
  {
    "slug": "engineering-01",
    "nameAr": "مهندس مدني",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-02",
    "nameAr": "مهندس معماري",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-03",
    "nameAr": "مهندس كهرباء",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-04",
    "nameAr": "مهندس ميكانيكا",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-05",
    "nameAr": "مهندس اتصالات",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-06",
    "nameAr": "مهندس شبكات",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-07",
    "nameAr": "مهندس مساحة",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-08",
    "nameAr": "مهندس طرق",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-09",
    "nameAr": "مهندس سلامة",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "engineering-10",
    "nameAr": "مهندس زراعي",
    "groupAr": "الهندسة",
    "fields": []
  },
  {
    "slug": "education-01",
    "nameAr": "معلم ابتدائي",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-02",
    "nameAr": "معلم رياضيات",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-03",
    "nameAr": "معلم علوم",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-04",
    "nameAr": "معلم لغة عربية",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-05",
    "nameAr": "معلم لغة إنجليزية",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-06",
    "nameAr": "معلم حاسوب",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-07",
    "nameAr": "معلم قرآن",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-08",
    "nameAr": "مدرس جامعي",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-09",
    "nameAr": "مدرب مهني",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "education-10",
    "nameAr": "مشرف تربوي",
    "groupAr": "التعليم والتدريب",
    "fields": []
  },
  {
    "slug": "construction-01",
    "nameAr": "عامل بناء",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-02",
    "nameAr": "مبلط سيراميك",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-03",
    "nameAr": "نجار",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-04",
    "nameAr": "حداد",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-05",
    "nameAr": "سباك",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-06",
    "nameAr": "كهربائي مبانٍ",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-07",
    "nameAr": "فني ألمنيوم",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-08",
    "nameAr": "فني زجاج",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-09",
    "nameAr": "دهان مبانٍ",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-10",
    "nameAr": "عامل جبس وديكور",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-11",
    "nameAr": "عامل رخام",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-12",
    "nameAr": "عامل عزل",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-13",
    "nameAr": "فني تكييف",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-14",
    "nameAr": "فني مصاعد",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "construction-15",
    "nameAr": "عامل تحميل وتنزيل",
    "groupAr": "البناء والحرف",
    "fields": []
  },
  {
    "slug": "technology-01",
    "nameAr": "مبرمج تطبيقات",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-02",
    "nameAr": "مطور مواقع",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-03",
    "nameAr": "مصمم جرافيك",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-04",
    "nameAr": "مصمم واجهات UI/UX",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-05",
    "nameAr": "مسؤول قواعد بيانات",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-06",
    "nameAr": "مختص أمن معلومات",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-07",
    "nameAr": "فني حاسوب",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-08",
    "nameAr": "فني هواتف",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-09",
    "nameAr": "مصور فوتوغرافي",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-10",
    "nameAr": "محرر فيديو",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-11",
    "nameAr": "كاتب محتوى",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "technology-12",
    "nameAr": "مسوق رقمي",
    "groupAr": "التقنية والإبداع",
    "fields": []
  },
  {
    "slug": "transport-01",
    "nameAr": "سائق سيارة",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-02",
    "nameAr": "سائق أجرة",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-03",
    "nameAr": "سائق حافلة",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-04",
    "nameAr": "سائق شاحنة",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-05",
    "nameAr": "سائق مقطورة",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-06",
    "nameAr": "سائق دراجة نارية",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-07",
    "nameAr": "سائق لودر",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-08",
    "nameAr": "مشغل معدات ثقيلة",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-09",
    "nameAr": "مندوب توصيل",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "transport-10",
    "nameAr": "عامل نقل أثاث",
    "groupAr": "النقل والقيادة",
    "fields": []
  },
  {
    "slug": "hospitality-01",
    "nameAr": "طباخ",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-02",
    "nameAr": "مساعد طباخ",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-03",
    "nameAr": "خباز",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-04",
    "nameAr": "عامل مطعم",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-05",
    "nameAr": "مقدم طعام",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-06",
    "nameAr": "عامل مقهى",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-07",
    "nameAr": "عامل فندق",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-08",
    "nameAr": "موظف استقبال",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-09",
    "nameAr": "عامل نظافة",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "hospitality-10",
    "nameAr": "مغسل ملابس",
    "groupAr": "الضيافة والمطاعم",
    "fields": []
  },
  {
    "slug": "business-01",
    "nameAr": "محاسب",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-02",
    "nameAr": "مراجع حسابات",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-03",
    "nameAr": "أمين صندوق",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-04",
    "nameAr": "مدير إداري",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-05",
    "nameAr": "موظف موارد بشرية",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-06",
    "nameAr": "سكرتير",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-07",
    "nameAr": "مدخل بيانات",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-08",
    "nameAr": "موظف مشتريات",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-09",
    "nameAr": "مندوب مبيعات",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "business-10",
    "nameAr": "موظف خدمة عملاء",
    "groupAr": "الإدارة والمال",
    "fields": []
  },
  {
    "slug": "retail-01",
    "nameAr": "بائع متجر",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-02",
    "nameAr": "بائع ملابس",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-03",
    "nameAr": "بائع مواد غذائية",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-04",
    "nameAr": "بائع قات",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-05",
    "nameAr": "موزع قات",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-06",
    "nameAr": "أمين مستودع",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-07",
    "nameAr": "عامل مخازن",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-08",
    "nameAr": "حارس أمن",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-09",
    "nameAr": "عامل محطة وقود",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-10",
    "nameAr": "حلاق",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-11",
    "nameAr": "خياط",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "retail-12",
    "nameAr": "عامل صيانة عامة",
    "groupAr": "التجارة والخدمات",
    "fields": []
  },
  {
    "slug": "agriculture-01",
    "nameAr": "مزارع",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-02",
    "nameAr": "عامل مزرعة",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-03",
    "nameAr": "مربي مواشٍ",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-04",
    "nameAr": "عامل دواجن",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-05",
    "nameAr": "فني ري",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-06",
    "nameAr": "عامل مصنع",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-07",
    "nameAr": "مشغل آلة إنتاج",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-08",
    "nameAr": "فني لحام",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-09",
    "nameAr": "عامل تعبئة وتغليف",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  },
  {
    "slug": "agriculture-10",
    "nameAr": "عامل منحل",
    "groupAr": "الزراعة والصناعة",
    "fields": []
  }
].map((item, index) => {
  const fieldSetKeys = ["health","health","health","health","health","health","health","health","health","health","health","health","health","health","engineering","engineering","engineering","engineering","engineering","engineering","engineering","engineering","engineering","engineering","education","education","education","education","education","education","education","education","education","education","trade","trade","trade","trade","trade","trade","trade","trade","trade","trade","trade","trade","trade","trade","trade","digital","digital","digital","digital","digital","digital","digital","digital","digital","digital","digital","digital","driver","driver","driver","driver","driver","driver","driver","driver","driver","driver","hospitality","hospitality","hospitality","hospitality","hospitality","hospitality","hospitality","hospitality","hospitality","hospitality","office","office","office","office","office","office","office","office","office","office","retail","retail","retail","retail","retail","retail","retail","retail","retail","retail","retail","retail","agri","agri","agri","agri","agri","agri","agri","agri","agri","agri"];
  const sharedFields = fieldSets[fieldSetKeys[index]].map(([key, label]) => ({ key, label }));
  const technicalFields: Record<string, ProfessionField[]> = {
    "technology-01": [{ key: "programming_languages", label: "لغات البرمجة" }, { key: "platforms", label: "منصات تطوير التطبيقات" }, { key: "frameworks", label: "الأطر والمكتبات" }, { key: "portfolio_url", label: "رابط نماذج التطبيقات" }],
    "technology-02": [{ key: "programming_languages", label: "لغات البرمجة" }, { key: "frontend_backend", label: "تخصص الواجهات أو الخوادم" }, { key: "frameworks", label: "الأطر وأنظمة إدارة المحتوى" }, { key: "portfolio_url", label: "رابط المواقع المنفذة" }],
    "technology-03": [{ key: "design_tools", label: "برامج التصميم" }, { key: "design_specialty", label: "مجال التصميم" }, { key: "portfolio_url", label: "رابط معرض التصاميم" }],
    "technology-04": [{ key: "design_tools", label: "أدوات UI/UX" }, { key: "prototyping_tools", label: "أدوات النماذج الأولية" }, { key: "portfolio_url", label: "رابط نماذج الواجهات" }],
    "technology-05": [{ key: "database_systems", label: "أنظمة قواعد البيانات" }, { key: "query_languages", label: "لغات الاستعلام" }, { key: "data_tools", label: "أدوات إدارة وتحليل البيانات" }],
    "technology-06": [{ key: "security_specialty", label: "مجال أمن المعلومات" }, { key: "security_tools", label: "أدوات الحماية والاختبار" }, { key: "certifications", label: "الشهادات المهنية" }],
    "technology-07": [{ key: "hardware_skills", label: "صيانة مكونات الحاسوب" }, { key: "operating_systems", label: "أنظمة التشغيل" }, { key: "network_skills", label: "الشبكات والدعم الفني" }],
    "technology-08": [{ key: "phone_brands", label: "ماركات الهواتف التي تتقن صيانتها" }, { key: "repair_specialty", label: "تخصص الصيانة" }, { key: "repair_tools", label: "أجهزة وأدوات الصيانة" }],
    "technology-09": [{ key: "photography_type", label: "أنواع التصوير" }, { key: "camera_equipment", label: "الكاميرات ومعدات التصوير" }, { key: "editing_software", label: "برامج معالجة الصور" }, { key: "portfolio_url", label: "رابط معرض الصور" }],
    "technology-10": [{ key: "editing_software", label: "برامج المونتاج" }, { key: "video_specialty", label: "نوع إنتاج الفيديو" }, { key: "motion_graphics", label: "الموشن جرافيك والمؤثرات" }, { key: "portfolio_url", label: "رابط نماذج الفيديو" }],
    "technology-11": [{ key: "content_types", label: "أنواع المحتوى" }, { key: "writing_languages", label: "لغات الكتابة" }, { key: "seo_skills", label: "تحسين محركات البحث" }, { key: "portfolio_url", label: "رابط نماذج الكتابة" }],
    "technology-12": [{ key: "marketing_channels", label: "قنوات التسويق" }, { key: "marketing_tools", label: "أدوات التسويق والتحليل" }, { key: "campaign_types", label: "أنواع الحملات" }, { key: "portfolio_url", label: "رابط نماذج الحملات" }]
  };
  const choices: Record<string, string[]> = {
    specialty: ["عام", "أطفال", "نساء وولادة", "باطنية", "جراحة", "أسنان", "عيون", "قلب", "جلدية", "طوارئ", "أخرى"],
    qualification: ["ثانوية عامة", "دبلوم", "بكالوريوس", "ماجستير", "دكتوراه", "زمالة", "شهادة مهنية"],
    shift: ["صباحي", "مسائي", "ليلي", "مناوبات", "مرن"],
    engineering_discipline: ["مدني", "معماري", "كهرباء", "ميكانيكا", "اتصالات", "شبكات", "مساحة", "طرق", "سلامة", "زراعي"],
    education_level: ["روضة", "ابتدائي", "إعدادي", "ثانوي", "جامعي", "تدريب مهني"],
    vehicle_type: ["سيارة", "أجرة", "حافلة", "شاحنة", "مقطورة", "دراجة نارية", "لودر", "معدات ثقيلة"],
    license_type: ["خصوصي", "عمومي", "نقل ثقيل", "دراجة نارية", "معدات ثقيلة"],
    work_mode: ["حضوري", "عن بُعد", "هجين"],
    can_work_site: ["نعم", "لا", "حسب الاتفاق"],
    work_location: ["موقع زراعي", "مصنع", "ورشة", "ميداني", "حسب الاتفاق"]
  };
  const optionalKeys = new Set(["portfolio_url", "work_samples", "license_expiry", "route_experience", "uniform_required"]);
  const baseFields: ProfessionField[] = technicalFields[item.slug] ?? sharedFields.map(([key, label]) => ({ key, label }));
  const fields = baseFields.map(field => {
    const { key, label } = field;
    return {
    ...field,
    ...(choices[key] ? { options: choices[key] } : {}),
    ...(key === "portfolio_url" ? { inputType: "url", placeholder: "https://" } : {}),
    ...(key === "license_expiry" ? { inputType: "date" } : {}),
    required: !optionalKeys.has(key),
    ...(!choices[key] && !["portfolio_url","license_expiry"].includes(key) ? { placeholder: "اكتب " + label + " بالتفصيل" } : {})
  };
  });
  return { ...item, fields };
});

export const professionGroups = [...new Set(professionCategories.map(item => item.groupAr))];
export const getProfession = (slug: string) => professionCategories.find(item => item.slug === slug);
