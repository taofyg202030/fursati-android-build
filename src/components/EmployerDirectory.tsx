import { useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Building2, MapPin, MessageCircle, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type Employer = {
  employer_id: string;
  organization_name: string;
  organization_type: string | null;
  description: string | null;
  city: string | null;
  avatar_url: string | null;
};

export default function EmployerDirectory({
  session,
  onRequireAuth,
  initialEmployerId = ""
}: {
  session: Session | null;
  onRequireAuth: () => void;
  onOpenChat: (conversationId: string) => void;
  initialEmployerId?: string;
}) {
  const [employers, setEmployers] = useState<Employer[]>([]);
  const [role, setRole] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Employer | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    if (!supabase) { setError("الاتصال بقاعدة البيانات غير مهيأ."); setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const { data, error: directoryError } = await supabase.rpc("get_verified_employer_directory_with_avatar");
      if (directoryError) throw directoryError;
      setEmployers((data ?? []) as Employer[]);
      if (session) {
        const { data: profile, error: profileError } = await supabase
          .from("profiles").select("role").eq("id", session.user.id).maybeSingle();
        if (profileError) throw profileError;
        setRole(profile?.role ?? "");
      } else {
        setRole("");
      }
    } catch (cause) {
      setError(toArabicError(cause, "تعذر تحميل دليل المؤسسات الموثقة."));
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, [session?.user.id]);

  useEffect(() => {
    if (initialEmployerId && employers.length) {
      const match = employers.find(item => item.employer_id === initialEmployerId);
      if (match) setSelected(match);
    }
  }, [initialEmployerId, employers]);

  const filtered = useMemo(() => employers.filter(item =>
    [item.organization_name, item.organization_type, item.city, item.description]
      .join(" ").toLocaleLowerCase("ar").includes(query.trim().toLocaleLowerCase("ar"))
  ), [employers, query]);

  const contact = async (employer: Employer) => {
    if (!session) { onRequireAuth(); return; }
    if (role !== "job_seeker") {
      setError("إرسال طلب التواصل من دليل المؤسسات متاح لحساب الباحث عن عمل فقط.");
      return;
    }
    if (!supabase) {
      setError("الاتصال بقاعدة البيانات غير مهيأ. تحقق من إعدادات الاتصال.");
      return;
    }
    setSelected(employer);
    setBusy(true); setError(""); setNotice("");
    try {
      const { data: unlockId, error: requestError } = await supabase.rpc(
        "request_directory_employer_contact",
        { p_employer_id: employer.employer_id }
      );
      if (requestError) throw requestError;
      if (!unlockId) throw new Error("لم يتم إنشاء طلب التواصل.");

      const { error: approvalError } = await supabase.rpc(
        "approve_contact_unlock",
        { p_unlock_id: unlockId }
      );
      if (approvalError) throw approvalError;

      setNotice("تم إرسال طلب التواصل إلى المؤسسة. تُفتح المحادثة تلقائياً بعد تأكيد سداد 400 ريال: 200 ريال من كل طرف أو 400 ريال من طرف واحد. راجع تبويب الطلبات لمتابعة حالة الدفع.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إرسال طلب التواصل المدفوع."));
    } finally {
      setBusy(false);
    }
  };

  return <section className="employer-directory">
    <div className="jobs-board-heading">
      <div><span className="section-kicker">تواصل مدفوع مع المؤسسات الموثقة</span><h2>دليل المؤسسات الموثقة</h2></div>
      <button className="text-button" onClick={() => void load()} disabled={loading || busy}><RefreshCw size={15}/> تحديث</button>
    </div>
    <p className="profile-hint">أرسل طلب تواصل إلى المؤسسة الموثقة. تُفتح المحادثة تلقائياً بعد تأكيد سداد 400 ريال: 200 ريال لكل طرف أو 400 ريال يدفعها طرف واحد. لا تُعرض بيانات الهاتف أو البريد قبل اكتمال الدفع.</p>
    <label className="employer-directory-search"><Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث بنوع المؤسسة أو المدينة"/></label>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {loading ? <div className="empty-state">جارٍ تحميل المؤسسات الموثقة...</div> :
      filtered.length ? <div className="employer-directory-grid">{filtered.map(employer =>
        <article className="employer-directory-card" key={employer.employer_id}>
          <button type="button" className="employer-directory-main" onClick={() => setSelected(employer)}>
            <span className="employer-directory-avatar">
              {employer.avatar_url ? (
                <img src={employer.avatar_url} alt={employer.organization_name} loading="lazy"/>
              ) : (
                <Building2 size={24}/>
              )}
            </span>
            <span className="employer-directory-copy">
              <strong>{employer.organization_name}</strong>
              <small><ShieldCheck size={13}/> مؤسسة موثقة</small>
              {employer.organization_type && <span>{employer.organization_type}</span>}
              {employer.city && <span><MapPin size={13}/> {employer.city}</span>}
            </span>
          </button>
          <button type="button" className="primary-button employer-directory-contact" disabled={busy}
            onClick={() => void contact(employer)}><MessageCircle size={16}/> طلب تواصل مدفوع</button>
        </article>
      )}</div> : <div className="empty-state">لا توجد مؤسسات موثقة مطابقة حالياً.</div>}
    {selected && <div className="job-detail-overlay">
      <section className="job-detail-panel employer-profile-panel">
        <div className="job-form-heading"><h3>{selected.organization_name}</h3><button className="icon-button" onClick={() => setSelected(null)} aria-label="إغلاق"><X size={18}/></button></div>
        <p className="employer-verified-line"><ShieldCheck size={16}/> مؤسسة موثقة</p>
        {selected.organization_type && <p><strong>نوع المؤسسة:</strong> {selected.organization_type}</p>}
        {selected.city && <p><MapPin size={15}/> {selected.city}</p>}
        {selected.description && <p className="employer-description">{selected.description}</p>}
        <button className="primary-button" disabled={busy} onClick={() => void contact(selected)}><MessageCircle size={17}/> طلب تواصل مدفوع</button>
      </section>
    </div>}

  </section>;
}
