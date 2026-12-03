import { useMemo, useState } from "react";
import { Bell, BriefcaseBusiness, ChevronLeft, CircleUserRound, ClipboardList, Heart, Home, MapPin, Search, SlidersHorizontal, Sparkles, WalletCards } from "lucide-react";
import "./style.css";

type Tab = "home" | "search" | "requests" | "alerts" | "account";
type Job = { id: number; title: string; company: string; city: string; type: string; salary: string; category: string; featured?: boolean };

const demoJobs: Job[] = [
  { id: 1, title: "مطلوب معلم رياضيات", company: "مدارس النور الأهلية", city: "صنعاء", type: "دوام صباحي", salary: "حسب الخبرة", category: "تعليم", featured: true },
  { id: 2, title: "فني كهرباء مبانٍ", company: "مؤسسة البناء الحديث", city: "صنعاء", type: "دوام كامل", salary: "قابل للتفاوض", category: "حرف ومهن" },
  { id: 3, title: "سائق سيارة نقل", company: "شركة الإمداد", city: "تعز", type: "دوام يومي", salary: "حسب الاتفاق", category: "سائقون" },
];

const tabs: { id: Tab; label: string; icon: typeof Home }[] = [
  { id: "home", label: "الرئيسية", icon: Home },
  { id: "search", label: "البحث", icon: Search },
  { id: "requests", label: "الطلبات", icon: ClipboardList },
  { id: "alerts", label: "الإشعارات", icon: Bell },
  { id: "account", label: "حسابي", icon: CircleUserRound },
];

