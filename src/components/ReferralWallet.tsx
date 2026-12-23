import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import { Copy, Gift, RefreshCw } from "lucide-react";

type Commission = { amount_yer: number; status: "pending" | "approved" | "paid" | "reversed"; period_month: string; qualified_at: string };
type Payout = { amount_yer: number; period_month: string; paid_at: string; payment_reference: string | null };
type Wallet = {
  referral_code: string; referred_count: number; qualified_count: number;
  earned_yer: number; pending_yer: number; approved_yer: number; paid_yer: number; reversed_yer: number;
  commissions: Commission[]; payouts: Payout[];
};
const emptyWallet: Wallet = { referral_code: "", referred_count: 0, qualified_count: 0, earned_yer: 0, pending_yer: 0, approved_yer: 0, paid_yer: 0, reversed_yer: 0, commissions: [], payouts: [] };
const money = (value: number) => Number(value || 0).toLocaleString("ar-YE") + " ريال";
const monthLabel = (value: string) => value ? new Date(value.slice(0, 7) + "-01T00:00:00").toLocaleDateString("ar-YE", { year: "numeric", month: "long" }) : "—";
const statusLabel: Record<string, string> = { pending: "قيد المراجعة", approved: "معتمد للصرف", paid: "تم الصرف", reversed: "ملغى / معكوس" };

export default function ReferralWallet() {
  const [wallet, setWallet] = useState<Wallet>(emptyWallet);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const referralLink = useMemo(() => {
    const configuredUrl = import.meta.env.VITE_PUBLIC_APP_URL?.trim();
    const publicBase = configuredUrl || (window.location.protocol === "https:" ? window.location.origin : "");
    return wallet.referral_code && publicBase ? publicBase.replace(/\\/$/, "") + "/?ref=" + encodeURIComponent(wallet.referral_code) : "";
  }, [wallet.referral_code]);
  const load = useCallback(async () => {
    if (!supabase) { setError("الاتصال بقاعدة البيانات غير متاح."); setBusy(false); return; }
    setBusy(true); setError("");
    const { data, error: requestError } = await supabase.rpc("get_my_referral_wallet");
    if (requestError) setError(toArabicError(requestError, "تعذر تحميل محفظة العمولات."));
    else setWallet({ ...emptyWallet, ...(data as Partial<Wallet>) });
    setBusy(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const copyLink = async () => {
    if (!referralLink) return;
    try { await navigator.clipboard.writeText(referralLink); setCopied(true); window.setTimeout(() => setCopied(false), 2200); }
    catch { setError("تعذر نسخ الرابط تلقائياً. انسخ الرابط الظاهر يدوياً."); }
  };
  return <section className="referral-wallet">
    <div className="referral-wallet-heading">
      <span className="referral-wallet-icon"><Gift size={21}/></span>
      <div><h3>ادعُ أصدقاءك واكسب</h3><p>50 ريالاً عن أول نشر مدفوع ومؤكد لكل شخص تدعوه مباشرة.</p></div>
      <button className="icon-button" onClick={() => void load()} disabled={busy} aria-label="تحديث العمولات"><RefreshCw size={17}/></button>
    </div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    <div className="referral-link-box">
      <span>رابط دعوتك الخاص</span>
      <input readOnly value={referralLink || (busy ? "جارٍ تجهيز رابط الدعوة..." : "يلزم ضبط رابط الموقع الرسمي للتطبيق")} dir="ltr" aria-label="رابط الدعوة"/>
      {wallet.referral_code && <small>رمز دعوتك: <strong dir="ltr">{wallet.referral_code}</strong></small>}
      <button className="primary-button" onClick={() => void copyLink()} disabled={!referralLink}>{copied ? "تم النسخ" : <><Copy size={16}/> نسخ الرابط</>}</button>
    </div>
    <div className="referral-wallet-stats">
      <article><strong>{Number(wallet.referred_count).toLocaleString("ar-YE")}</strong><span>حساباً انضم عبر رابطك</span></article>
      <article><strong>{Number(wallet.qualified_count).toLocaleString("ar-YE")}</strong><span>عمولات عن نشر مؤكد</span></article>
      <article><strong>{money(wallet.earned_yer)}</strong><span>إجمالي العمولات المكتسبة</span></article>
      <article><strong>{money(wallet.pending_yer)}</strong><span>قيد مراجعة الإدارة</span></article>
      <article className="is-approved"><strong>{money(wallet.approved_yer)}</strong><span>المبلغ المعتمد للصرف</span></article>
      <article><strong>{money(wallet.paid_yer)}</strong><span>إجمالي ما تم صرفه</span></article>
    </div>
    <p className="referral-wallet-note">لا تُحتسب عمولة التسجيل وحده. تُضاف 50 ريالاً مرة واحدة فقط بعد تأكيد أول رسوم نشر وظيفة أو طلب باحث عن عمل أو بحث مدفوع عن موظفين لصاحب المؤسسة. لا تنتقل عمولات المدعوين إلى صاحب الرابط الأعلى.</p>
    <div className="referral-history">
      <h4>سجل العمولات</h4>
      {busy ? <p className="profile-hint">جارٍ تحميل السجل…</p> : wallet.commissions.length === 0 ? <p className="empty-state">لم تُسجّل عمولات بعد. شارك رابطك مع أصدقائك.</p> : wallet.commissions.map((item, index) => <article key={item.qualified_at + "-" + index}>
        <div><strong>{money(item.amount_yer)}</strong><small>{monthLabel(item.period_month)} · {new Date(item.qualified_at).toLocaleDateString("ar-YE")}</small></div>
        <span className={"referral-status referral-" + item.status}>{statusLabel[item.status] || item.status}</span>
      </article>)}
    </div>
    {wallet.payouts.length > 0 && <div className="referral-history">
      <h4>سجل الصرف الشهري</h4>
      {wallet.payouts.map((item, index) => <article key={item.period_month + "-" + index}>
        <div><strong>{money(item.amount_yer)}</strong><small>{monthLabel(item.period_month)} · {new Date(item.paid_at).toLocaleDateString("ar-YE")}</small></div>
        <span className="referral-status referral-paid">تم الصرف</span>
      </article>)}
    </div>}
  </section>;
}
