import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Copy, Link2, Share2, Wallet } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type CommissionRow = { amount_yer: number; status: string; period_month: string; qualified_at: string };
type PayoutRow = { amount_yer: number; period_month: string; paid_at: string; payment_reference: string | null };
type WalletData = {
  referral_code?: string | null;
  referred_count?: number;
  qualified_count?: number;
  earned_yer?: number;
  pending_yer?: number;
  approved_yer?: number;
  paid_yer?: number;
  commissions?: CommissionRow[];
  payouts?: PayoutRow[];
};
type PayoutProfile = {
  full_name: string;
  wallet_provider: string;
  wallet_account_number: string;
  payout_frequency: "weekly" | "monthly";
};
const emptyProfile: PayoutProfile = { full_name: "", wallet_provider: "jeeb", wallet_account_number: "", payout_frequency: "monthly" };
const statusLabels: Record<string, string> = { pending: "قيد المراجعة", approved: "معتمدة للصرف", paid: "تم صرفها", reversed: "ملغاة بعد الاسترداد" };
const money = (value: unknown) => Number(value ?? 0).toLocaleString("ar-YE") + " ريال";

export default function ReferralDashboard({ session }: { session: Session }) {
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [profile, setProfile] = useState<PayoutProfile>(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) { if (active) { setError("الاتصال بقاعدة البيانات غير متاح."); setLoading(false); } return; }
      setLoading(true); setError("");
      const [walletResult, profileResult] = await Promise.all([
        supabase.rpc("get_my_referral_wallet"),
        supabase.from("referral_payout_profiles")
          .select("full_name,wallet_provider,wallet_account_number,payout_frequency")
          .eq("referrer_id", session.user.id).maybeSingle()
      ]);
      if (!active) return;
      if (walletResult.error) setError(toArabicError(walletResult.error, "تعذر تحميل بيانات الإحالات."));
      else setWallet((walletResult.data ?? null) as WalletData | null);
      if (profileResult.error) setError(toArabicError(profileResult.error, "تعذر تحميل بيانات استلام الأرباح."));
      else if (profileResult.data) setProfile({ ...emptyProfile, ...profileResult.data });
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [session.user.id]);

  const referralLink = useMemo(() => {
    if (!wallet?.referral_code) return "";
    const url = new URL(window.location.href);
    url.searchParams.delete("job");
    url.searchParams.set("ref", wallet.referral_code);
    url.hash = "";
    return url.toString();
  }, [wallet?.referral_code]);

  const copyLink = async () => {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
      setNotice("تم نسخ رابط الإحالة.");
      setError("");
    } catch {
      setError("تعذر النسخ تلقائياً. انسخ الرابط يدوياً.");
    }
  };

  const shareLink = async () => {
    if (!referralLink) return;
    try {
      if (navigator.share) await navigator.share({ title: "فرصتي للعمل", text: "سجّل في منصة فرصتي عبر رابط الدعوة.", url: referralLink });
      else await copyLink();
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") return;
      setError("تعذرت مشاركة الرابط.");
    }
  };

  const saveProfile = async () => {
    if (!supabase) return;
    if (profile.full_name.trim().length < 3) { setError("اكتب الاسم الكامل المطابق لاسم صاحب المحفظة والبطاقة الشخصية."); return; }
    if (profile.wallet_account_number.trim().length < 5) { setError("أدخل رقم المحفظة بشكل صحيح."); return; }
    setSaving(true); setError(""); setNotice("");
    const { error: saveError } = await supabase.from("referral_payout_profiles").upsert({
      referrer_id: session.user.id,
      full_name: profile.full_name.trim(),
      wallet_provider: profile.wallet_provider,
      wallet_account_number: profile.wallet_account_number.trim(),
      payout_frequency: profile.payout_frequency,
      updated_at: new Date().toISOString()
    }, { onConflict: "referrer_id" });
    if (saveError) setError(toArabicError(saveError, "تعذر حفظ بيانات استلام الأرباح."));
    else setNotice("تم حفظ بيانات استلام الأرباح.");
    setSaving(false);
  };

  const remaining = Number(wallet?.pending_yer ?? 0) + Number(wallet?.approved_yer ?? 0);

  return <section className="referral-dashboard">
    <div className="referral-heading">
      <div><h3>برنامج الإحالات والعمولات</h3><p>انشر رابط التطبيق واحصل على عمولة 50 ريالاً عن كل مستخدم جديد يستوفي شروط الاستحقاق.</p></div>
      <Link2 size={24}/>
    </div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {loading ? <p className="referral-muted">جارٍ تحميل بيانات الإحالات…</p> : <>
      {referralLink ? <div className="referral-link-box">
        <code>{referralLink}</code>
        <button type="button" onClick={() => void copyLink()}><Copy size={15}/> نسخ الرابط</button>
        <button type="button" onClick={() => void shareLink()}><Share2 size={15}/> مشاركة</button>
      </div> : <p className="referral-muted">لم يتم إنشاء رابط الإحالة لهذا الحساب بعد. حدّث الصفحة أو تواصل مع الإدارة.</p>}
      <div className="referral-stats-grid">
        <div className="referral-stat"><strong>{Number(wallet?.referred_count ?? 0).toLocaleString("ar-YE")}</strong><span>إجمالي المنضمين عبر رابطك</span></div>
        <div className="referral-stat"><strong>{Number(wallet?.qualified_count ?? 0).toLocaleString("ar-YE")}</strong><span>المؤهلون للعمولة</span></div>
        <div className="referral-stat"><strong>{money(wallet?.earned_yer)}</strong><span>إجمالي العمولات المكتسبة</span></div>
        <div className="referral-stat"><strong>{money(remaining)}</strong><span>المتبقي للصرف (قيد المراجعة والمعتمد)</span></div>
        <div className="referral-stat"><strong>{money(wallet?.paid_yer)}</strong><span>العمولات المصروفة</span></div>
        <div className="referral-stat"><strong>{money(wallet?.approved_yer)}</strong><span>المعتمد للصرف</span></div>
      </div>
      <div className="referral-form">
        <h4><Wallet size={16}/> بيانات استلام الأرباح</h4>
        <p className="referral-muted">لا تظهر هذه البيانات إلا لصاحب الحساب والإدارة المخولة. تأكد من تطابق الاسم مع البطاقة وبيانات المحفظة.</p>
        <div className="referral-form-grid">
          <label className="referral-field">الاسم الكامل المطابق للبطاقة والمحفظة
            <input value={profile.full_name} onChange={e => setProfile(old => ({ ...old, full_name: e.target.value }))} autoComplete="name" maxLength={160}/>
          </label>
          <label className="referral-field">نوع المحفظة
            <select value={profile.wallet_provider} onChange={e => setProfile(old => ({ ...old, wallet_provider: e.target.value }))}>
              <option value="jeeb">جيب</option><option value="alkuraimi">الكريمي</option><option value="other">أخرى</option>
            </select>
          </label>
          <label className="referral-field">رقم المحفظة
            <input value={profile.wallet_account_number} onChange={e => setProfile(old => ({ ...old, wallet_account_number: e.target.value }))} inputMode="tel" dir="ltr" maxLength={64}/>
          </label>
          <label className="referral-field">موعد صرف الأرباح المفضل
            <select value={profile.payout_frequency} onChange={e => setProfile(old => ({ ...old, payout_frequency: e.target.value as "weekly" | "monthly" }))}>
              <option value="weekly">أسبوعياً</option><option value="monthly">شهرياً</option>
            </select>
          </label>
        </div>
        <button type="button" className="referral-primary-button" disabled={saving} onClick={() => void saveProfile()}>{saving ? "جارٍ الحفظ…" : "حفظ بيانات استلام الأرباح"}</button>
      </div>
      <div className="referral-history">
        <h4>سجل العمولات</h4>
        {(wallet?.commissions ?? []).length ? wallet!.commissions!.map((item, index) => <div className="referral-history-row" key={item.qualified_at + index}>
          <span>{money(item.amount_yer)}<small>{new Date(item.qualified_at).toLocaleDateString("ar-YE")}</small></span>
          <span className="referral-status">{statusLabels[item.status] ?? item.status}</span>
        </div>) : <p className="referral-muted">لا توجد عمولات مستحقة حتى الآن. تُحتسب العمولة بعد اعتماد دفع 200 ريال ونشر الوظيفة أو طلب الباحث عن عمل بنجاح.</p>}
      </div>
      {(wallet?.payouts ?? []).length > 0 && <div className="referral-history">
        <h4>سجل صرف الأرباح</h4>
        {wallet!.payouts!.map((item, index) => <div className="referral-history-row" key={item.paid_at + index}>
          <span>{money(item.amount_yer)}<small>{new Date(item.paid_at).toLocaleDateString("ar-YE")} · {item.period_month}</small></span>
          <span className="referral-status">تم الصرف</span>
        </div>)}
      </div>}
    </>}
  </section>;
}