function JobCard({ job, saved, onSave }: { job: Job; saved: boolean; onSave: () => void }) {
  return <article className="job-card">
    <div className="job-top"><div className="company-mark">{job.company.slice(0, 1)}</div><button className={`icon-button save ${saved ? "is-saved" : ""}`} onClick={onSave} aria-label="حفظ الوظيفة"><Heart size={19} fill={saved ? "currentColor" : "none"} /></button></div>
    {job.featured && <span className="featured">فرصة مميزة</span>}
    <h3>{job.title}</h3><p className="company">{job.company}</p>
    <div className="job-meta"><span><MapPin size={14}/>{job.city}</span><span><BriefcaseBusiness size={14}/>{job.type}</span></div>
    <div className="job-bottom"><span className="salary">{job.salary}</span><button className="text-button" onClick={() => alert("هذه معاينة أولية. سيتم ربط تفاصيل الوظيفة والتقديم بقاعدة البيانات في مرحلة التكامل.")}>التفاصيل <ChevronLeft size={16}/></button></div>
  </article>;
}

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("الكل");
  const [saved, setSaved] = useState<number[]>([]);
  const [role, setRole] = useState<"باحث عن عمل" | "صاحب عمل">("باحث عن عمل");
  const filtered = useMemo(() => demoJobs.filter(j => (category === "الكل" || j.category === category) && (j.title + j.company + j.city).includes(query.trim())), [category, query]);
  const title = tabs.find(t => t.id === tab)?.label ?? "الرئيسية";

  return <div className="app-shell">
    <header className="topbar"><div><div className="brand-kicker">منصة الفرص الموثوقة</div><h1>فرصتي <span>للعمل</span></h1></div><button className="profile-chip" onClick={() => setTab("account")}><CircleUserRound size={21}/></button></header>
    <main>
      {tab === "home" && <>
        <section className="hero"><div className="hero-copy"><span className="eyebrow"><Sparkles size={14}/> مستقبلك يبدأ بخطوة</span><h2>خطوتك نحو<br/>فرصة أفضل</h2><p>اكتشف فرص العمل المناسبة لمهاراتك وطموحك.</p><button className="primary-button" onClick={() => setTab("search")}>استكشف الوظائف <ChevronLeft size={17}/></button></div><div className="hero-art"><div className="art-circle"><BriefcaseBusiness size={58}/></div><span className="art-dot dot-one"/><span className="art-dot dot-two"/></div></section>
        <section className="stats"><div><strong>فرص جديدة</strong><span>تُضاف باستمرار</span></div><div><strong>بحث أسهل</strong><span>حسب مهنتك وموقعك</span></div><div><strong>تواصل موثوق</strong><span>بخطوات واضحة</span></div></section>
        <div className="section-heading"><div><span className="section-kicker">ابدأ من هنا</span><h2>أحدث فرص العمل</h2></div><button className="text-button" onClick={() => setTab("search")}>عرض الكل <ChevronLeft size={16}/></button></div>
        <div className="job-list">{demoJobs.slice(0, 2).map(j => <JobCard key={j.id} job={j} saved={saved.includes(j.id)} onSave={() => setSaved(s => s.includes(j.id) ? s.filter(x => x !== j.id) : [...s, j.id])}/>)}</div>
      </>}
      {tab === "search" && <><div className="page-heading"><span className="section-kicker">اكتشف الفرصة المناسبة</span><h2>ابحث عن عمل</h2><p>ابحث بالمسمى الوظيفي أو جهة العمل أو المدينة.</p></div><label className="search-box"><Search size={19}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="مثلاً: معلم، سائق، كهربائي..."/></label><div className="filter-title"><SlidersHorizontal size={17}/> التخصص <div className="chips">{["الكل","تعليم","حرف ومهن","سائقون"].map(c => <button key={c} className={category === c ? "chip active" : "chip"} onClick={() => setCategory(c)}>{c}</button>)}</div></div><div className="job-list">{filtered.map(j => <JobCard key={j.id} job={j} saved={saved.includes(j.id)} onSave={() => setSaved(s => s.includes(j.id) ? s.filter(x => x !== j.id) : [...s, j.id])}/>) }{filtered.length === 0 && <div className="empty-state">لا توجد نتائج مطابقة. جرّب كلمة بحث أخرى.</div>}</div></>}
      {tab === "requests" && <div className="empty-panel"><ClipboardList size={34}/><h2>طلباتك</h2><p>ستظهر هنا طلبات التقديم وحالة كل طلب بعد ربط حسابك.</p><button className="primary-button" onClick={() => setTab("search")}>تصفح الوظائف</button></div>}
      {tab === "alerts" && <div className="empty-panel"><Bell size={34}/><h2>الإشعارات</h2><p>لا توجد إشعارات حالياً في النسخة الأولية.</p></div>}
      {tab === "account" && <><div className="page-heading"><span className="section-kicker">ملفك الشخصي</span><h2>حسابي</h2><p>اختر نوع الحساب لاستعراض مسار الاستخدام.</p></div><div className="role-switch"><button className={role === "باحث عن عمل" ? "selected" : ""} onClick={() => setRole("باحث عن عمل")}>باحث عن عمل</button><button className={role === "صاحب عمل" ? "selected" : ""} onClick={() => setRole("صاحب عمل")}>صاحب عمل</button></div><div className="account-card"><CircleUserRound size={34}/><h3>{role}</h3><p>إنشاء الحساب وتسجيل الدخول والتحقق من رقم الهاتف أو البريد الإلكتروني ستُفعّل بعد إعداد خدمة المصادقة.</p><button className="primary-button" onClick={() => alert("تسجيل الدخول غير مفعّل بعد؛ لا توجد خدمة مصادقة متصلة في هذه النسخة.")}>تسجيل الدخول / إنشاء حساب</button></div><div className="settings-list"><div><WalletCards size={18}/> المدفوعات والرسوم <span>قريباً</span></div><div><Bell size={18}/> إعدادات الإشعارات <span>قريباً</span></div></div></>}
    </main>
    <nav className="bottom-nav">{tabs.map(t => { const Icon = t.icon; return <button key={t.id} className={tab === t.id ? "nav-item active" : "nav-item"} onClick={() => setTab(t.id)}><Icon size={20}/><span>{t.label}</span></button>; })}</nav>
    <footer className="prototype-note">نسخة تأسيسية قيد التطوير — بيانات الوظائف المعروضة تجريبية وليست إعلانات حقيقية.</footer>
  </div>;
}
