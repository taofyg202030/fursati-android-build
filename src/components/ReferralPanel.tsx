import { useCallback, useEffect, useState } from "react";
import { Copy, Share2, Users, BadgeCheck, Wallet, RefreshCw } from "lucide-react";
import { loadReferralData, saveReferralPayoutProfile, type ReferralCredentials } from "../lib/referrals";

type ReferralState = Awaited<ReturnType<typeof loadReferralData>>;

export default function ReferralPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<ReferralState | null>(null);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [fullName, setFullName] = useState("");
  const [walletType, setWalletType] = useState("jeeb");
  const [walletNumber, setWalletNumber] = useState("");
  const [frequency, setFrequency] = useState("weekly");

  const refresh = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const loaded = await loadReferralData(userId);
      setData(loaded);
      if (loaded.payout) {
        setFullName(loaded.payout.full_name);
        setWalletType(loaded.payout.wallet_type);
        setWalletNumber(loaded.payout.wallet_number);
        setFrequency(loaded.payout.payout_frequency);
      }
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحميل بيانات الإحالة."); }
    finally { setBusy(false); }
  }, [userId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const copyLink = async () => {
    if (!data) return;
    try { await navigator.clipboard.writeText(data.link.url); setMessage("تم نسخ رابط الإحالة."); }
    catch { setMessage("تعذر النسخ تلقائياً. انسخ الرابط يدوياً: " + data.link.url); }
  };
  const shareLink = async () => {
    if (!data) return;
    try {
      if (navigator.share) await navigator.share({ title: "فرصتي للعمل", text: "انضم إلى فرصتي للعمل عبر رابط الإحالة الخاص بي", url: data.link.url });
      else await copyLink();
    } catch { /* share sheet dismissed */ }
  };
  const saveProfile = async () => {
    if (!data) return;
    setSaving(true); setError(""); setMessage("");
    try {
      await saveReferralPayoutProfile(
        { account_id: data.account_id, account_secret: data.account_secret } as ReferralCredentials,
        { full_name: fullName, wallet_type: walletType, wallet_number: walletNumber, payout_frequency: frequency }
      );
      setMessage("تم حفظ بيانات استلام الأرباح.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر حفظ بيانات المحفظة."); }
    finally { setSaving(false); }
  };

  return <section className="referral-panel">
    <div className="referral-panel-heading"><div><span className="section-kicker">برنامج الإحالات</span><h2>اربح 50 ريالاً عن كل مستخدم مؤهل</h2><p>انشر رابط التطبيق واحصل على عمولة عن كل مستخدم ينضاف عبرك.</p></div><Users size={26}/></div>
    {busy && <p className="referral-status">جارٍ تحميل رابط الإحالة والإحصائيات...</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {data && <>
      <div className="referral-link-row"><input readOnly value={data.link.url} dir="ltr" aria-label="رابط الإحالة"/><button onClick={copyLink} aria-label="نسخ الرابط"><Copy size={17}/></button><button onClick={shareLink} aria-label="مشاركة الرابط"><Share2 size={17}/></button></div>
      {data.registration.referred && data.registration.qualification_code && <div className="referral-qualification-code"><strong>رمز تأكيد إحالتك</strong><span dir="ltr">{data.registration.qualification_code}</span><small>احتفظ به وقدّمه للإدارة عند مراجعة استحقاق العمولة. لا يحتوي على اسمك أو رقم حسابك.</small></div>}
      <div className="referral-stats-grid">
        <div><Users size={18}/><strong>{data.stats.registered ?? 0}</strong><span>المسجلون عبرك</span></div>
        <div><BadgeCheck size={18}/><strong>{data.stats.qualified ?? 0}</strong><span>المؤهلون للعمولة</span></div>
        <div><Wallet size={18}/><strong>{data.stats.pending_amount ?? 0} ر.ي</strong><span>عمولات غير مصروفة</span></div>
        <div><Wallet size={18}/><strong>{data.stats.paid_amount ?? 0} ر.ي</strong><span>تم صرفه</span></div>
        <div><Wallet size={18}/><strong>{data.stats.reserved_amount ?? 0} ر.ي</strong><span>قيد إجراء الصرف</span></div>
      </div>
      <p className="referral-note">تُحتسب عمولة 50 ريالاً مرة واحدة فقط بعد اعتماد دفع 200 ريال ونجاح نشر وظيفة أو طلب باحث عن عمل. لا تُحتسب رسوم البحث أو الترويج أو فتح التواصل.</p>
      <div className="referral-payout-form">
        <h3>بيانات استلام الأرباح</h3>
        <label>الاسم الكامل المطابق للبطاقة<input value={fullName} onChange={e => setFullName(e.target.value)} autoComplete="name"/></label>
        <label>نوع المحفظة<select value={walletType} onChange={e => setWalletType(e.target.value)}><option value="jeeb">جيب</option><option value="alkuraimi">الكريمي</option><option value="other">أخرى</option></select></label>
        <label>رقم المحفظة<input value={walletNumber} onChange={e => setWalletNumber(e.target.value)} inputMode="tel" dir="ltr"/></label>
        <label>موعد الصرف<select value={frequency} onChange={e => setFrequency(e.target.value)}><option value="weekly">أسبوعياً</option><option value="monthly">شهرياً</option></select></label>
        <button className="primary-button" disabled={saving || !fullName.trim() || !walletNumber.trim()} onClick={saveProfile}>{saving ? "جارٍ الحفظ..." : "حفظ بيانات الاستلام"}</button>
      </div>
    </>}
    {message && <p className="auth-success" role="status">{message}</p>}
    <button className="text-button referral-refresh" onClick={() => void refresh()} disabled={busy}><RefreshCw size={15}/> تحديث البيانات</button>
  </section>;
}
