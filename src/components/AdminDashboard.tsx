import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import { CheckCircle2, FileText, RefreshCw, ShieldCheck, XCircle } from "lucide-react";

type RequestRow = {
  user_id: string;
  organization_name: string;
  organization_type: string | null;
  description: string | null;
  identity_document_path: string | null;
  work_card_path: string | null;
  commercial_register_path: string | null;
  submitted_at: string | null;
  profiles: { display_name: string; city: string | null; email: string | null; phone_number: string | null } | null;
};

export default function AdminDashboard() {
  const [allowed, setAllowed] = useState(false);
  const [checked, setChecked] = useState(false);
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [selected, setSelected] = useState<RequestRow | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [links, setLinks] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!supabase) return;
    setBusy(true); setError("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const { data: me, error: meError } = await supabase.from("profiles").select("role").eq("id", userData.user.id).single();
      if (meError) throw meError;
      const isAdmin = me.role === "admin";
      setAllowed(isAdmin); setChecked(true);
      if (!isAdmin) return;
      const { data, error: listError } = await supabase.from("employer_profiles")
        .select("user_id, organization_name, organization_type, description, identity_document_path, work_card_path, commercial_register_path, submitted_at, profiles!employer_profiles_user_id_fkey(display_name, city, email, phone_number)")
        .eq("verification_status", "pending").order("submitted_at", { ascending: true });
      if (listError) throw listError;
      setRows((data ?? []) as unknown as RequestRow[]);
    } catch (cause) {
      setError(toArabicError(cause, "تعذر تحميل طلبات التوثيق."));
      setChecked(true);
    } finally { setBusy(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openDocument = async (path: string | null, label: string) => {
    if (!supabase || !path) return;
    const { data, error: linkError } = await supabase.storage.from("employer-verification").createSignedUrl(path, 300);
    if (linkError) { setError("تعذر فتح " + label + ": " + toArabicError(linkError, "تعذر الوصول إلى المستند.")); return; }
    setLinks(current => ({ ...current, [label]: data.signedUrl }));
  };

  const review = async (decision: "verified" | "rejected") => {
    if (!supabase || !selected) return;
    if (decision === "rejected" && note.trim().length < 3) { setError("اكتب سبب الرفض أو النواقص بوضوح."); return; }
    setBusy(true); setError(""); setNotice("");
    const { error: reviewError } = await supabase.rpc("review_employer_verification", {
      p_user_id: selected.user_id, p_decision: decision, p_note: note.trim() || null
    });
    if (reviewError) setError(toArabicError(reviewError, "تعذر حفظ قرار المراجعة."));
    else { setNotice(decision === "verified" ? "تم اعتماد المؤسسة وإشعار صاحبها." : "تم رفض الطلب وإشعار صاحبه بالملاحظة."); setSelected(null); setNote(""); await load(); }
    setBusy(false);
  };

  if (!checked) return <section className="admin-panel"><p>جارٍ التحقق من صلاحية الحساب...</p></section>;
  if (!allowed) return null;

  return <section className="admin-panel">
    <div className="admin-heading"><div><span className="section-kicker">إدارة المنصة</span><h3><ShieldCheck size={21}/> طلبات توثيق المؤسسات</h3></div>
      <button className="text-button" onClick={() => void load()} disabled={busy}><RefreshCw size={16}/> تحديث</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    <div className="admin-count">طلبات قيد المراجعة: <strong>{rows.length}</strong></div>
    {rows.length === 0 ? <div className="empty-state">لا توجد طلبات توثيق معلّقة حالياً.</div> : rows.map(row => <button className="verification-row" key={row.user_id} onClick={() => { setSelected(row); setLinks({}); setNote(""); }}>
      <strong>المؤسسة: {row.organization_name}</strong><span>المسؤول: {row.profiles?.display_name || "بدون اسم"}</span><span>البريد الإلكتروني: {row.profiles?.email || "غير مسجل"}</span><small>{row.submitted_at ? new Date(row.submitted_at).toLocaleString("ar-YE") : "وقت الإرسال غير متوفر"}</small>
    </button>)}
    {selected && <div className="verification-detail">
      <h4>{selected.organization_name}</h4>
      <p>المسؤول: {selected.profiles?.display_name || "—"}</p>
      <p>نوع النشاط: {selected.organization_type || "—"}</p><p>المدينة: {selected.profiles?.city || "—"}</p>
      <p>البريد: {selected.profiles?.email || "—"} | الهاتف: {selected.profiles?.phone_number || "—"}</p>
      <p>{selected.description || "لا توجد نبذة."}</p>
      <div className="verification-docs">
        {([[selected.identity_document_path, "وثيقة الهوية"], [selected.work_card_path, "بطاقة العمل"], [selected.commercial_register_path, "السجل التجاري (اختياري)"]] as [string | null, string][]).map(([path, label]) =>
          <div key={label}><button className="text-button" disabled={!path} onClick={() => void openDocument(path, label)}><FileText size={16}/>{label}</button>
            {links[label] && <a href={links[label]} target="_blank" rel="noreferrer">فتح الملف</a>}</div>
        )}
      </div>
      <label className="auth-field"><span>ملاحظة المراجعة (إلزامية عند الرفض)</span><textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="سبب الرفض أو المستند الناقص"/></label>
      <div className="admin-actions"><button className="primary-button" disabled={busy} onClick={() => void review("verified")}><CheckCircle2 size={17}/> اعتماد المؤسسة</button>
        <button className="secondary-button" disabled={busy} onClick={() => void review("rejected")}><XCircle size={17}/> رفض</button></div>
    </div>}
  </section>;
}
