import { useCallback, useEffect, useState } from "react";
import { Copy, Share2, Users, BadgeCheck, Wallet, RefreshCw } from "lucide-react";
import { loadReferralData } from "../lib/referrals";

type ReferralState = Awaited<ReturnType<typeof loadReferralData>>;

export default function ReferralPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<ReferralState | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const loaded = await loadReferralData(userId);
      setData(loaded);
    } catch (cause) {
      setData(null);
      setError(cause instanceof Error ? cause.message : "تعذر تحميل بيانات الإحالة.");
    } finally {
      setBusy(false);
    }
  }, [userId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const shareText = () => {
    if (!data) return "";
    return `انضم إلى تطبيق فرصتي للعمل عبر رابط التنزيل:
${data.link.url}

كود الإحالة الخاص بي: ${data.code}
أدخل كود الإحالة عند إنشاء حسابك حتى تُسجل الإحالة بشكل صحيح.`;
  };

  const copyLink = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(shareText());
      setMessage("تم نسخ رابط التطبيق وكود الإحالة.");
    } catch {
      setMessage("تعذر النسخ تلقائياً. رابط التطبيق: " + data.link.url + " — كود الإحالة: " + data.code);
    }
  };

  const shareLink = async () => {
    if (!data) return;
    try {
      if (navigator.share) {
        await navigator.share({
          title: "فرصتي للعمل",
          text: shareText(),
          url: data.link.url
        });
      } else {
        await copyLink();
      }
    } catch {
      // The user may dismiss the native share sheet.
    }
  };

  return <section className="referral-panel">
    <div className="referral-panel-heading">
      <div>
        <span className="section-kicker">برنامج الإحالات</span>
        <h2>اربح 50 ريالاً عن كل مستخدم مؤهل</h2>
        <p>انشر رابط التطبيق وكود الإحالة، وتُحتسب العمولة وفق شروط المنصة.</p>
      </div>
      <Users size={26}/>
    </div>

    {busy && <p className="referral-status">جارٍ تحميل بيانات الإحالة...</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}

    {data && <>
      <div className="referral-link-row">
        <input readOnly value={data.link.url} dir="ltr" aria-label="رابط تنزيل التطبيق"/>
        <button onClick={copyLink} aria-label="نسخ الرابط وكود الإحالة"><Copy size={17}/></button>
        <button onClick={shareLink} aria-label="مشاركة الرابط وكود الإحالة"><Share2 size={17}/></button>
      </div>

      <div className="referral-qualification-code">
        <strong>كود الإحالة الخاص بك</strong>
        <span dir="ltr">{data.code}</span>
        <small>أرسل الكود مع رابط التطبيق. على المستخدم إدخاله في خانة كود الإحالة عند إنشاء الحساب.</small>
      </div>

      {data.statsError && <p className="referral-status" role="status">{data.statsError}</p>}

      {data.stats && <div className="referral-stats-grid">
        <div><Users size={18}/><strong>{data.stats.registered}</strong><span>المسجلون عبرك</span></div>
        <div><BadgeCheck size={18}/><strong>{data.stats.qualified}</strong><span>المؤهلون للعمولة</span></div>
        <div><Wallet size={18}/><strong>{data.stats.pending_amount} ر.ي</strong><span>عمولات بانتظار الاعتماد</span></div>
        <div><Wallet size={18}/><strong>{data.stats.paid_amount} ر.ي</strong><span>تم صرفه</span></div>
        <div><Wallet size={18}/><strong>{data.stats.reserved_amount} ر.ي</strong><span>معتمدة وقيد الصرف</span></div>
      </div>}

      <p className="referral-note">
        تُحتسب عمولة 50 ريالاً مرة واحدة فقط بعد اعتماد دفع 200 ريال ونجاح نشر وظيفة أو طلب باحث عن عمل. لا تُحتسب رسوم البحث أو الترويج أو فتح التواصل.
      </p>
      <p className="referral-note">
        تُعرض هنا الأعداد والمبالغ فقط دون أسماء الأشخاص الذين سجلوا عبرك. يتم تنسيق استلام المستحقات عند اعتماد الصرف من إدارة المنصة.
      </p>
    </>}

    {message && <p className="auth-success" role="status">{message}</p>}
    <button className="text-button referral-refresh" onClick={() => void refresh()} disabled={busy}>
      <RefreshCw size={15}/> تحديث البيانات
    </button>
  </section>;
}
