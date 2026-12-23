import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import { CheckCircle2, RefreshCw, Wallet } from "lucide-react";

type ReferralRow = {
  referral_id: string; referrer_id: string; referrer_name: string; referral_code: string;
  referred_user_id: string; referred_name: string; referred_role: string; registered_at: string;
  commission_id: string | null; amount_yer: number | null; commission_status: string | null;
  period_month: string | null; publication_type: string | null; payment_status: string | null;
  payment_verified_at: string | null; paid_at: string | null; payment_reference: string | null;
};
type MonthGroup = {
  key: string; referrer_id: string; referrer_name: string; period_month: string;
  pending: number; approved: number; paid: number; reversed: number;
  approvedAmount: number; paidAmount: number;
};
const money = (value: number) => Number(value || 0).toLocaleString("ar-YE") + " ريال";
const monthLabel = (value: string) => new Date(value.slice(0, 7) + "-01T00:00:00").toLocaleDateString("ar-YE", { year: "numeric", month: "long" });
const statusText: Record<string, string> = { pending: "قيد المراجعة", approved: "معتمد للصرف", paid: "تم الصرف", reversed: "معكوس" };
const roleText: Record<string, string> = { job_seeker: "باحث عن عمل", employer: "مؤسسة" };

export default function AdminReferralCommissions() {
  const [rows, setRows] = useState<ReferralRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [references, setReferences] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    const { data, error: requestError } = await supabase.rpc("admin_list_referral_commissions");
    if (requestError) setError(toArabicError(requestError, "تعذر تحميل سجل الإحالات والعمولات."));
    else setRows((data ?? []) as ReferralRow[]);
    setBusy(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const groups = useMemo(() => {
    const map = new Map<string, MonthGroup>();
    for (const row of rows) {
      if (!row.commission_id || !row.period_month || !row.commission_status) continue;
      const key = row.referrer_id + ":" + row.period_month;
      const group = map.get(key) ?? {
        key, referrer_id: row.referrer_id, referrer_name: row.referrer_name,
        period_month: row.period_month, pending: 0, approved: 0, paid: 0, reversed: 0,
        approvedAmount: 0, paidAmount: 0
      };
      if (row.commission_status === "pending") group.pending++;
      if (row.commission_status === "approved") { group.approved++; group.approvedAmount += Number(row.amount_yer || 0); }
      if (row.commission_status === "paid") { group.paid++; group.paidAmount += Number(row.amount_yer || 0); }
      if (row.commission_status === "reversed") group.reversed++;
      map.set(key, group);
    }
    return [...map.values()].sort((a, b) => b.period_month.localeCompare(a.period_month) || a.referrer_name.localeCompare(b.referrer_name, "ar"));
  }, [rows]);

  const approve = async (row: ReferralRow) => {
    if (!supabase || !row.commission_id) return;
    setBusy(true); setError(""); setNotice("");
    const { error: requestError } = await supabase.rpc("admin_approve_referral_commission", {
      p_commission_id: row.commission_id, p_note: notes[row.commission_id] || null
    });
    if (requestError) setError(toArabicError(requestError, "تعذر اعتماد العمولة."));
    else { setNotice("تم اعتماد العمولة المحددة."); setNotes(old => ({ ...old, [row.commission_id!]: "" })); await load(); }
    setBusy(false);
  };

  const reverse = async (row: ReferralRow) => {
    if (!supabase || !row.commission_id) return;
    const reason = notes[row.commission_id] || "";
    if (reason.trim().length < 3) { setError("اكتب سبب استبعاد العمولة قبل تسجيل القرار."); return; }
    setBusy(true); setError(""); setNotice("");
    const { error: requestError } = await supabase.rpc("admin_reverse_referral_commission", {
      p_commission_id: row.commission_id, p_note: reason.trim()
    });
    if (requestError) setError(toArabicError(requestError, "تعذر استبعاد العمولة."));
    else { setNotice("تم استبعاد العمولة المحددة."); setNotes(old => ({ ...old, [row.commission_id!]: "" })); await load(); }
    setBusy(false);
  };

  const payMonth = async (group: MonthGroup) => {
    if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    const { error: requestError } = await supabase.rpc("admin_mark_referral_month_paid", {
      p_referrer_id: group.referrer_id,
      p_period_month: group.period_month,
      p_payment_reference: references[group.key] || null,
      p_note: null
    });
    if (requestError) setError(toArabicError(requestError, "تعذر تسجيل صرف عمولات هذا الشهر."));
    else { setNotice("تم تسجيل صرف " + money(group.approvedAmount) + " لصاحب رابط الدعوة عن " + monthLabel(group.period_month) + "."); await load(); }
    setBusy(false);
  };

  const referredCount = rows.length;
  const qualified = rows.filter(row => row.commission_id && row.commission_status !== "reversed").length;
  const pending = rows.filter(row => row.commission_status === "pending").reduce((sum, row) => sum + Number(row.amount_yer || 0), 0);
  const approved = rows.filter(row => row.commission_status === "approved").reduce((sum, row) => sum + Number(row.amount_yer || 0), 0);
  const paid = rows.filter(row => row.commission_status === "paid").reduce((sum, row) => sum + Number(row.amount_yer || 0), 0);

  return <section className="admin-referrals">
    <div className="admin-referrals-toolbar"><p>تُحتسب 50 ريالاً مرة واحدة بعد أول نشر وظيفة أو طلب باحث عن عمل أو بحث مدفوع عن موظفين لصاحب المؤسسة، بعد تأكيد الدفع. لا توجد عمولات متسلسلة.</p><button className="text-button" disabled={busy} onClick={() => void load()}><RefreshCw size={16}/> تحديث</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    <div className="admin-referral-stats">
      <article><strong>{referredCount.toLocaleString("ar-YE")}</strong><span>حساباً تمت إحالته مباشرة</span></article>
      <article><strong>{qualified.toLocaleString("ar-YE")}</strong><span>عمولة عن نشر مؤكد</span></article>
      <article><strong>{money(pending)}</strong><span>قيد المراجعة</span></article>
      <article><strong>{money(approved)}</strong><span>معتمد للصرف</span></article>
      <article><strong>{money(paid)}</strong><span>تم صرفه</span></article>
    </div>
    <h4><Wallet size={17}/> كشوف الصرف الشهرية</h4>
    {groups.length === 0 ? <p className="empty-state">لا توجد عمولات مؤهلة حتى الآن.</p> : <div className="admin-referral-months">
      {groups.map(group => <article key={group.key}>
        <div><strong>{group.referrer_name}</strong><span>{monthLabel(group.period_month)}</span></div>
        <p>قيد المراجعة: {group.pending} · معتمد: {group.approved} · مصروف: {group.paid} · معكوس: {group.reversed}</p>
        <p>المعتمد للصرف: <strong>{money(group.approvedAmount)}</strong> · المصروف: <strong>{money(group.paidAmount)}</strong></p>
        {group.approved > 0 && group.paid === 0 && <div className="admin-referral-pay">
          <input value={references[group.key] || ""} onChange={event => setReferences(old => ({ ...old, [group.key]: event.target.value }))} placeholder="مرجع الحوالة (اختياري)" aria-label="مرجع الحوالة"/>
          <button className="primary-button" disabled={busy || group.pending > 0} onClick={() => void payMonth(group)}><CheckCircle2 size={16}/> تسجيل صرف الشهر</button>
        </div>}
        {group.pending > 0 && <small className="profile-hint">يجب مراجعة العمولات المعلقة قبل صرف كشف الشهر.</small>}
      </article>)}
    </div>}
    <h4>سجل الأشخاص الذين انضموا عبر الروابط</h4>
    {busy && rows.length === 0 ? <p className="profile-hint">جارٍ تحميل البيانات…</p> : rows.length === 0 ? <p className="empty-state">لا توجد إحالات مسجلة.</p> : <div className="admin-v2-records">
      {rows.map(row => <article className="admin-v2-record" key={row.referral_id}>
        <div className="admin-v2-record-title"><strong>{row.referred_name}</strong><span>{row.commission_status ? statusText[row.commission_status] || row.commission_status : "لم يستوفِ شرط العمولة"}</span></div>
        <dl>
          <div><dt>صاحب رابط الدعوة</dt><dd>{row.referrer_name}</dd></div>
          <div><dt>رمز الدعوة</dt><dd>{row.referral_code}</dd></div>
          <div><dt>نوع الحساب</dt><dd>{roleText[row.referred_role] || row.referred_role}</dd></div>
          <div><dt>تاريخ التسجيل</dt><dd>{new Date(row.registered_at).toLocaleString("ar-YE")}</dd></div>
          <div><dt>النشر المؤهل</dt><dd>{row.publication_type || "لم ينفذ أول نشر مدفوع"}</dd></div>
          <div><dt>حالة الدفع</dt><dd>{row.payment_status || "لا توجد عملية مؤهلة"}</dd></div>
          <div><dt>تأكيد الدفع</dt><dd>{row.payment_verified_at ? new Date(row.payment_verified_at).toLocaleString("ar-YE") : "—"}</dd></div>
          <div><dt>العمولة</dt><dd>{row.amount_yer == null ? "0 ريال" : money(row.amount_yer)}</dd></div>
          <div><dt>شهر الاستحقاق</dt><dd>{row.period_month ? monthLabel(row.period_month) : "—"}</dd></div>
          <div><dt>تاريخ الصرف</dt><dd>{row.paid_at ? new Date(row.paid_at).toLocaleString("ar-YE") : "—"}</dd></div>
          <div><dt>مرجع الصرف</dt><dd>{row.payment_reference || "—"}</dd></div>
        </dl>
        {(row.commission_status === "pending" || row.commission_status === "approved") && row.commission_id && <div className="admin-payment-review">
          <label className="auth-field"><span>سبب الاستبعاد (إلزامي عند الاستبعاد)</span><input value={notes[row.commission_id] || ""} onChange={event => setNotes(old => ({ ...old, [row.commission_id!]: event.target.value }))} placeholder="سبب الاستبعاد أو ملاحظة المراجعة"/></label>
          <div className="admin-actions">
            {row.commission_status === "pending" && <button className="primary-button" disabled={busy} onClick={() => void approve(row)}><CheckCircle2 size={16}/> اعتماد عمولة هذا الشخص</button>}
            <button className="secondary-button" disabled={busy} onClick={() => void reverse(row)}>استبعاد العمولة</button>
          </div>
        </div>}
      </article>)}
    </div>}
  </section>;
}
