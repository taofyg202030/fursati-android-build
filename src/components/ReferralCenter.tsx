import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Copy, Gift, RefreshCw, Share2, Users, Wallet } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type ReferralAccount = { referral_code: string; referred_by: string | null };
type Commission = {
  id: string;
  referred_user_id: string;
  payment_transaction_id: string;
  payment_purpose: string;
  payment_amount_yer: number;
  commission_amount_yer: number;
  status: "earned" | "reversed";
  created_at: string;
  referred_profile: { display_name: string } | null;
};

export default function ReferralCenter({ session }: { session: Session }) {
  const [account, setAccount] = useState<ReferralAccount | null>(null);
  const [commissions, setCommissions] = useState<Commission[]>([]);
  const [inviteCount, setInviteCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError("");
    try {
      const [{ data: accountData, error: accountError }, { data: commissionData, error: commissionError }, { count, error: countError }] = await Promise.all([
        supabase.from("referral_accounts").select("referral_code,referred_by").eq("user_id", session.user.id).single(),
        supabase.from("referral_commissions")
          .select("id,referred_user_id,payment_transaction_id,payment_purpose,payment_amount_yer,commission_amount_yer,status,created_at,referred_profile:profiles!referral_commissions_referred_user_id_fkey(display_name)")
          .eq("referrer_id", session.user.id).order("created_at", { ascending: false }).limit(100),
        supabase.from("referral_accounts").select("user_id", { count: "exact", head: true }).eq("referred_by", session.user.id)
      ]);
      if (accountError) throw accountError;
      if (commissionError) throw commissionError;
      if (countError) throw countError;
      setAccount(accountData as ReferralAccount);
      setCommissions((commissionData ?? []) as unknown as Commission[]);
      setInviteCount(count ?? 0);
    } catch (cause) {
      setError(toArabicError(cause, "تعذر تحميل بيانات الدعوات والعمولات. تأكد من تطبيق تحديث قاعدة البيانات."));
    } finally { setLoading(false); }
  }, [session.user.id]);

  useEffect(() => { void load(); }, [load]);

  const inviteUrl = useMemo(() => account ? `${window.location.origin}/?ref=${encodeURIComponent(account.referral_code)}` : "", [account]);
  const earned = commissions.filter(row => row.status === "earned").reduce((sum, row) => sum + Number(row.commission_amount_yer), 0);
  const reversed = commissions.filter(row => row.status === "reversed").reduce((sum, row) => sum + Number(row.commission_amount_yer), 0);
  const copyLink = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setNotice("تم نسخ رابط دعوتك. أرسله إلى أصدقائك.");
    } catch {
      setNotice("تعذر النسخ تلقائياً. اضغط مطولاً على الرابط لنسخه.");
    }
  };
  const shareLink = async () => {
    if (!inviteUrl) return;
    if (navigator.share) {
      try { await navigator.share({ title: "فرصتي للعمل", text: "انضم إلى منصة فرصتي للعمل عبر رابط دعوتي.", url: inviteUrl }); }
      catch (cause) { if (cause instanceof Error && cause.name !== "AbortError") setError("تعذرت مشاركة الرابط."); }
    } else { await copyLink(); }
  };

  if (loading) return <section className="referral-center"><p>جارٍ تحميل برنامج الدعوات...</p></section>;

  return <section className="referral-center">
    <div className="referral-heading">
      <div><span className="section-kicker">اكسب مع فرصتي للعمل</span><h3><Gift size={21}/> دعوة الأصدقاء والعمولات</h3></div>
      <button className="text-button" onClick={() => void load()} aria-label="تحديث" title="تحديث"><RefreshCw size={16}/></button>
    </div>
    <p className="profile-hint">شارك رابطك. تحصل على 10 ريالات عن كل نشر وظيفة أو طلب باحث عن عمل بقيمة 200 ريال يتم تأكيد دفعه من النظام.</p>
    <div className="referral-link-box">
      <span>رابط دعوتك الخاص</span>
      <code dir="ltr">{inviteUrl || "جارٍ تجهيز الرابط..."}</code>
      <div className="referral-actions">
        <button className="primary-button" onClick={() => void copyLink()} disabled={!inviteUrl}><Copy size={16}/> نسخ الرابط</button>
        <button className="secondary-button" onClick={() => void shareLink()} disabled={!inviteUrl}><Share2 size={16}/> مشاركة</button>
      </div>
    </div>
    <div className="referral-stats">
      <div><Users size={18}/><strong>{inviteCount}</strong><span>أشخاص انضموا</span></div>
      <div><Wallet size={18}/><strong>{earned.toLocaleString("ar-YE")} ريال</strong><span>عمولات مكتسبة</span></div>
      <div><Gift size={18}/><strong>{commissions.filter(row => row.status === "earned").length}</strong><span>عمليات مدفوعة</span></div>
    </div>
    {reversed > 0 && <p className="profile-hint">تم عكس {reversed.toLocaleString("ar-YE")} ريال من عمولات عمليات مستردة.</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    <div className="referral-history-heading"><h4>سجل الدعوات والعمولات</h4><span>{commissions.length} عملية</span></div>
    {commissions.length === 0 ? <div className="empty-state">لم تسجل عمولات بعد. ستظهر هنا أسماء المدعوين وعمولات النشر بعد تأكيد الدفع.</div> : commissions.map(row => <article className="referral-row" key={row.id}>
      <div><strong>{row.referred_profile?.display_name || "مستخدم مدعو"}</strong><span>{row.payment_purpose === "job_publish" ? "نشر وظيفة" : "نشر طلب باحث عن عمل"} · {row.payment_amount_yer} ريال</span><small>{new Date(row.created_at).toLocaleString("ar-YE")} · رقم العملية: {row.payment_transaction_id.slice(0, 8)}</small></div>
      <b className={row.status === "earned" ? "referral-earned" : "referral-reversed"}>{row.status === "earned" ? "+" : "−"}{row.commission_amount_yer} ريال</b>
    </article>)}
    <p className="profile-hint">العمولات نقاط داخل رصيد المنصة، ولا تعني تحويلًا نقديًا تلقائيًا. لا تُحتسب الدعوة عن التسجيل وحده أو عن الدفع غير المؤكد.</p>
  </section>;
}
