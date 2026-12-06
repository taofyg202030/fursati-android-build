import { useMemo, useState } from "react";
import { BriefcaseBusiness, Search, Shapes, ChevronDown, ChevronUp } from "lucide-react";
import { professionCategories } from "../data/professions";

export default function OccupationCategories({ onExplore }: { onExplore: (term: string) => void }) {
  const [query, setQuery] = useState("");
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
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
      <div><span className="section-kicker">اختر المجال أولاً</span><h2>استكشف فرص العمل حسب المجال</h2></div>
    </div>
    <label className="auth-field occupation-search">
      <span>ابحث عن مهنتك</span>
      <div className="occupation-search-input"><Search size={17}/><input value={query} onChange={event => { setQuery(event.target.value); setExpandedGroup(null); }} placeholder="مثلاً: سائق، طبيب، نجار، مهندس"/></div>
    </label>
    {groups.length === 0 ? <p className="empty-state">لم نجد هذه المهنة ضمن التصنيفات الحالية. يمكنك اختيار «مهنة أخرى» وتسجيل اسمها من ملفك المهني.</p> :
      groups.map(group => {
        const expanded = expandedGroup === group.name || Boolean(query.trim());
        return <div className="occupation-group" key={group.name}>
          <button type="button" className={expanded ? "occupation-category-button expanded" : "occupation-category-button"} onClick={() => setExpandedGroup(expandedGroup === group.name ? null : group.name)} aria-expanded={expanded}>
            <span className="occupation-icon"><BriefcaseBusiness size={21}/></span>
            <span className="occupation-category-copy"><strong>{group.name}</strong><small>{group.items.length} مهنة — اضغط لعرض التخصصات</small></span>
            {expanded ? <ChevronUp size={19}/> : <ChevronDown size={19}/>}
          </button>
          {expanded && <div className="occupation-grid">
            {group.items.map(item => <button className="occupation-card" key={item.slug} onClick={() => onExplore(item.nameAr)}>
              <span className="occupation-icon"><BriefcaseBusiness size={20}/></span>
              <strong>{item.nameAr}</strong>
              <span className="occupation-explore">فتح المهنة والحقول <span aria-hidden="true">←</span></span>
            </button>)}
          </div>}
        </div>;
      })}
    <button className="occupation-card occupation-other" onClick={() => onExplore("مهنة أخرى")}>
      <span className="occupation-icon"><Shapes size={22}/></span>
      <strong>مهنة أخرى</strong>
      <span className="occupation-explore">سجّل مهنة غير موجودة في القائمة <span aria-hidden="true">←</span></span>
    </button>
  </section>;
}
