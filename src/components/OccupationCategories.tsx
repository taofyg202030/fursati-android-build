import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

type JobCategoryRow = { category_name: string | null; category_group: string | null };
type CategoryCard = {
  title: string;
  emoji: string;
  searchTerm: string;
  names?: string[];
  groups?: string[];
  other?: boolean;
};

const categoryCards: CategoryCard[] = [
  { title: "الأطباء", emoji: "🩺", searchTerm: "طبيب عام|طبيب أسنان|طبيب أطفال|طبيب نساء وولادة|طبيب باطنية|طبيب عظام|طبيب عيون|الصحة والطب", names: ["طبيب عام", "طبيب أسنان", "طبيب أطفال", "طبيب نساء وولادة", "طبيب باطنية", "طبيب عظام", "طبيب عيون"] },
  { title: "المهندسون", emoji: "🦺", searchTerm: "مهندس مدني|مهندس معماري|مهندس كهرباء|مهندس ميكانيكا|مهندس اتصالات|مهندس شبكات|مهندس مساحة|مهندس طرق|مهندس سلامة|مهندس زراعي|الهندسة", groups: ["الهندسة"] },
  { title: "الممرضون", emoji: "💗", searchTerm: "ممرض", names: ["ممرض"] },
  { title: "المحاسبون", emoji: "🧮", searchTerm: "محاسب|مراجع حسابات", names: ["محاسب", "مراجع حسابات"] },
  { title: "المعلمون", emoji: "🎓", searchTerm: "معلم ابتدائي|معلم رياضيات|معلم علوم|معلم لغة عربية|معلم لغة إنجليزية|معلم حاسوب|معلم قرآن|مدرس جامعي|مدرب مهني|مشرف تربوي|التعليم والتدريب", groups: ["التعليم والتدريب"] },
  { title: "المبرمجون ومطورو التطبيقات والمواقع", emoji: "💻", searchTerm: "مبرمج تطبيقات|مطور مواقع", names: ["مبرمج تطبيقات", "مطور مواقع"] },
  { title: "تقنيو الحاسوب", emoji: "🖥️", searchTerm: "فني حاسوب", names: ["فني حاسوب"] },
  { title: "مصممو الجرافيك", emoji: "🎨", searchTerm: "مصمم جرافيك", names: ["مصمم جرافيك"] },
  { title: "الخدمات الصحية", emoji: "🏥", searchTerm: "طبيب عام|طبيب أسنان|طبيب أطفال|طبيب نساء وولادة|طبيب باطنية|طبيب عظام|طبيب عيون|صيدلي|ممرض|فني مختبر|فني أشعة|قابلة|أخصائي علاج طبيعي|أخصائي تغذية|الصحة والطب", groups: ["الصحة والطب"] },
  { title: "عمال البناء", emoji: "🧱", searchTerm: "عامل بناء", names: ["عامل بناء"] },
  { title: "عمال البناء والصبّيات", emoji: "🏗️", searchTerm: "عامل صبّيات", names: ["عامل صبّيات"] },
  { title: "النجارون", emoji: "🔨", searchTerm: "نجار", names: ["نجار"] },
  { title: "السباكون", emoji: "🔧", searchTerm: "سباك", names: ["سباك"] },
  { title: "الكهربائيون", emoji: "⚡", searchTerm: "كهربائي", names: ["كهربائي مبانٍ"] },
  { title: "الميكانيكيون", emoji: "🚗", searchTerm: "ميكانيكي", names: ["ميكانيكي سيارات"] },
  { title: "السائقون", emoji: "🚕", searchTerm: "سائق سيارة|سائق أجرة|سائق حافلة|سائق شاحنة|سائق مقطورة|سائق دراجة نارية|سائق لودر|مشغل معدات ثقيلة|مندوب توصيل|مندوب توصيل طلبات|عامل توصيل طلبات|موزع بضائع|موزع مواد غذائية|عامل نقل أثاث|النقل والقيادة", groups: ["النقل والقيادة"] },
  { title: "عمال التحميل والتنزيل", emoji: "📦", searchTerm: "عامل تحميل وتنزيل", names: ["عامل تحميل وتنزيل"] },
  { title: "عمال النظافة", emoji: "🧹", searchTerm: "عامل نظافة", names: ["عامل نظافة"] },
  { title: "الطهاة", emoji: "👨‍🍳", searchTerm: "طباخ", names: ["طباخ", "مساعد طباخ"] },
  { title: "حراس الأمن", emoji: "🛡️", searchTerm: "حارس أمن|حارس منشآت", names: ["حارس أمن", "حارس منشآت"] },
  { title: "المزارعون", emoji: "🌱", searchTerm: "مزارع|عامل مزرعة|مربي مواشٍ|عامل دواجن|فني ري", names: ["مزارع", "عامل مزرعة", "مربي مواشٍ", "عامل دواجن", "فني ري"] },
  { title: "الحرفيون", emoji: "🛠️", searchTerm: "مبلط سيراميك|نجار|حداد|سباك|كهربائي مبانٍ|فني ألمنيوم|فني زجاج|دهان مبانٍ|عامل جبس وديكور|عامل رخام|عامل عزل|فني تكييف|فني مصاعد|فني لحام|ميكانيكي سيارات|عامل صيانة عامة", groups: ["البناء والحرف"] },
  { title: "مندوبو التوصيل وعمال توصيل الطلبات", emoji: "🛵", searchTerm: "مندوب توصيل|مندوب توصيل طلبات|عامل توصيل طلبات|عامل توصيل مطاعم|موزع طلبات", names: ["مندوب توصيل", "مندوب توصيل طلبات", "عامل توصيل طلبات", "عامل توصيل مطاعم", "موزع طلبات"] },
  { title: "مزارعو القات", emoji: "🌿", searchTerm: "مزارع قات", names: ["مزارع قات"] },
  { title: "مبزّغو القات", emoji: "🍂", searchTerm: "مبزغ قات|مبزغين قات", names: ["مبزغ قات"] },
  { title: "الموزعون", emoji: "🚚", searchTerm: "موزع بضائع|موزع منتجات|موزع مواد غذائية|موزع قات|مندوب توزيع|موزع طلبات|موزع مياه|موزع غاز", names: ["موزع بضائع", "موزع منتجات", "موزع مواد غذائية", "موزع قات", "مندوب توزيع", "موزع طلبات", "موزع مياه", "موزع غاز"] },
  { title: "موزعو وبائعو القات", emoji: "🍃", searchTerm: "بائع قات|موزع قات", names: ["بائع قات", "موزع قات"] },
  { title: "التجارة والمبيعات", emoji: "🛒", searchTerm: "بائع متجر|بائع ملابس|بائع مواد غذائية|بائع قات|موزع قات|مندوب مبيعات|موظف خدمة عملاء", groups: ["التجارة والخدمات"], names: ["مندوب مبيعات"] },
  { title: "الأعمال الإدارية والمحاسبة", emoji: "🗂️", searchTerm: "محاسب|مراجع حسابات|أمين صندوق|مدير إداري|موظف موارد بشرية|سكرتير|مدخل بيانات|موظف مشتريات|مندوب مبيعات|موظف خدمة عملاء", groups: ["الإدارة والمال"] },
  { title: "مهن أخرى", emoji: "💼", searchTerm: "مهنة أخرى", other: true }
];

