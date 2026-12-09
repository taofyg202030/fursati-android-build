import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { Users, BriefcaseBusiness, Building2, FileCheck2, ClipboardList, Wallet, ReceiptText, ShieldCheck, RefreshCw } from "lucide-react";

type PublicStats = {
  total_members: number; job_seekers: number; employers: number;
  verified_employers: number; published_jobs: number; applications: number;
};
type AdminStats = {
  revenue_this_month: number; verified_receipts: number;
  pending_receipts: number; pending_employer_reviews: number;
};
const number = (value: number) => Number(value || 0).toLocaleString("ar-YE");
const emptyPublic: PublicStats = { total_members: 0, job_seekers: 0, employers: 0, verified_employers: 0, published_jobs: 0, applications: 0 };

export default function PlatformOverview() {
  const [stats, setStats] = useState<PublicStats>(emptyPublic);
  const [adminStats, setAdminStats] = useState<AdminStats | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = async () => {
    if (!supabase) { setChecked(true); setIsAdmin(false); return; }
    setBusy(true); setError("");
    try {
      // Check the authenticated profile role before requesting ANY platform statistics.
      const { data: user, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user.user) {
        setIsAdmin(false); setAdminStats(null); setStats(emptyPublic); setChecked(true);
        return;
      }
      const { data: profile, error: profileError } = await supabase.from("profiles").select("role").eq("id", user.user.id).maybeSingle();
      if (profileError) throw profileError;
      const admin = profile?.role === "admin";
      setIsAdmin(admin);
      setChecked(true);
      if (!admin) {
        // Do not fetch public counters or financial/receipt aggregates for ordinary accounts.
        setStats(emptyPublic); setAdminStats(null);
        return;
      }
      const [{ data, error: publicError }, { data: financial, error: financialError }] = await Promise.all([
        supabase.rpc("get_public_platform_stats"),
        supabase.rpc("get_platform_admin_stats")
      ]);
      if (publicError) throw publicError;
      if (financialError) throw financialError;
      setStats({ ...emptyPublic, ...(data ?? {}) });
      setAdminStats(financial as AdminStats);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر تحميل إحصاءات المنصة.");
      setIsAdmin(false); setAdminStats(null); setStats(emptyPublic); setChecked(true);
    } finally { setBusy(false); }
  };
  useEffect(() => { void load(); }, []);
  if (!checked || !isAdmin) return null;
  const publicCards = [
    { label: "إجمالي المشتركين", value: stats.total_members, icon: Users },
    { label: "الباحثون عن عمل", value: stats.job_seekers, icon: Users },
    { label: "المؤسسات", value: stats.employers, icon: Building2 },
    { label: "المؤسسات الموثقة", value: stats.verified_employers, icon: ShieldCheck },
    { label: "الوظائف المنشورة", value: stats.published_jobs, icon: BriefcaseBusiness },
    { label: "طلبات التقديم", value: stats.applications, icon: ClipboardList }
  ];
  return <section className="platform-overview">
    <div className="overview-heading"><div><span className="section-kicker">فرصتي للعمل</span><h2>نظرة عامة على المنصة</h2><p>إحصاءات محدثة من بيانات المنصة.</p></div>
      <button className="text-button" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <div className="overview-grid">{publicCards.map(({ label, value, icon: Icon }) => <article className="overview-card" key={label}>
      <span className="overview-icon"><Icon size={19}/></span><span className="overview-label">{label}</span><strong>{busy ? "…" : number(value)}</strong>
    </article>)}</div>
    {isAdmin && adminStats && <section className="admin-finance-section">
      <div className="admin-finance-heading"><ShieldCheck size={18}/><h3>بيانات مالية خاصة بالمسؤول</h3></div>
      <div className="overview-grid admin-finance-grid">
        <article className="overview-card finance-card"><span className="overview-icon"><Wallet size={19}/></span><span className="overview-label">الإيرادات المؤكدة هذا الشهر</span><strong>{number(adminStats.revenue_this_month)} <small>ريال يمني</small></strong></article>
        <article className="overview-card finance-card"><span className="overview-icon"><ReceiptText size={19}/></span><span className="overview-label">الإيصالات المؤكدة</span><strong>{number(adminStats.verified_receipts)}</strong></article>
        <article className="overview-card finance-card"><span className="overview-icon"><FileCheck2 size={19}/></span><span className="overview-label">إيصالات بانتظار التحقق</span><strong>{number(adminStats.pending_receipts)}</strong></article>
        <article className="overview-card finance-card"><span className="overview-icon"><Building2 size={19}/></span><span className="overview-label">مؤسسات بانتظار المراجعة</span><strong>{number(adminStats.pending_employer_reviews)}</strong></article>
      </div>
      <p className="profile-hint">هذه البيانات لا تُحمّل إلا لحساب المسؤول المخوّل.</p>
    </section>}
  </section>;
}
