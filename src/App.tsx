import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { toArabicError } from "./lib/errorMessages";
import ProfileEditor from "./components/ProfileEditor";
import AdminDashboard from "./components/AdminDashboard";
import JobsBoard from "./components/JobsBoard";
import ApplicationsPanel from "./components/ApplicationsPanel";
import ChatPanel from "./components/ChatPanel";
import NotificationsPanel from "./components/NotificationsPanel";
import PaymentCenter from "./components/PaymentCenter";
import ReferralPanel from "./components/ReferralPanel";
import AccountSecuritySettings from "./components/AccountSecuritySettings";
import PreferencesSettings from "./components/PreferencesSettings";
import OccupationCategories from "./components/OccupationCategories";
import PlatformOverview from "./components/PlatformOverview";
import SeekerRequestsBoard from "./components/SeekerRequestsBoard";
import EmployerDirectory from "./components/EmployerDirectory";
import FeaturedJobsTicker from "./components/FeaturedJobsTicker";
import FounderSupport from "./components/FounderSupport";
import AdminSupportMessages from "./components/AdminSupportMessages";
import AdminGuestSupport from "./components/AdminGuestSupport";
import { Bell, BriefcaseBusiness, Building2, ChevronLeft, CircleUserRound, ClipboardList, Home, Search, Sparkles, MessageCircle, UserRound, Settings, WalletCards, Gift, LogOut, ArrowRight } from "lucide-react";
import "./style.css";

type Tab = "home" | "search" | "companies" | "requests" | "messages" | "alerts" | "account";
const normalizePhoneIdentifier = (value: string) => {
  const trimmed = value.trim();
  if (trimmed.includes("@")) return trimmed;
  const compact = trimmed.replace(/[\s()-]/g, "");
  if (/^\+9677\d{8}$/.test(compact)) return compact;
  if (/^9677\d{8}$/.test(compact)) return "+" + compact;
  if (/^07\d{8}$/.test(compact)) return "+967" + compact.slice(1);
  if (/^7\d{8}$/.test(compact)) return "+967" + compact;
  return compact;
};

const phoneAuthEmail = (phone: string) => `phone-${phone.replace(/\D/g, "")}@phone.fursati.invalid`;

