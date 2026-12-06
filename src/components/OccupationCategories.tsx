import { useMemo, useState } from "react";
import { BriefcaseBusiness, Search, Shapes } from "lucide-react";
import { professionCategories } from "../data/professions";

export default function OccupationCategories({ onExplore }: { onExplore: (term: string) => void }) {
  const [query, setQuery] = useState("");
  const groups = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("ar");
    return Array.from(new Set(professionCategories.map(item => item.groupAr))).map(group => ({
      name: group,
      items: professionCategories.filter(item => item.groupAr === group &&
        (!normalized || item.nameAr.toLocaleLowerCase("ar").includes(normalized)))
    })).filter(group => group.items.length > 0);
  }, [query]);

  return <section className="occupation-section">
    <div className="section-heading">
      <div><span className="section-kicker">اختر المهنة أولاً</span><h2>استكشف فرص العمل حسب المهنة</h2></div>
    </div>
    <label className="auth-field occupation-search">
      <span>ابحث عن مهنتك</span>
      <div className="occupation-search-input"><Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="مثلاً: سائق، طبيب، نجار، مهندس"/></div>
    </label>
    {groups.length === 0 ? <p className="empty-state">لم نجد هذه المهنة ضمن التصنيفات الحالية. يمكنك اختيار «مهنة أخرى» وتسجيل اسمها من ملفك المهني.</p> :
      groups.map(group => <div className="occupation-group" key={group.name}>
        <h3>{group.name}</h3>
        <div className="occupation-grid">
          {group.items.map(item => <button className="occupation-card" key={item.slug} onClick={() => onExplore(item.nameAr)}>
            <span className="occupation-icon"><BriefcaseBusiness size={22}/></span>
            <strong>{item.nameAr}</strong>
            <span className="occupation-explore">استكشف الوظائف والمتقدمين <span aria-hidden="true">←</span></span>
          </button>)}
        </div>
      </div>)}
    <button className="occupation-card occupation-other" onClick={() => onExplore("مهنة أخرى")}>
      <span className="occupation-icon"><Shapes size={22}/></span>
      <strong>مهنة أخرى</strong>
      <span className="occupation-explore">سجّل مهنة غير موجودة في القائمة <span aria-hidden="true">←</span></span>
    </button>
  </section>;
}
