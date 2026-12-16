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
};

export default function EmployerDirectory({
  session,
  onRequireAuth,
  onOpenChat,
  initialEmployerId = ""
}: {
  session: Session | null;
  onRequireAuth: () => void;
  onOpenChat: (conversationId: string) => void;
  initialEmployerId?: string;
}) {
  const [employers, setEmployers] = useState<Employer[]>([]);
  const [profileName, setProfileName] = useState("");
  const [role, setRole] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Employer | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [showNamePrompt, setShowNamePrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    if (!supabase) { setError("الاتصال بقاعدة البيانات غير مهيأ."); setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const { data, error: directoryError } = await supabase.rpc("get_verified_employer_directory");
      if (directoryError) throw directoryError;
      setEmployers((data ?? []) as Employer[]);
      if (session) {
        const { data: profile, error: profileError } = await supabase
          .from("profiles").select("display_name,role").eq("id", session.user.id).maybeSingle();
        if (profileError) throw profileError;
        setProfileName(profile?.display_name ?? "");
        setNameDraft(profile?.display_name ?? "");
        setRole(profile?.role ?? "");
      } else {
        setProfileName(""); setNameDraft(""); setRole("");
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
    [item.organization_name, item.organization_type, item.description, item.city]
      .join(" ").toLocaleLowerCase("ar").includes(query.trim().toLocaleLowerCase("ar"))
  ), [employers, query]);

  const startChat = async (employer: Employer, nameToSave?: string) => {
    if (!supabase || !session) { onRequireAuth(); return; }
    const finalName = (nameToSave ?? profileName).trim();
    if (finalName.length < 2) {
      setSelected(employer);
      setNameDraft(finalName);
      setShowNamePrompt(true);
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      if (nameToSave !== undefined || finalName !== profileName.trim()) {
        const { error: saveError } = await supabase.from("profiles")
          .update({ display_name: finalName, updated_at: new Date().toISOString() })
          .eq("id", session.user.id);
        if (saveError) throw saveError;
        setProfileName(finalName);
        setNameDraft(finalName);
      }
      const { data: conversationId, error: contactError } = await supabase.rpc(
        "request_free_employer_contact", { p_employer_id: employer.employer_id }
      );
      if (contactError) throw contactError;
      if (!conversationId) throw new Error("لم يتم إنشاء المحادثة. حاول مرة أخرى.");
      setShowNamePrompt(false);
      setNotice("تم فتح المحادثة مجاناً وإرسال إشعار إلى المؤسسة.");
      onOpenChat(String(conversationId));
    } catch (cause) {
      setError(toArabicError(cause, "تعذر فتح المحادثة مع المؤسسة."));
    } finally { setBusy(false); }
  };

  const contact = (employer: Employer) => {
    if (!session) { onRequireAuth(); return; }
    if (role !== "job_seeker") {
      setError("التواصل المباشر مع المؤسسات متاح لحساب الباحث عن عمل.");
      return;
    }
    setSelected(employer);
    if (profileName.trim().length < 2) {
      setNameDraft("");
      setShowNamePrompt(true);
      setError("لن تفتح الدردشة حتى تسجّل اسمك.");
      return;
    }
    void startChat(employer);
  };

  return <section className="employer-directory">
    <div className="jobs-board-heading">
      <div><span className="section-kicker">تواصل مباشر ومجاني</span><h2>دليل المؤسسات الموثقة</h2></div>
      <button className="text-button" onClick={() => void load()} disabled={loading || busy}><RefreshCw size={15}/> تحديث</button>
    </div>
    <p className="profile-hint">تواصل مع أصحاب المؤسسات حتى إن لم ينشروا وظائف أو طلبات موظفين. لا تُعرض بيانات الهاتف أو البريد هنا.</p>
    <label className="employer-directory-search"><Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث باسم المؤسسة أو نوعها أو المدينة"/></label>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {loading ? <div className="empty-state">جارٍ تحميل المؤسسات الموثقة...</div> :
      filtered.length ? <div className="employer-directory-grid">{filtered.map(employer =>
        <article className="employer-directory-card" key={employer.employer_id}>
          <button type="button" className="employer-directory-main" onClick={() => setSelected(employer)}>
            <span className="employer-directory-avatar"><Building2 size={24}/></span>
            <span className="employer-directory-copy">
              <strong>{employer.organization_name}</strong>
              <small><ShieldCheck size={13}/> مؤسسة موثقة</small>
              {employer.organization_type && <span>{employer.organization_type}</span>}
              {employer.city && <span><MapPin size={13}/> {employer.city}</span>}
            </span>
          </button>
          <button type="button" className="primary-button employer-directory-contact" disabled={busy}
            onClick={() => contact(employer)}><MessageCircle size={16}/> مراسلة المنشأة مجاناً</button>
        </article>
      )}</div> : <div className="empty-state">لا توجد مؤسسات موثقة مطابقة حالياً.</div>}
    {selected && !showNamePrompt && <div className="job-detail-overlay">
      <section className="job-detail-panel employer-profile-panel">
        <div className="job-form-heading"><h3>{selected.organization_name}</h3><button className="icon-button" onClick={() => setSelected(null)} aria-label="إغلاق"><X size={18}/></button></div>
        <p className="employer-verified-line"><ShieldCheck size={16}/> مؤسسة موثقة من إدارة المنصة</p>
        {selected.organization_type && <p><strong>نوع المؤسسة:</strong> {selected.organization_type}</p>}
        {selected.city && <p><MapPin size={15}/> {selected.city}</p>}
        {selected.description && <><h4>نبذة عن المؤسسة</h4><p className="job-description">{selected.description}</p></>}
        <button className="primary-button" disabled={busy} onClick={() => contact(selected)}><MessageCircle size={17}/> مراسلة المنشأة مجاناً</button>
      </section>
    </div>}
    {showNamePrompt && selected && <div className="job-detail-overlay">
      <section className="job-detail-panel employer-name-prompt" role="dialog" aria-modal="true" aria-labelledby="employer-name-title">
        <div className="job-form-heading"><h3 id="employer-name-title">تسجيل الاسم قبل فتح الدردشة</h3><button className="icon-button" onClick={() => setShowNamePrompt(false)} aria-label="إغلاق"><X size={18}/></button></div>
        <p className="profile-hint">لن تفتح الدردشة حتى تسجّل اسمك. سيظهر الاسم الذي تدخله للطرف الآخر في عنوان المحادثة.</p>
        <label className="auth-field"><span>اسمك الذي سيظهر في الدردشة</span><input autoFocus value={nameDraft} maxLength={100} onChange={event => setNameDraft(event.target.value)} placeholder="اكتب اسمك الحقيقي"/></label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy || nameDraft.trim().length < 2}
          onClick={() => void startChat(selected, nameDraft)}>{busy ? "جارٍ حفظ الاسم وفتح الدردشة..." : "حفظ الاسم وفتح الدردشة"}</button>
      </section>
    </div>}
  </section>;
}
