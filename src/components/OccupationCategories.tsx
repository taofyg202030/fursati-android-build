import { BriefcaseBusiness, CarFront, ChefHat, Calculator, GraduationCap, HeartPulse, Laptop, Sprout, Hammer, Shapes } from "lucide-react";

const items = [
  { label: "عمال النظافة", term: "عامل نظافة", icon: BriefcaseBusiness },
  { label: "السائقون", term: "سائق", icon: CarFront },
  { label: "الطهاة", term: "طباخ", icon: ChefHat },
  { label: "المحاسبون", term: "محاسب", icon: Calculator },
  { label: "المعلمون", term: "معلم", icon: GraduationCap },
  { label: "الممرضون", term: "ممرض", icon: HeartPulse },
  { label: "فنيّو الحاسوب", term: "فني حاسوب", icon: Laptop },
  { label: "المزارعون", term: "مزارع", icon: Sprout },
  { label: "الحرفيون", term: "عامل بناء", icon: Hammer },
  { label: "مهن أخرى", term: "", icon: Shapes }
];

export default function OccupationCategories({ onExplore }: { onExplore: (term: string) => void }) {
  return <section className="occupation-section">
    <div className="section-heading"><div><span className="section-kicker">ابحث حسب مهنتك</span><h2>استكشف فرص العمل</h2></div></div>
    <div className="occupation-grid">
      {items.map(({ label, term, icon: Icon }) => <button className="occupation-card" key={label} onClick={() => onExplore(term)}>
        <span className="occupation-icon"><Icon size={22}/></span>
        <strong>{label}</strong>
        <span className="occupation-explore">استكشف الفرص <span aria-hidden="true">←</span></span>
      </button>)}
    </div>
  </section>;
}