function matchesCategory(job: JobCategoryRow, category: CategoryCard) {
  return Boolean(
    (job.category_name && category.names?.includes(job.category_name)) ||
    (job.category_group && category.groups?.includes(job.category_group))
  );
}

export default function OccupationCategories({ onExplore, isAdmin = false }: { onExplore: (term: string, title: string) => void; isAdmin?: boolean }) {
  const [jobs, setJobs] = useState<JobCategoryRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!supabase) { setLoaded(true); return; }
    const client = supabase;
    let active = true;
    const loadCounts = async () => {
      const { data, error } = await client.from("jobs")
        .select("category_name,category_group")
        .eq("status", "published")
        .limit(2000);
      if (!active) return;
      if (!error) setJobs((data ?? []) as JobCategoryRow[]);
      setLoaded(true);
    };
    void loadCounts();
    const channel = client.channel("occupation-category-counts")
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs" }, () => { void loadCounts(); })
      .subscribe();
    return () => {
      active = false;
      void supabase?.removeChannel(channel);
    };
  }, []);

  const counts = useMemo(() => categoryCards.map(category =>
    jobs.filter(job => matchesCategory(job, category)).length
  ), [jobs]);
  const featuredTitles = ["الأطباء", "المهندسون", "حراس الأمن", "المعلمون", "عمال البناء", "مندوبو التوصيل وعمال توصيل الطلبات", "الأعمال الإدارية والمحاسبة", "مهن أخرى"];
  const visibleCategories = isAdmin || showAll
    ? categoryCards
    : categoryCards.filter(category => featuredTitles.includes(category.title));

  return <section className="occupation-section">
    <div className="section-heading">
      <div><span className="section-kicker">اختر المجال أولاً</span><h2>استكشف فرص العمل حسب المهنة</h2></div>
    </div>
    <div className="occupation-card-grid">
      {visibleCategories.map(category => {
        const index = categoryCards.indexOf(category);
        const count = counts[index] ?? 0;
        return <button type="button" className="occupation-card occupation-category-tile" key={category.title}
          onClick={() => onExplore(category.searchTerm, category.title)} aria-label={`استكشف ${category.title}`}>
          <span className="occupation-tile-emoji" aria-hidden="true">{category.emoji}</span>
          <strong>{category.title}</strong>
          <span className="occupation-explore">
            {category.other ? "استكشف الفرص المتاحة" : !loaded || count === 0 ? "استكشف الفرص المتاحة" : count === 1 ? "1 وظيفة متاحة" : `${count.toLocaleString("ar-YE")} وظائف متاحة`}
            <span aria-hidden="true">←</span>
          </span>
        </button>;
      })}
    </div>
    {!isAdmin && categoryCards.length > featuredTitles.length && <button
      type="button"
      className="text-button occupation-show-more"
      onClick={() => setShowAll(value => !value)}
      aria-expanded={showAll}
    >
      {showAll ? "عرض مجالات أقل ↑" : "عرض المزيد من المجالات ↓"}
    </button>}
  </section>;
}
