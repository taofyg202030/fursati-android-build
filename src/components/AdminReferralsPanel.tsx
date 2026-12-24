import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, RefreshCw, Wallet } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type ReferralRow = {
  referrer_id: string;
  referrer_name: string;
  referral_code: string;
  registered_count: number;
  qualified_count: number;
  pending_count: number;
  approved_count: number;
  paid_count: number;
  pending_amount: number;
  approved_amount: number;
  paid_amount: number;
  earned_amount: number;
  remaining_amount: number;
  payout_frequency: string;
  beneficiary_name: string | null;
  wallet_provider: string | null;
  wallet_account_number: string | null;
  last_paid_at: string | null;
  last_payment_reference: string | null;
  payout_history: { amount_yer: number; period_start: string | null; period_end: string | null; paid_at: string; payment_reference: string | null }[];
};
type PeriodDraft = { start: string; end: string; reference: string; note: string };
const emptyDraft: PeriodDraft = { start: "", end: "", reference: "", note: "" };
const money = (value: unknown) => Number(value ?? 0).toLocaleString("ar-YE") + " ريال";
const providerLabels: Record<string, string> = { jeeb: "جيب", alkuraimi: "الكريمي", other: "أخرى" };

export default function AdminReferralsPanel() {
  const [rows, setRows] = useState<ReferralRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PeriodDraft>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!supabase) { setError("الاتصال بقاعدة البيانات غير متاح."); setLoading(false); return; }
    setLoading(true); setError("");
    const { data, error: loadError } = await supabase.rpc("admin_list_referral_overview");
    if (loadError) setError(toArabicError(loadError, "تعذر تحميل بيانات الإحالات."));
    else setRows((data ?? []) as ReferralRow[]);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const updateDraft = (id: string, key: keyof PeriodDraft, value: string) => {
    setDrafts(old => ({ ...old, [id]: { ...(old[id] ?? emptyDraft), [key]: value } }));
  };

  const approvePeriod = async (row: ReferralRow) => {
    if (!supabase) return;
    const draft = drafts[row.referrer_id] ?? emptyDraft;
    if (!draft.start || !draft.end) { setError("حدد بداية الفترة ونهايتها أولاً."); return; }
    setBusyId(row.referrer_id); setError(""); setNotice("");
    const { data, error: actionError } = await supabase.rpc("admin_approve_referral_period_commissions", {
      p_referrer_id: row.referrer_id, p_period_start: draft.start, p_period_end: draft.end, p_note: draft.note || null
    });
    if (actionError) setError(toArabicError(actionError, "تعذر اعتماد عمولات الفترة."));
    else { setNotice("تم اعتماد " + Number(data ?? 0).toLocaleString("ar-YE") + " عمولة للفترة المحددة."); await load(); }
    setBusyId("");
  };

  const markPaid = async (row: ReferralRow) => {
    if (!supabase) return;
    const draft = drafts[row.referrer_id] ?? emptyDraft;
    if (!draft.start || !draft.end) { setError("حدد بداية الفترة ونهايتها أولاً."); return; }
    if (!draft.reference.trim()) { setError("أدخل مرجع التحويل لتوثيق عملية الصرف."); return; }
    setBusyId(row.referrer_id); setError(""); setNotice("");
    const { error: actionError } = await supabase.rpc("admin_mark_referral_period_paid", {
      p_referrer_id: row.referrer_id, p_period_start: draft.start, p_period_end: draft.end,
      p_payment_reference: draft.reference.trim(), p_note: draft.note || null
    });
    if (actionError) setError(toArabicError(actionError, "تعذر تسجيل صرف العمولة."));
    else { setNotice("تم تسجيل الصرف وتحديث رصيد صاحب الرابط."); setDrafts(old => ({ ...old, [row.referrer_id]: emptyDraft })); await load(); }
    setBusyId("");
  };

  const totals = rows.reduce((acc, row) => ({
    owners: acc.owners + 1,
    registrations: acc.registrations + Number(row.registered_count ?? 0),
    qualified: acc.qualified + Number(row.qualified_count ?? 0),
    remaining: acc.remaining + Number(row.remaining_amount ?? 0),
    paid: acc.paid + Number(row.paid_amount ?? 0)
  }), { owners: 0, registrations: 0, qualified: 0, remaining: 0, paid: 0 });

  return <section className="admin-referrals">
    <div className="referral-heading"><div><h3>إدارة الإحالات والعمولات</h3><p>عرض إجمالي المنضمين والعمولات لكل صاحب رابط. لا تُعرض أسماء أو هويات الأشخاص المنضمين.</p></div><button className="referral-secondary-button" type="button" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/> تحديث</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {loading ? <p className="referral-muted">جارٍ تحميل الإحالات…</p> : <>
      <div className="referral-stats-grid">
        <div className="referral-stat"><strong>{totals.owners.toLocaleString("ar-YE")}</strong><span>أصحاب روابط الإحالة</span></div>
        <div className="referral-stat"><strong>{totals.registrations.toLocaleString("ar-YE")}</strong><span>إجمالي المنضمين</span></div>
        <div className="referral-stat"><strong>{totals.qualified.toLocaleString("ar-YE")}</strong><span>المؤهلون للعمولة</span></div>
        <div className="referral-stat"><strong>{money(totals.remaining)}</strong><span>المتبقي للصرف</span></div>
        <div className="referral-stat"><strong>{money(totals.paid)}</strong><span>إجمالي المصروف</span></div>
      </div>
      {rows.length === 0 ? <p className="referral-muted">لا توجد روابط إحالة مسجلة حتى الآن.</p> : rows.map(row => {
        const draft = drafts[row.referrer_id] ?? emptyDraft;
        return <article className="admin-referral-card" key={row.referrer_id}>
          <div className="admin-referral-card-head"><div><strong>{row.referrer_name || "صاحب رابط الإحالة"}</strong><div className="admin-referral-code">كود الإحالة: {row.referral_code}</div></div><span className="referral-status">{row.payout_frequency === "weekly" ? "صرف أسبوعي" : "صرف شهري"}</span></div>
          <div className="admin-referral-metrics">
            <div><strong>{Number(row.registered_count ?? 0).toLocaleString("ar-YE")}</strong><span>المنضمون عبر الرابط</span></div>
            <div><strong>{Number(row.qualified_count ?? 0).toLocaleString("ar-YE")}</strong><span>المؤهلون للعمولة</span></div>
            <div><strong>{money(row.pending_amount)}</strong><span>قيد المراجعة ({row.pending_count})</span></div>
            <div><strong>{money(row.approved_amount)}</strong><span>معتمد للصرف ({row.approved_count})</span></div>
            <div><strong>{money(row.paid_amount)}</strong><span>تم صرفه ({row.paid_count})</span></div>
            <div><strong>{money(row.remaining_amount)}</strong><span>المتبقي للصرف</span></div>
          </div>
          <div className="admin-referral-private"><strong>بيانات استلام الأرباح:</strong><br/>
            الاسم: {row.beneficiary_name || "لم يُسجل بعد"}<br/>
            المحفظة: {providerLabels[row.wallet_provider ?? ""] ?? "غير محددة"}<br/>
            رقم المحفظة: {row.wallet_account_number || "لم يُسجل بعد"}<br/>
            آخر صرف: {row.last_paid_at ? new Date(row.last_paid_at).toLocaleDateString("ar-YE") : "لا يوجد"}{row.last_payment_reference ? " · مرجع: " + row.last_payment_reference : ""}
          </div>
          <div className="admin-referral-period">
            <label>بداية الفترة<input type="date" value={draft.start} onChange={e => updateDraft(row.referrer_id, "start", e.target.value)}/></label>
            <label>نهاية الفترة<input type="date" value={draft.end} onChange={e => updateDraft(row.referrer_id, "end", e.target.value)}/></label>
            <label>مرجع التحويل<input value={draft.reference} onChange={e => updateDraft(row.referrer_id, "reference", e.target.value)} placeholder="رقم الحوالة أو المرجع"/></label>
            <label>ملاحظة الإدارة<input value={draft.note} onChange={e => updateDraft(row.referrer_id, "note", e.target.value)} placeholder="اختياري"/></label>
          </div>
          <div className="admin-actions">
            <button className="text-button" type="button" disabled={!!busyId || Number(row.pending_count) === 0} onClick={() => void approvePeriod(row)}><CheckCircle2 size={15}/> اعتماد عمولات الفترة</button>
            <button className="primary-button" type="button" disabled={!!busyId || Number(row.approved_count) === 0} onClick={() => void markPaid(row)}><Wallet size={15}/> تسجيل الإيداع وصرف العمولة</button>
          </div>
          {(row.payout_history ?? []).length > 0 && <div className="admin-referral-history"><strong>سجل الإيداعات السابقة</strong>{row.payout_history.map((p, index) => <p key={p.paid_at + index}>{money(p.amount_yer)} · {p.period_start || "—"} إلى {p.period_end || "—"} · {new Date(p.paid_at).toLocaleDateString("ar-YE")}{p.payment_reference ? " · " + p.payment_reference : ""}</p>)}</div>}
        </article>;
      })}
    </>}
  </section>;
}
