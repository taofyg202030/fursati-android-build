import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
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
  const [session, setSession] = useState<Session | null>(null);
  const [authMode, setAuthMode] = useState<"signup" | "login">("signup");
  const [authIdentifier, setAuthIdentifier] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => subscription.unsubscribe();
  }, []);

  const sendOtp = async () => {
    setAuthError("");
    setAuthMessage("");
    if (!supabase) {
      setAuthError("إعداد الاتصال غير مكتمل. يلزم إضافة رابط Supabase ومفتاح النشر إلى إعدادات بناء التطبيق.");
      return;
    }
    const identifier = authIdentifier.trim();
    const isEmail = identifier.includes("@");
    if (!identifier || (isEmail && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(identifier)) || (!isEmail && !/^\\+[1-9]\\d{7,14}$/.test(identifier))) {
      setAuthError("أدخل بريداً إلكترونياً صحيحاً أو رقم هاتف بالصيغة الدولية، مثال: +9677XXXXXXXX.");
      return;
    }
    if (authMode === "signup" && displayName.trim().length < 2) {
      setAuthError("أدخل الاسم الذي سيظهر في ملفك.");
      return;
    }
    setAuthBusy(true);
    try {
      const options = {
        shouldCreateUser: authMode === "signup",
        data: {
          display_name: displayName.trim(),
          account_type: role === "صاحب عمل" ? "employer" : "job_seeker"
        }
      };
      const result = isEmail
        ? await supabase.auth.signInWithOtp({ email: identifier, options })
        : await supabase.auth.signInWithOtp({ phone: identifier, options });
      if (result.error) throw result.error;
      setOtpSent(true);
      setAuthMessage(isEmail ? "أرسلنا رمز التحقق إلى بريدك. افحص الوارد والرسائل غير المرغوب فيها." : "أرسلنا رمز SMS إلى هاتفك.");
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "تعذر إرسال رمز التحقق. تحقق من الإعدادات وحاول مجدداً.");
    } finally {
      setAuthBusy(false);
    }
  };

  const verifyOtp = async () => {
    setAuthError("");
    setAuthMessage("");
    if (!supabase) return;
    const identifier = authIdentifier.trim();
    const isEmail = identifier.includes("@");
    if (!/^\\d{6}$/.test(otp.trim())) {
      setAuthError("أدخل رمز التحقق المكوّن من 6 أرقام.");
      return;
    }
    setAuthBusy(true);
    try {
      const result = isEmail
        ? await supabase.auth.verifyOtp({ email: identifier, token: otp.trim(), type: "email" })
        : await supabase.auth.verifyOtp({ phone: identifier, token: otp.trim(), type: "sms" });
      if (result.error) throw result.error;
      setOtpSent(false);
      setOtp("");
      setAuthMessage("تم التحقق وتسجيل الدخول بنجاح.");
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "رمز التحقق غير صحيح أو انتهت صلاحيته.");
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setAuthError(error.message);
    else {
      setAuthError("");
      setAuthMessage("تم تسجيل الخروج.");
      setOtpSent(false);
    }
  };
  const filtered = useMemo(() => demoJobs.filter(j => (category === "الكل" || j.category === category) && (j.title + j.company + j.city).includes(query.trim())), [category, query]);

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
      {tab === "account" && <><div className="page-heading"><span className="section-kicker">ملفك الشخصي</span><h2>حسابي</h2><p>تسجيل آمن برمز تحقق لمرة واحدة.</p></div>
      {session ? <div className="account-card"><CircleUserRound size={38}/><h3>{session.user.user_metadata?.display_name || "مرحباً بك"}</h3><p>{session.user.email || session.user.phone || "تم تسجيل الدخول"}</p><p className="auth-success">حسابك متصل. يمكنك متابعة استكمال ملفك الشخصي.</p><button className="primary-button" onClick={signOut}>تسجيل الخروج</button></div> : <>
        <div className="auth-card">
          <div className="auth-mode"><button className={authMode === "signup" ? "selected" : ""} onClick={() => {setAuthMode("signup");setOtpSent(false);setAuthError("");}}>إنشاء حساب</button><button className={authMode === "login" ? "selected" : ""} onClick={() => {setAuthMode("login");setOtpSent(false);setAuthError("");}}>تسجيل الدخول</button></div>
          <div className="role-switch"><button className={role === "باحث عن عمل" ? "selected" : ""} onClick={() => setRole("باحث عن عمل")}>باحث عن عمل</button><button className={role === "صاحب عمل" ? "selected" : ""} onClick={() => setRole("صاحب عمل")}>صاحب عمل</button></div>
          {authMode === "signup" && <label className="auth-field"><span>الاسم الظاهر</span><input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="اكتب اسمك" autoComplete="name"/></label>}
          <label className="auth-field"><span>البريد الإلكتروني أو الهاتف</span><input value={authIdentifier} onChange={e => {setAuthIdentifier(e.target.value);setOtpSent(false);}} placeholder="name@example.com أو +9677XXXXXXXX" autoComplete="username" dir="ltr"/></label>
          {otpSent && <label className="auth-field"><span>رمز التحقق</span><input value={otp} onChange={e => setOtp(e.target.value.replace(/\\D/g, "").slice(0,6))} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" dir="ltr"/></label>}
          {authError && <p className="auth-error" role="alert">{authError}</p>}
          {authMessage && <p className="auth-success" role="status">{authMessage}</p>}
          {!otpSent ? <button className="primary-button auth-submit" disabled={authBusy} onClick={sendOtp}>{authBusy ? "جارٍ الإرسال..." : authMode === "signup" ? "إنشاء الحساب وإرسال الرمز" : "إرسال رمز تسجيل الدخول"}</button> : <div className="auth-actions"><button className="primary-button" disabled={authBusy} onClick={verifyOtp}>{authBusy ? "جارٍ التحقق..." : "تأكيد الرمز"}</button><button className="text-button" disabled={authBusy} onClick={sendOtp}>إعادة إرسال الرمز</button></div>}
          <p className="auth-footnote">لا تُطلب رسوم التسجيل أثناء التحقق. أي رسوم تُعالج لاحقاً عبر مسار دفع مستقل وآمن.</p>
        </div>
      </>}
      <div className="settings-list"><div><WalletCards size={18}/> المدفوعات والرسوم <span>قريباً</span></div><div><Bell size={18}/> إعدادات الإشعارات <span>قريباً</span></div></div></>}
    </main>
    <nav className="bottom-nav">{tabs.map(t => { const Icon = t.icon; return <button key={t.id} className={tab === t.id ? "nav-item active" : "nav-item"} onClick={() => setTab(t.id)}><Icon size={20}/><span>{t.label}</span></button>; })}</nav>
    <footer className="prototype-note">نسخة تأسيسية قيد التطوير — بيانات الوظائف المعروضة تجريبية وليست إعلانات حقيقية.</footer>
  </div>;
}
