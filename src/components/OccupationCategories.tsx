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
  { title: "الأطباء", emoji: "🩺", searchTerm: "طبيب", names: ["طبيب عام", "طبيب أسنان", "طبيب أطفال", "طبيب نساء وولادة", "طبيب باطنية", "طبيب عظام", "طبيب عيون"] },
  { title: "المهندسون", emoji: "🦺", searchTerm: "الهندسة", groups: ["الهندسة"] },
  { title: "الممرضون", emoji: "💗", searchTerm: "ممرض", names: ["ممرض"] },
  { title: "المحاسبون", emoji: "🧮", searchTerm: "محاسب", names: ["محاسب", "مراجع حسابات"] },
  { title: "المعلمون", emoji: "🎓", searchTerm: "التعليم والتدريب", groups: ["التعليم والتدريب"] },
  { title: "المبرمجون ومطورو التطبيقات والمواقع", emoji: "💻", searchTerm: "التقنية والإبداع", names: ["مبرمج تطبيقات", "مطور مواقع"] },
  { title: "تقنيو الحاسوب", emoji: "🖥️", searchTerm: "فني حاسوب", names: ["فني حاسوب"] },
  { title: "مصممو الجرافيك", emoji: "🎨", searchTerm: "مصمم جرافيك", names: ["مصمم جرافيك"] },
  { title: "الخدمات الصحية", emoji: "🏥", searchTerm: "الصحة والطب", groups: ["الصحة والطب"] },
  { title: "عمال البناء", emoji: "🧱", searchTerm: "عامل بناء", names: ["عامل بناء"] },
  { title: "عمال البناء والصبّيات", emoji: "🏗️", searchTerm: "عامل صبّيات", names: ["عامل صبّيات"] },
  { title: "النجارون", emoji: "🔨", searchTerm: "نجار", names: ["نجار"] },
  { title: "السباكون", emoji: "🔧", searchTerm: "سباك", names: ["سباك"] },
  { title: "الكهربائيون", emoji: "⚡", searchTerm: "كهربائي", names: ["كهربائي مبانٍ"] },
  { title: "الميكانيكيون", emoji: "🚗", searchTerm: "ميكانيكي", names: ["ميكانيكي سيارات"] },
  { title: "السائقون", emoji: "🚕", searchTerm: "النقل والقيادة", groups: ["النقل والقيادة"] },
  { title: "عمال التحميل والتنزيل", emoji: "📦", searchTerm: "عامل تحميل وتنزيل", names: ["عامل تحميل وتنزيل"] },
  { title: "عمال النظافة", emoji: "🧹", searchTerm: "عامل نظافة", names: ["عامل نظافة"] },
  { title: "الطهاة", emoji: "👨‍🍳", searchTerm: "طباخ", names: ["طباخ", "مساعد طباخ"] },
  { title: "حراس الأمن", emoji: "🛡️", searchTerm: "حارس أمن", names: ["حارس أمن"] },
  { title: "المزارعون", emoji: "🌱", searchTerm: "الزراعة والصناعة", groups: ["الزراعة والصناعة"], names: ["مزارع", "عامل مزرعة", "مربي مواشٍ", "عامل دواجن", "فني ري"] },
  { title: "الحرفيون", emoji: "🛠️", searchTerm: "البناء والحرف", groups: ["البناء والحرف"] },
  { title: "مندوبو التوصيل وعمال توصيل الطلبات", emoji: "🛵", searchTerm: "مندوب توصيل", names: ["مندوب توصيل"] },
  { title: "مزارعو القات", emoji: "🌿", searchTerm: "مزارع قات", names: ["مزارع قات"] },
  { title: "موزعو وبائعو القات", emoji: "🍃", searchTerm: "قات", names: ["بائع قات", "موزع قات"] },
  { title: "التجارة والمبيعات", emoji: "🛒", searchTerm: "التجارة والخدمات", groups: ["التجارة والخدمات"], names: ["مندوب مبيعات"] },
  { title: "الأعمال الإدارية والمحاسبة", emoji: "🗂️", searchTerm: "الإدارة والمال", groups: ["الإدارة والمال"] },
  { title: "مهن أخرى", emoji: "💼", searchTerm: "مهنة أخرى", other: true }
];

function matchesCategory(job: JobCategoryRow, category: CategoryCard) {
  return Boolean(
    (job.category_name && category.names?.includes(job.category_name)) ||
    (job.category_group && category.groups?.includes(job.category_group))
  );
}

export default function OccupationCategories({ onExplore }: { onExplore: (term: string) => void }) {
  const [jobs, setJobs] = useState<JobCategoryRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!supabase) { setLoaded(true); return; }
    let active = true;
    const loadCounts = async () => {
      const { data, error } = await supabase.from("jobs")
        .select("category_name,category_group")
        .eq("status", "published")
        .limit(2000);
      if (!active) return;
      if (!error) setJobs((data ?? []) as JobCategoryRow[]);
      setLoaded(true);
    };
    void loadCounts();
    const channel = supabase.channel("occupation-category-counts")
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

  return <section className="occupation-section">
    <div className="section-heading">
      <div><span className="section-kicker">اختر المجال أولاً</span><h2>استكشف فرص العمل حسب المهنة</h2></div>
    </div>
    <div className="occupation-card-grid">
      {categoryCards.map((category, index) => {
        const count = counts[index] ?? 0;
        return <button type="button" className="occupation-card occupation-category-tile" key={category.title}
          onClick={() => onExplore(category.searchTerm)} aria-label={`استكشف ${category.title}`}>
          <span className="occupation-tile-emoji" aria-hidden="true">{category.emoji}</span>
          <strong>{category.title}</strong>
          <span className="occupation-explore">
            {category.other ? "استكشف الفرص المتاحة" : !loaded || count === 0 ? "استكشف الفرص المتاحة" : count === 1 ? "1 وظيفة متاحة" : `${count.toLocaleString("ar-YE")} وظائف متاحة`}
            <span aria-hidden="true">←</span>
          </span>
        </button>;
      })}
    </div>
  </section>;
}
