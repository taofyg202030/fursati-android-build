export type ProfessionField = { key: string; label: string };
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
      "experience_years",
      "سنوات الخبرة"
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
    [
      "experience_years",
      "سنوات الخبرة"
    ]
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
      "teaching_experience",
      "سنوات التدريس"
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
      "experience_years",
      "سنوات الخبرة"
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
      "experience_years",
      "سنوات الخبرة"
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
      "years_driving",
      "سنوات القيادة"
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
      "experience_years",
      "سنوات الخبرة"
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
      "experience_years",
      "سنوات الخبرة"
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
    [
      "experience_years",
      "سنوات الخبرة"
    ]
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
      "experience_years",
      "سنوات الخبرة"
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
    "groupAr": "الأمن والحراسة",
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
  const groupFields = fieldSets[fieldSetKeys[index]];
  const roleFields: Record<string, [string, string][]> = {
    "retail-08": [["security_experience","أنواع المواقع والمنشآت التي سبق حراستها"],["access_control","خبرة تنظيم الدخول والخروج والتحقق من التصاريح"],["security_devices","الأجهزة الأمنية التي سبق لك استخدامها وتتقنها"],["emergency_response","التعامل مع البلاغات والطوارئ"],["security_training","الدورات والتدريبات الأمنية"]],
    "health-01": [["medical_specialty","التخصص الطبي الدقيق"],["qualification","المؤهل الطبي"],["license_number","رقم ترخيص مزاولة المهنة"],["clinical_procedures","الإجراءات الطبية التي تتقنها"],["previous_facilities","المستشفيات والمراكز السابقة"]],
    "health-02": [["dental_specialty","تخصص طب الأسنان"],["qualification","المؤهل الطبي"],["license_number","ترخيص مزاولة المهنة"],["dental_procedures","العلاجات والإجراءات التي تتقنها"],["clinic_experience","خبرة العيادات"]],
    "health-03": [["pediatric_specialty","تخصص طب الأطفال"],["qualification","المؤهل الطبي"],["license_number","ترخيص مزاولة المهنة"],["age_groups","الفئات العمرية التي تعاملت معها"],["previous_facilities","المستشفيات والمراكز السابقة"]],
    "health-04": [["obgyn_services","خدمات النساء والولادة"],["qualification","المؤهل الطبي"],["license_number","ترخيص مزاولة المهنة"],["delivery_experience","خبرة الولادة"],["previous_facilities","المستشفيات والمراكز السابقة"]],
    "health-09": [["nursing_department","قسم التمريض"],["qualification","المؤهل التمريضي"],["nursing_license","ترخيص مزاولة المهنة"],["clinical_skills","المهارات التمريضية"],["shift_experience","خبرة المناوبات"]],
    "health-08": [["pharmacy_type","نوع الصيدلة"],["qualification","المؤهل الصيدلي"],["pharmacy_license","ترخيص مزاولة المهنة"],["systems_used","أنظمة وبرامج الصيدلة"],["drug_knowledge","مجالات المعرفة الدوائية"]],
    "engineering-01": [["engineering_discipline","فرع الهندسة المدنية"],["qualification","المؤهل الهندسي"],["professional_license","الاعتماد المهني"],["engineering_software","برامج التصميم والحسابات الهندسية"],["project_experience","المشاريع المدنية السابقة"]],
    "engineering-02": [["architecture_focus","مجال العمارة والتصميم"],["qualification","المؤهل الهندسي"],["professional_license","الاعتماد المهني"],["engineering_software","برامج التصميم والنمذجة"],["portfolio_projects","المشاريع والتصاميم السابقة"]],
    "engineering-03": [["electrical_specialty","تخصص الكهرباء"],["qualification","المؤهل الهندسي"],["professional_license","الاعتماد المهني"],["electrical_tools","برامج وأجهزة الفحص"],["project_experience","مشاريع الكهرباء السابقة"]],
    "engineering-04": [["mechanical_specialty","تخصص الميكانيكا"],["qualification","المؤهل الهندسي"],["professional_license","الاعتماد المهني"],["engineering_software","برامج التصميم والمحاكاة"],["equipment_experience","المعدات والآلات التي عملت عليها"]],
    "engineering-05": [["telecom_specialty","تخصص الاتصالات"],["qualification","المؤهل الهندسي"],["professional_license","الاعتماد المهني"],["telecom_technologies","تقنيات الاتصالات"],["network_projects","مشاريع الاتصالات السابقة"]],
    "engineering-06": [["network_specialty","تخصص الشبكات"],["qualification","المؤهل الهندسي"],["certifications","الشهادات التقنية مثل CCNA وCCNP"],["network_tools","أجهزة وبرامج الشبكات"],["network_projects","مشاريع الشبكات السابقة"]],
    "engineering-07": [["survey_specialty","تخصص المساحة"],["qualification","المؤهل الهندسي"],["survey_equipment","أجهزة المساحة التي تتقنها"],["mapping_software","برامج الخرائط والمساحة"],["survey_projects","المشاريع السابقة"]],
    "engineering-08": [["road_specialty","تخصص الطرق"],["qualification","المؤهل الهندسي"],["road_software","برامج تصميم الطرق"],["site_experience","خبرة الإشراف الميداني"],["road_projects","مشاريع الطرق السابقة"]],
    "engineering-09": [["safety_specialty","مجال السلامة"],["qualification","المؤهل الهندسي"],["safety_certificates","شهادات السلامة"],["risk_tools","أنظمة تقييم المخاطر"],["site_experience","خبرة مواقع العمل"]],
    "engineering-10": [["agri_engineering","تخصص الهندسة الزراعية"],["qualification","المؤهل الهندسي"],["irrigation_systems","أنظمة الري"],["agri_equipment","المعدات الزراعية"],["farm_projects","المشاريع الزراعية السابقة"]],
    "education-01": [["education_stage","المرحلة التعليمية"],["subjects","المواد التي تدرسها"],["qualification","المؤهل التربوي"],["teaching_methods","طرق التدريس"],["school_experience","المدارس والخبرات السابقة"]],
    "education-02": [["math_topics","فروع الرياضيات التي تدرسها"],["education_stage","المراحل التي تدرسها"],["qualification","المؤهل والتخصص"],["teaching_methods","طرق التدريس والتقييم"],["school_experience","الخبرة والمدارس السابقة"]],
    "education-03": [["science_subjects","مواد العلوم التي تدرسها"],["education_stage","المراحل التي تدرسها"],["lab_experience","خبرة المختبرات والتجارب"],["qualification","المؤهل والتخصص"],["school_experience","المدارس السابقة"]],
    "education-04": [["arabic_skills","مجالات اللغة العربية"],["education_stage","المراحل التي تدرسها"],["qualification","المؤهل والتخصص"],["teaching_methods","طرق التدريس"],["school_experience","المدارس السابقة"]],
    "education-05": [["english_level","مستوى اللغة الإنجليزية"],["education_stage","المراحل التي تدرسها"],["qualification","المؤهل والتخصص"],["teaching_methods","طرق تدريس اللغة"],["certificates","شهادات اللغة والتدريس"]],
    "education-06": [["computer_subjects","مواد الحاسوب التي تدرسها"],["education_stage","المراحل التي تدرسها"],["technical_skills","البرامج والمهارات التقنية"],["qualification","المؤهل والتخصص"],["school_experience","المدارس السابقة"]],
    "transport-01": [["vehicle_types","أنواع المركبات التي تقودها"],["license_type","فئة رخصة القيادة"],["vehicle_ownership","هل تمتلك المركبة أم تعمل بمركبة الغير؟"],["driving_routes","الطرق وخطوط السير التي تعرفها"],["driving_years","سنوات خبرة القيادة"]],
    "transport-03": [["vehicle_types","أنواع الحافلات التي تقودها"],["license_type","رخصة قيادة الحافلات"],["passenger_capacity","سعة المركبات التي قدتها"],["safety_training","دورات السلامة"],["driving_years","سنوات خبرة القيادة"]],
    "transport-04": [["truck_types","أنواع الشاحنات التي تقودها"],["license_type","فئة الرخصة الثقيلة"],["cargo_types","أنواع الحمولات التي تعاملت معها"],["long_distance_routes","خبرة الخطوط الطويلة"],["driving_years","سنوات خبرة القيادة"]],
    "transport-06": [["motorcycle_types","أنواع الدراجات النارية"],["license_type","رخصة قيادة الدراجة"],["delivery_experience","خبرة التوصيل"],["service_area","المناطق التي تغطيها"],["driving_years","سنوات خبرة القيادة"]],
    "transport-07": [["heavy_equipment","المعدات التي تجيد تشغيلها"],["operator_license","رخصة أو شهادة تشغيل المعدات"],["site_types","أنواع مواقع العمل"],["safety_training","تدريب السلامة"],["operating_years","سنوات خبرة التشغيل"]]
  };
  const defaults: Record<string, [string, string][]> = {
    health: [["specialty","التخصص الصحي"],["qualification","المؤهل المهني"],["license_number","الترخيص المهني"],["clinical_skills","المهارات والإجراءات التي تتقنها"],["previous_facilities","جهات العمل السابقة"]],
    engineering: [["engineering_discipline","الفرع الهندسي"],["qualification","المؤهل الهندسي"],["professional_license","الاعتماد المهني"],["software_tools","البرامج والأدوات الهندسية"],["previous_projects","المشاريع السابقة"]],
    education: [["education_stage","المرحلة التعليمية"],["subject","المادة أو التخصص الدراسي"],["qualification","المؤهل التربوي"],["teaching_methods","طرق التدريس"],["teaching_experience","سنوات وخبرات التدريس"]],
    trade: [["trade_specialty","نوع العمل الحرفي"],["tools_available","الأدوات والمعدات التي تتقن استخدامها"],["work_samples","نماذج الأعمال"],["work_sites","أنواع مواقع العمل"],["previous_work","الأعمال السابقة"]],
    digital: [["digital_specialty","التخصص التقني"],["programming_languages","اللغات والتقنيات والبرامج"],["portfolio_url","رابط معرض الأعمال"],["project_types","أنواع المشاريع المنفذة"],["work_mode","حضوري أو عن بُعد"]],
    driver: [["vehicle_types","أنواع المركبات أو المعدات"],["license_type","نوع رخصة القيادة"],["vehicle_ownership","ملكية المركبة"],["route_experience","خبرة خطوط السير"],["driving_years","سنوات خبرة القيادة"]],
    hospitality: [["hospitality_specialty","التخصص في المطاعم أو الضيافة"],["food_safety_certificate","شهادة الصحة والسلامة"],["kitchen_tools","الأجهزة والمعدات التي تتقنها"],["service_types","أنواع الخدمات التي تجيدها"],["previous_work","جهات العمل السابقة"]],
    office: [["office_specialty","مجال العمل الإداري أو المالي"],["qualification","المؤهل"],["software_skills","البرامج والأنظمة التي تتقنها"],["professional_certificates","الشهادات المهنية"],["previous_work","جهات العمل السابقة"]],
    retail: [["sales_area","مجال البيع أو الخدمة"],["products_experience","المنتجات التي لديك خبرة بها"],["pos_systems","أنظمة نقاط البيع والمخزون"],["customer_service","خبرة خدمة العملاء"],["previous_work","جهات العمل السابقة"]],
    agri: [["agriculture_specialty","مجال الزراعة أو الإنتاج"],["equipment_experience","المعدات والآلات التي تتقنها"],["safety_training","تدريب السلامة"],["production_types","المحاصيل أو المنتجات التي تعاملت معها"],["previous_work","المزارع أو المنشآت السابقة"]]
  };
  const selectedFields = roleFields[item.slug] ?? defaults[fieldSetKeys[index]] ?? groupFields;
  return { ...item, fields: selectedFields.map(([key, label]) => ({ key, label })) };
}).concat([
  {
    slug: "construction-16",
    nameAr: "عامل صبّيات",
    groupAr: "البناء والحرف",
    fields: [
      { key: "concrete_work", label: "أعمال الصبّيات التي تتقنها" },
      { key: "formwork", label: "خبرة الشدّات والقوالب" },
      { key: "equipment", label: "المعدات التي تستخدمها" },
      { key: "site_safety", label: "تدريب السلامة في مواقع البناء" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "construction-17",
    nameAr: "ميكانيكي سيارات",
    groupAr: "البناء والحرف",
    fields: [
      { key: "vehicle_specialty", label: "تخصص صيانة المركبات" },
      { key: "diagnostic_tools", label: "أجهزة الفحص والتشخيص" },
      { key: "vehicle_systems", label: "أنظمة المحرك والكهرباء والفرامل" },
      { key: "workshop_experience", label: "خبرة الورش ومراكز الصيانة" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "agriculture-11",
    nameAr: "مزارع قات",
    groupAr: "الزراعة والصناعة",
    fields: [
      { key: "qat_farming_experience", label: "خبرة زراعة القات والعناية به" },
      { key: "irrigation_methods", label: "طرق الري المستخدمة" },
      { key: "farm_tasks", label: "أعمال الزراعة والتقليم والحصاد" },
      { key: "farm_equipment", label: "المعدات الزراعية التي تستخدمها" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-11",
    nameAr: "عامل توصيل طلبات",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "delivery_types", label: "أنواع الطلبات التي توصلها" },
      { key: "delivery_area", label: "مناطق التوصيل" },
      { key: "vehicle_type", label: "وسيلة التوصيل" },
      { key: "cash_handling", label: "خبرة تحصيل قيمة الطلبات" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-12",
    nameAr: "موزع بضائع",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "goods_types", label: "أنواع البضائع التي توزعها" },
      { key: "distribution_area", label: "مناطق التوزيع" },
      { key: "vehicle_type", label: "وسيلة النقل" },
      { key: "loading_experience", label: "خبرة التحميل والتسليم" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-13",
    nameAr: "مندوب توصيل طلبات",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "delivery_platforms", label: "خبرة تطبيقات ومنصات التوصيل" },
      { key: "delivery_area", label: "مناطق التوصيل" },
      { key: "vehicle_type", label: "وسيلة التوصيل" },
      { key: "customer_service", label: "خبرة التعامل مع العملاء" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-14",
    nameAr: "موزع مواد غذائية",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "food_products", label: "المنتجات الغذائية التي توزعها" },
      { key: "distribution_area", label: "مناطق التوزيع" },
      { key: "storage_transport", label: "خبرة حفظ ونقل المواد الغذائية" },
      { key: "vehicle_type", label: "وسيلة النقل" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "agriculture-12",
    nameAr: "مبزغ قات",
    groupAr: "الزراعة والصناعة",
    fields: [
      { key: "qat_harvest_experience", label: "خبرة تبزيغ وتجهيز القات" },
      { key: "qat_varieties", label: "أنواع القات التي تتعامل معها" },
      { key: "farm_tasks", label: "المهام الزراعية التي تجيدها" },
      { key: "work_location", label: "موقع العمل" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "security-02",
    nameAr: "حارس منشآت",
    groupAr: "الأمن والحراسة",
    fields: [
      { key: "facility_types", label: "أنواع المنشآت التي عملت بها" },
      { key: "access_control", label: "خبرة تنظيم الدخول والخروج" },
      { key: "shift", label: "فترات العمل المتاحة" },
      { key: "security_training", label: "الدورات الأمنية" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "retail-13",
    nameAr: "موزع منتجات",
    groupAr: "التجارة والخدمات",
    fields: [
      { key: "product_types", label: "المنتجات التي تقوم بتوزيعها" },
      { key: "sales_area", label: "منطقة التوزيع" },
      { key: "customer_network", label: "خبرة التعامل مع المتاجر والعملاء" },
      { key: "vehicle_type", label: "وسيلة النقل" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-15",
    nameAr: "مندوب توزيع",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "distribution_products", label: "المنتجات التي توزعها" },
      { key: "distribution_routes", label: "خطوط ومناطق التوزيع" },
      { key: "customer_accounts", label: "خبرة التعامل مع نقاط البيع" },
      { key: "vehicle_type", label: "وسيلة النقل" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-16",
    nameAr: "موزع طلبات",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "order_types", label: "أنواع الطلبات" },
      { key: "delivery_area", label: "مناطق التوزيع والتوصيل" },
      { key: "vehicle_type", label: "وسيلة التوصيل" },
      { key: "cash_handling", label: "خبرة استلام وتسليم الطلبات" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-17",
    nameAr: "عامل توصيل مطاعم",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "restaurant_delivery", label: "خبرة توصيل طلبات المطاعم" },
      { key: "delivery_area", label: "مناطق التوصيل" },
      { key: "vehicle_type", label: "وسيلة التوصيل" },
      { key: "customer_service", label: "التعامل مع العملاء" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-18",
    nameAr: "موزع مياه",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "water_delivery_types", label: "أنواع وأحجام عبوات المياه" },
      { key: "distribution_area", label: "مناطق التوزيع" },
      { key: "vehicle_type", label: "وسيلة النقل" },
      { key: "loading_experience", label: "خبرة التحميل والتنزيل" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  },
  {
    slug: "transport-19",
    nameAr: "موزع غاز",
    groupAr: "النقل والقيادة",
    fields: [
      { key: "gas_distribution_area", label: "مناطق التوزيع" },
      { key: "safety_training", label: "التدريب على سلامة نقل وتداول أسطوانات الغاز" },
      { key: "vehicle_type", label: "وسيلة النقل" },
      { key: "customer_service", label: "خبرة التعامل مع العملاء" },
      { key: "experience_years", label: "سنوات الخبرة" }
    ]
  }
]);

export const professionGroups = [...new Set(professionCategories.map(item => item.groupAr))];
export const getProfession = (slug: string) => professionCategories.find(item => item.slug === slug);