const tabs: { id: Tab; label: string; icon: typeof Home }[] = [
  { id: "home", label: "الرئيسية", icon: Home },
  { id: "search", label: "البحث", icon: Search },
  { id: "companies", label: "المؤسسات", icon: Building2 },
  { id: "requests", label: "الطلبات", icon: ClipboardList },
  { id: "messages", label: "المحادثات", icon: MessageCircle },
  { id: "alerts", label: "الإشعارات", icon: Bell },
  { id: "account", label: "حسابي", icon: CircleUserRound },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [accountSection, setAccountSection] = useState<"menu" | "profile" | "publishing" | "settings" | "referrals">("menu");
  const [sharedJobId] = useState(() => new URLSearchParams(window.location.search).get("job") ?? "");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedProfession, setSelectedProfession] = useState("");
  const [role, setRole] = useState<"باحث عن عمل" | "صاحب عمل">("باحث عن عمل");
  const [session, setSession] = useState<Session | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authMode, setAuthMode] = useState<"signup" | "login">("signup");
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [authIdentifier, setAuthIdentifier] = useState("");
  const [referralCodeInput, setReferralCodeInput] = useState(() => new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase() || localStorage.getItem("fursati_referral_code") || "");
  const [displayName, setDisplayName] = useState("");
  const [otp, setOtp] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [confirmAuthPassword, setConfirmAuthPassword] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const authRequestLock = useRef(false);
  const [authMessage, setAuthMessage] = useState("");
  const [authError, setAuthError] = useState("");
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [pendingConversationId, setPendingConversationId] = useState("");
  const [pendingEmployerId, setPendingEmployerId] = useState("");

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("ref")?.trim().toUpperCase();
    if (code && /^[A-HJ-NP-Z2-9]{6,16}$/.test(code)) {
      localStorage.setItem("fursati_referral_code", code);
      setReferralCodeInput(code);
    }
  }, []);

  useEffect(() => { if (sharedJobId) setTab("search"); }, [sharedJobId]);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => { setSession(nextSession); if (event === "PASSWORD_RECOVERY") setTab("account"); });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!supabase || !session) { setIsAdmin(false); return; }
    let active = true;
    void supabase.from("profiles").select("role,is_active").eq("id", session.user.id).maybeSingle().then(({ data }) => {
      if (active) setIsAdmin(data?.role === "admin" && data?.is_active === true);
    });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    const client = supabase;
    if (!client || !session) { setUnreadNotifications(0); return; }
    const userId = session.user.id;
    let active = true;
    const refreshUnread = async () => {
      const { count, error } = await client
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .is("read_at", null);
      if (active && !error && typeof count === "number") setUnreadNotifications(count);
    };
    void refreshUnread();
    const localReadUpdate = () => { void refreshUnread(); };
    window.addEventListener("fursati-notifications-read", localReadUpdate);
    const channel = client.channel(`unread-notifications-${userId}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "notifications",
        filter: `user_id=eq.${userId}`
      }, () => { void refreshUnread(); })
      .subscribe();
    return () => {
      active = false;
      window.removeEventListener("fursati-notifications-read", localReadUpdate);
      void client.removeChannel(channel);
    };
  }, [session]);

  const sendOtp = async () => {
    if (authRequestLock.current) return;
    setAuthError("");
    setAuthMessage("");
    if (!supabase) {
      setAuthError("إعداد الاتصال غير مكتمل. يلزم إضافة رابط Supabase ومفتاح النشر إلى إعدادات بناء التطبيق.");
      return;
    }
    const identifier = normalizePhoneIdentifier(authIdentifier);
    const isEmail = identifier.includes("@");
    if (!identifier || (isEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) || (!isEmail && !/^\+[1-9]\d{7,14}$/.test(identifier))) {
      setAuthError("أدخل بريداً إلكترونياً صحيحاً أو رقم هاتف يمنياً مثل 07XXXXXXXX أو 9677XXXXXXXX أو +9677XXXXXXXX.");
      return;
    }
    if (authMode === "signup" && displayName.trim().length < 2) {
      setAuthError("أدخل الاسم الذي سيظهر في ملفك.");
      return;
    }
    if (authMode === "signup" && authPassword.length < 8) {
      setAuthError("أنشئ كلمة مرور من 8 أحرف على الأقل لاستخدامها عند تسجيل الدخول لاحقاً.");
      return;
    }
    if (authMode === "signup" && authPassword !== confirmAuthPassword) {
      setAuthError("كلمتا المرور غير متطابقتين.");
      return;
    }
    if (authMode === "login") {
      if (!authPassword) { setAuthError("أدخل كلمة المرور لتسجيل الدخول."); return; }
      authRequestLock.current = true;
      setAuthBusy(true);
      try {
        const credentials = isEmail
          ? { email: identifier, password: authPassword }
          : { email: phoneAuthEmail(identifier), password: authPassword };
        const { error } = await supabase.auth.signInWithPassword(credentials);
        if (error) throw error;
        setAuthPassword("");
        setAuthMessage("تم تسجيل الدخول بنجاح.");
      } catch (error) {
        setAuthError(toArabicError(error, "تعذر تسجيل الدخول. تحقق من بيانات الحساب وكلمة المرور."));
      } finally {
        authRequestLock.current = false;
        setAuthBusy(false);
      }
      return;
    }
    authRequestLock.current = true;
    setAuthBusy(true);
    try {
      if (isEmail) {
        const options = {
          shouldCreateUser: true,
          data: {
            display_name: displayName.trim(),
            account_type: role === "صاحب عمل" ? "employer" : "job_seeker",
            referral_code: referralCodeInput || localStorage.getItem("fursati_referral_code") || null
          }
        };
        const result = await supabase.auth.signInWithOtp({ email: identifier, options });
        if (result.error) throw result.error;
        localStorage.setItem("fursati_referral_pending_signup", "1");
        setOtpSent(true);
        setAuthMessage("أرسلنا رمز التحقق إلى بريدك. افحص الوارد والرسائل غير المرغوب فيها.");
      } else {
        const { data, error } = await supabase.functions.invoke("register-phone-account", {
          body: {
            phone: identifier,
            password: authPassword,
            display_name: displayName.trim(),
            account_type: role === "صاحب عمل" ? "employer" : "job_seeker",
            referral_code: referralCodeInput || localStorage.getItem("fursati_referral_code") || null
          }
        });
        if (error) {
          const response = (error as { context?: Response }).context;
          const payload = response ? await response.clone().json().catch(() => null) : null;
          throw new Error(payload?.error || error.message || "تعذر إنشاء الحساب.");
        }
        if (data?.error) throw new Error(data.error);
        localStorage.setItem("fursati_referral_pending_signup", "1");
        const { error: loginError } = await supabase.auth.signInWithPassword({
          email: phoneAuthEmail(identifier),
          password: authPassword
        });
        if (loginError) {
          setAuthPassword("");
          setConfirmAuthPassword("");
          setAuthError("تم إنشاء الحساب بنجاح، لكن تعذر الدخول تلقائياً. اختر تسجيل الدخول واستخدم رقم الهاتف وكلمة المرور.");
          return;
        }
        setOtpSent(false);
        setOtp("");
        setAuthPassword("");
        setConfirmAuthPassword("");
        setAuthMessage("تم إنشاء حسابك والدخول مباشرة. استخدم رقم الهاتف وكلمة المرور عند دخولك لاحقاً، دون SMS.");
        setTab("account");
      }
    } catch (error) {
      if (authMode === "signup" && !otpSent && !(error instanceof Error && error.message.includes("تم إنشاء الحساب"))) localStorage.removeItem("fursati_referral_pending_signup");
      setAuthError(toArabicError(error, "تعذر إكمال عملية الحساب. تحقق من البيانات وحاول مجدداً."));
    } finally {
      authRequestLock.current = false;
      setAuthBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (authRequestLock.current) return;
    setAuthError("");
    setAuthMessage("");
    if (!supabase) return;
    const identifier = normalizePhoneIdentifier(authIdentifier);
    const isEmail = identifier.includes("@");
    if (!/^\d{6,8}$/.test(otp.trim())) {
      setAuthError("أدخل رمز التحقق المكوّن من 6 إلى 8 أرقام.");
      return;
    }
    authRequestLock.current = true;
    setAuthBusy(true);
    try {
      const result = isEmail
        ? await supabase.auth.verifyOtp({ email: identifier, token: otp.trim(), type: "email" })
        : await supabase.auth.verifyOtp({ phone: identifier, token: otp.trim(), type: "sms" });
      if (result.error) throw result.error;
      const { error: passwordError } = await supabase.auth.updateUser({ password: authPassword });
      if (passwordError) throw passwordError;
      if (authMode === "signup") localStorage.setItem("fursati_referral_pending_signup", "1");
      setOtpSent(false);
      setOtp("");
      setAuthPassword("");
      setAuthMessage("تم تأكيد الحساب وحفظ كلمة المرور. يمكنك تسجيل الدخول لاحقاً دون رمز تحقق.");
      if (authMode === "signup") setTab("account");
    } catch (error) {
      setAuthError(toArabicError(error, "رمز التحقق غير صحيح أو انتهت صلاحيته."));
    } finally {
      authRequestLock.current = false;
      setAuthBusy(false);
    }
  };

  const sendPasswordRecovery = async () => {
    if (authRequestLock.current) return;
    setAuthError("");
    setAuthMessage("");
    if (!supabase) { setAuthError("إعداد الاتصال بقاعدة البيانات غير مكتمل."); return; }
    const email = authIdentifier.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setAuthError("استعادة كلمة المرور متاحة حالياً عبر البريد الإلكتروني. أدخل البريد المرتبط بحسابك.");
      return;
    }
    authRequestLock.current = true;
    setAuthBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) throw error;
      setAuthMessage("إذا كان البريد مرتبطاً بحساب، فستصلك رسالة لاستعادة كلمة المرور. افحص الوارد والبريد غير المرغوب فيه.");
    } catch (cause) {
      setAuthError(toArabicError(cause, "تعذر إرسال رابط استعادة كلمة المرور."));
    } finally { authRequestLock.current = false; setAuthBusy(false); }
  };

  const signOut = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setAuthError(toArabicError(error, "تعذر تسجيل الخروج. حاول مرة أخرى."));
    else {
      setAuthError("");
      setAuthMessage("تم تسجيل الخروج.");
      setOtpSent(false);
    }
  };

  return <div className="app-shell">
    <header className="topbar"><div><div className="brand-kicker">{isAdmin ? "إدارة المنصة" : "منصة الفرص الموثوقة"}</div><h1>{isAdmin ? "لوحة الإدارة" : <>💼 فرصتي <span>للعمل</span></>}</h1></div><div className="topbar-actions"><button className="profile-chip" aria-label="الإشعارات" onClick={() => setTab("alerts")}><Bell size={20}/>{unreadNotifications > 0 && <i className="topbar-unread-dot"/>}</button><button className="profile-chip" aria-label="حسابي" onClick={() => { setAccountSection("menu"); setTab("account"); }}><CircleUserRound size={21}/></button></div></header>
    {!isAdmin && <FeaturedJobsTicker onSelect={title => { setSearchTerm(title); setSelectedProfession(""); setTab("search"); }}/>}
    <main>
      <>
      {tab === "home" && (isAdmin ? <AdminDashboard/> : <>
        <section className="hero"><div className="hero-copy"><span className="eyebrow"><Sparkles size={14}/> مستقبلك يبدأ بخطوة</span><h2>خطوتك نحو<br/>فرصة أفضل</h2><p>اكتشف فرص العمل المناسبة لمهاراتك وطموحك.</p><button className="primary-button" onClick={() => setTab("search")}>استكشف الوظائف <ChevronLeft size={17}/></button></div><div className="hero-art"><div className="art-circle"><BriefcaseBusiness size={58}/></div><span className="art-dot dot-one"/><span className="art-dot dot-two"/></div></section>
        <section className="stats"><div><strong>فرص جديدة</strong><span>تُضاف باستمرار</span></div><div><strong>بحث أسهل</strong><span>حسب مهنتك وموقعك</span></div><div><strong>تواصل موثوق</strong><span>بخطوات واضحة</span></div></section>
        <OccupationCategories isAdmin={isAdmin} onExplore={(term, title) => { if (term === "مهنة أخرى") { setTab("account"); } else { setSelectedProfession(title); setSearchTerm(term); setTab("search"); } }}/>
        <JobsBoard session={session} isAdmin={isAdmin} view="home" onRequireAuth={() => setTab("account")} onOpenEmployerDirectory={id => { setPendingEmployerId(id); setTab("companies"); }}/>
        <SeekerRequestsBoard session={session} isAdmin={isAdmin} view="home" onRequireAuth={() => setTab("account")}/>
        <PlatformOverview/>
      </>)}
      {tab === "search" && <><div className="profession-workspace"><div className="profession-workspace-heading"><span className="section-kicker">المهنة المختارة</span><h2>{selectedProfession || "كل الوظائف"}</h2><p>تصفح منشورات الشركات الباحثة عن موظفين والوظائف المنشورة، وطلبات الباحثين عن عمل المرتبطة بهذه المهنة. النشر متاح حسب نوع الحساب وصلاحياته.</p><button className="text-button" onClick={() => { setSelectedProfession(""); setSearchTerm(""); setTab("home"); }}>العودة إلى المجالات</button></div><JobsBoard session={session} view="search" initialQuery={searchTerm} initialJobId={sharedJobId} selectedProfessionName={selectedProfession} onRequireAuth={() => setTab("account")} onOpenEmployerDirectory={id => { setPendingEmployerId(id); setTab("companies"); }}/><SeekerRequestsBoard session={session} view="search" initialQuery={searchTerm} initialProfessionName={selectedProfession} onRequireAuth={() => setTab("account")}/></div></>}
      {tab === "companies" && <EmployerDirectory session={session} onRequireAuth={() => setTab("account")} onOpenChat={id => { setPendingConversationId(id); setTab("messages"); }} initialEmployerId={pendingEmployerId}/>}
      {tab === "requests" && <ApplicationsPanel session={session}/>}
      {tab === "messages" && <>{isAdmin && session ? <><AdminSupportMessages isAdmin={true} userId={session.user.id}/><AdminGuestSupport/></> : <><FounderSupport session={session}/>{session&&<><AdminSupportMessages isAdmin={false} userId={session.user.id}/><ChatPanel session={session} initialConversationId={pendingConversationId}/></>}</>}</>}
      {tab === "alerts" && <NotificationsPanel session={session}/>}
      {tab === "account" && <section className="account-hub">
        <div className="page-heading"><span className="section-kicker">إدارة ملفك وخدماتك</span><h2>حسابي</h2><p>اختر القسم الذي تريد فتحه. ستظهر تفاصيله وحدها لتسهيل الوصول.</p></div>
        <div className="account-quick-links"><button className="account-quick-link" onClick={() => setTab("messages")}><MessageCircle size={18}/> التواصل مع الدعم <span>فتح</span></button></div>
        {session ? <>
          {accountSection === "menu" ? <><div className="account-hub-grid">
            <button className="account-hub-card" onClick={() => setAccountSection("profile")}><UserRound size={23}/><strong>الملف الشخصي</strong><span>بياناتك ومعلومات الحساب</span><b>فتح القسم ←</b></button>
            <button className="account-hub-card" onClick={() => setAccountSection("publishing")}><WalletCards size={23}/><strong>طلبات النشر والمدفوعات</strong><span>متابعة خدمات النشر وعمليات الدفع</span><b>فتح القسم ←</b></button>
            <button className="account-hub-card" onClick={() => setAccountSection("settings")}><Settings size={23}/><strong>إعدادات الحساب</strong><span>الأمان والتفضيلات وتسجيل الخروج</span><b>فتح القسم ←</b></button>
            <button className="account-hub-card" onClick={() => setAccountSection("referrals")}><Gift size={23}/><strong>الإحالات والعمولات</strong><span>رابط الدعوة ومتابعة العمولات</span><b>فتح القسم ←</b></button>
          </div><button className="secondary-button account-signout-button" onClick={() => void signOut()}><LogOut size={17}/> تسجيل الخروج</button></> : <div className="account-hub-section">
            <button className="text-button account-back-button" onClick={() => setAccountSection("menu")}><ArrowRight size={17}/> العودة إلى أقسام حسابي</button>
            {accountSection === "profile" && <><h3>الملف الشخصي</h3><ProfileEditor session={session} onSignOut={signOut}/></>}
            {accountSection === "publishing" && <><h3>طلبات النشر والمدفوعات</h3><PaymentCenter session={session}/></>}
            {accountSection === "settings" && <><h3>إعدادات الحساب</h3><AccountSecuritySettings onSignOut={signOut}/><PreferencesSettings session={session}/><button className="secondary-button account-signout-button" onClick={() => void signOut()}><LogOut size={17}/> تسجيل الخروج</button></>}
            {accountSection === "referrals" && <><h3>الإحالات والعمولات</h3><ReferralPanel userId={session.user.id}/></>}
          </div>}
        </> : <>
          <div className="auth-card">
            <div className="auth-mode"><button className={authMode === "signup" ? "selected" : ""} onClick={() => {setAuthMode("signup");setOtpSent(false);setAuthError("");}}>إنشاء حساب</button><button className={authMode === "login" ? "selected" : ""} onClick={() => {localStorage.removeItem("fursati_referral_pending_signup");setAuthMode("login");setOtpSent(false);setAuthError("");}}>تسجيل الدخول</button></div>
            {!recoveryMode && authMode === "signup" && <div className="role-switch"><button className={role === "باحث عن عمل" ? "selected" : ""} onClick={() => setRole("باحث عن عمل")}>باحث عن عمل</button><button className={role === "صاحب عمل" ? "selected" : ""} onClick={() => setRole("صاحب عمل")}>صاحب عمل</button></div>}
            {!recoveryMode && authMode === "signup" && <label className="auth-field"><span>الاسم الظاهر</span><input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="اكتب اسمك" autoComplete="name"/></label>}
            {!recoveryMode && <label className="auth-field"><span>كلمة المرور {authMode === "signup" ? "(8 أحرف على الأقل)" : ""}</span><input type="password" value={authPassword} onChange={e => setAuthPassword(e.target.value)} placeholder={authMode === "signup" ? "أنشئ كلمة مرور للحساب" : "أدخل كلمة المرور"} autoComplete={authMode === "signup" ? "new-password" : "current-password"} dir="ltr"/></label>}
            {!recoveryMode && authMode === "signup" && <label className="auth-field"><span>تأكيد كلمة المرور</span><input type="password" value={confirmAuthPassword} onChange={e => setConfirmAuthPassword(e.target.value)} placeholder="أعد كتابة كلمة المرور" autoComplete="new-password" dir="ltr"/></label>}
            <label className="auth-field"><span>البريد الإلكتروني أو الهاتف</span><input value={authIdentifier} onChange={e => {setAuthIdentifier(e.target.value);setOtpSent(false);}} placeholder="name@example.com أو 07XXXXXXXX أو +9677XXXXXXXX" autoComplete="username" dir="ltr"/></label>
            {authMode === "signup" && <label className="auth-field"><span>كود الإحالة (اختياري)</span><input value={referralCodeInput} onChange={e => {const value = e.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, "").slice(0,16);setReferralCodeInput(value);if(value) localStorage.setItem("fursati_referral_code", value);else localStorage.removeItem("fursati_referral_code");}} placeholder="أدخل كود الدعوة إن وجد" dir="ltr" autoCapitalize="characters"/></label>}
            {!recoveryMode && otpSent && <label className="auth-field"><span>رمز التحقق</span><input value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, "").slice(0,8))} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" dir="ltr"/></label>}
            {authError && <p className="auth-error" role="alert">{authError}</p>}
            {authMessage && <p className="auth-success" role="status">{authMessage}</p>}
            {recoveryMode ? <><button className="primary-button auth-submit" disabled={authBusy} onClick={sendPasswordRecovery}>{authBusy ? "جارٍ الإرسال..." : "إرسال رابط الاستعادة"}</button><button className="text-button" onClick={() => { setRecoveryMode(false); setAuthError(""); setAuthMessage(""); }}>العودة إلى تسجيل الدخول</button></> : !otpSent ? <button className="primary-button auth-submit" disabled={authBusy} onClick={sendOtp}>{authBusy ? (authMode === "login" ? "جارٍ تسجيل الدخول..." : (authIdentifier.includes("@") ? "جارٍ إرسال رمز التأكيد..." : "جارٍ إنشاء الحساب...")) : (authMode === "login" ? "تسجيل الدخول" : (authIdentifier.includes("@") ? "إنشاء الحساب وإرسال رمز التأكيد" : "إنشاء الحساب والدخول مباشرة"))}</button> : <div className="auth-actions"><button className="primary-button" disabled={authBusy} onClick={verifyOtp}>{authBusy ? "جارٍ التحقق..." : "تأكيد الرمز"}</button><button className="text-button" disabled={authBusy} onClick={sendOtp}>إعادة إرسال الرمز</button></div>}
            {!recoveryMode && authMode === "login" && <button className="text-button" onClick={() => { setRecoveryMode(true); setOtpSent(false); setAuthError(""); setAuthMessage(""); }}>نسيت كلمة المرور؟</button>}
            {!recoveryMode && <p className="auth-footnote">{authMode === "signup" ? (authIdentifier.includes("@") ? "سيُرسل رمز تأكيد إلى بريدك الإلكتروني. احفظ كلمة المرور لتسجيل الدخول لاحقاً." : "أنشئ كلمة مرور وأكدها. سيتم إنشاء حسابك برقم الهاتف والدخول مباشرة دون رمز SMS. احفظ كلمة المرور لتسجيل الدخول لاحقاً.") : "تسجيل الدخول يتم بالبريد أو الهاتف وكلمة المرور دون إرسال رمز تحقق."}</p>}
          </div>
        </>}
      </section>}
      </>
    </main>
    <nav className="bottom-nav">{tabs.map(t => { const Icon = t.icon; return <button key={t.id} className={tab === t.id ? "nav-item active" : "nav-item"} onClick={() => { if (t.id === "account") setAccountSection("menu"); setTab(t.id); }}><Icon size={20}/><span>{t.label}</span>{t.id === "alerts" && unreadNotifications > 0 && <span className="nav-unread-count" aria-label={`${unreadNotifications} إشعارات غير مقروءة`}>{unreadNotifications > 99 ? "99+" : unreadNotifications}</span>}</button>; })}</nav>
  </div>;
}
