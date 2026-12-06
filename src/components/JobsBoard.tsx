import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { BriefcaseBusiness, MapPin, Clock3, Send, PlusCircle, RefreshCw, X } from "lucide-react";
import { professionCategories } from "../data/professions";

type Job = {
  id: string;
  employer_id: string;
  title: string;
  description: string;
  city: string;
  district: string | null;
  employment_type: string;
  work_shift: string | null;
  salary_min: number | null;
  salary_max: number | null;
  requirements: string[] | null;
  published_at: string | null;
  organization_name?: string;
  category_id?: string | null;
  category_name?: string | null;
  category_group?: string | null;
  profession_fields?: Record<string, string> | null;
  profession_field_definitions?: [string, string][] | null;
};

type Category = {
  id: string;
  slug: string;
  name_ar: string;
  parent_id: string | null;
  profession_fields: [string, string][];
  sort_order: number;
};

type Props = { session: Session | null; view: "home" | "search" };

const emptyForm = {
  title: "", description: "", city: "", district: "",
  employment_type: "دوام كامل", work_shift: "صباحي",
  salary_min: "", salary_max: "", requirements: "",
  category_id: "", profession_fields: {} as Record<string, string>
};

function salaryText(job: Job) {
  if (job.salary_min == null && job.salary_max == null) return "الراتب حسب الاتفاق";
  const min = job.salary_min == null ? "" : Number(job.salary_min).toLocaleString("ar-YE");
  const max = job.salary_max == null ? "" : Number(job.salary_max).toLocaleString("ar-YE");
  return min && max ? min + " - " + max + " ريال" : (min || max) + " ريال";
}

export default function JobsBoard({ session, view }: Props) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [applied, setApplied] = useState<string[]>([]);
  const [role, setRole] = useState("");
  const [verification, setVerification] = useState("not_submitted");
  const [query, setQuery] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [selected, setSelected] = useState<Job | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!supabase) { setError("الاتصال بقاعدة البيانات غير مهيأ."); return; }
    setBusy(true); setError("");
    try {
      // Load profession categories independently so a public jobs-view error
      // cannot prevent the category picker and profession-specific fields.
      const { data: categoryRows, error: categoryError } = await supabase.from("job_categories")
        .select("id,slug,name_ar,parent_id,profession_fields,sort_order")
        .eq("is_active", true).order("sort_order");
      if (categoryError) throw categoryError;
      setCategories((categoryRows ?? []) as Category[]);

      const { data: jobRows, error: jobsError } = await supabase.from("public_job_listings")
        .select("id,employer_id,title,description,city,district,employment_type,work_shift,salary_min,salary_max,requirements,published_at,organization_name,category_id,category_name,category_group,profession_fields,profession_field_definitions")
        .order("published_at", { ascending: false }).limit(100);
      if (jobsError) {
        setJobs([]);
        setError("تعذر تحميل الوظائف المنشورة، لكن يمكنك استعراض الأقسام وتجهيز إعلانك. تفاصيل الاتصال: " + jobsError.message);
      } else {
        setJobs((jobRows ?? []) as Job[]);
      }
      if (session) {
        const [{ data: profile, error: profileError }, { data: employer, error: employerError }, { data: apps, error: appsError }] = await Promise.all([
          supabase.from("profiles").select("role").eq("id", session.user.id).maybeSingle(),
          supabase.from("employer_profiles").select("verification_status").eq("user_id", session.user.id).maybeSingle(),
          supabase.from("applications").select("job_id").eq("applicant_id", session.user.id)
        ]);
        if (profileError) throw profileError;
        if (employerError) throw employerError;
        if (appsError) throw appsError;
        setRole(profile?.role ?? "");
        setVerification(employer?.verification_status ?? "not_submitted");
        setApplied((apps ?? []).map(item => item.job_id));
      } else { setRole(""); setVerification("not_submitted"); setApplied([]); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر تحميل الوظائف.");
    } finally { setBusy(false); }
  }, [session]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => jobs.filter(job => {
    const haystack = [job.title, job.organization_name, job.city, job.description, job.employment_type, job.category_name, job.category_group].join(" ").toLowerCase();
    return haystack.includes(query.trim().toLowerCase()) && job.city.toLowerCase().includes(cityFilter.trim().toLowerCase());
  }), [jobs, query, cityFilter]);

  const publish = async () => {
    if (!supabase || !session) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (role !== "admin" && (role !== "employer" || verification !== "verified")) throw new Error("نشر الوظائف متاح للمؤسسات الموثقة وحساب مالك المنصة المعتمد فقط.");
      if (!form.category_id) throw new Error("اختر المهنة أو التصنيف الوظيفي أولاً.");
      const chosenProfession = professionCategories.find(item => item.slug === selectedCategory?.slug);
      if (!chosenProfession) throw new Error("تعذر تحميل حقول المهنة المختارة.");
      const missingField = chosenProfession.fields.find(field => field.required && !String(form.profession_fields[field.key] ?? "").trim());
      if (missingField) throw new Error("أكمل الحقل المطلوب للمهنة: " + missingField.label);
      if (form.title.trim().length < 4 || form.description.trim().length < 20 || form.city.trim().length < 2) {
        throw new Error("أكمل المسمى والوصف (20 حرفاً على الأقل) والمدينة.");
      }
      const min = form.salary_min.trim() ? Number(form.salary_min) : null;
      const max = form.salary_max.trim() ? Number(form.salary_max) : null;
      if ((min !== null && (!Number.isFinite(min) || min < 0)) || (max !== null && (!Number.isFinite(max) || max < 0)) || (min !== null && max !== null && min > max)) {
        throw new Error("تحقق من نطاق الراتب.");
      }
      const { error: insertError } = await supabase.from("jobs").insert({
        employer_id: session.user.id,
        category_id: form.category_id || null,
        profession_fields: form.profession_fields,
        title: form.title.trim(),
        description: form.description.trim(),
        city: form.city.trim(),
        district: form.district.trim() || null,
        employment_type: form.employment_type,
        work_shift: form.work_shift,
        salary_min: min,
        salary_max: max,
        requirements: form.requirements.split(/[،,\n]/).map(value => value.trim()).filter(Boolean),
        status: "published",
        published_at: new Date().toISOString()
      });
      if (insertError) throw insertError;
      setForm(emptyForm); setShowForm(false);
      setNotice("تم نشر الوظيفة بنجاح.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر نشر الوظيفة.");
    } finally { setBusy(false); }
  };

  const apply = async (job: Job) => {
    if (!session) { setError("سجّل الدخول أولاً حتى تتمكن من التقديم."); return; }
    if (role !== "job_seeker") { setError("التقديم متاح لحسابات الباحثين عن عمل."); return; }
    if (!supabase || applied.includes(job.id)) return;
    setBusy(true); setError(""); setNotice("");
    const { error: applyError } = await supabase.from("applications").insert({
      job_id: job.id, applicant_id: session.user.id
    });
    if (applyError) {
      setError(applyError.code === "23505" ? "سبق أن تقدمت لهذه الوظيفة." : applyError.message);
    } else {
      setApplied(current => [...current, job.id]);
      setNotice("تم إرسال طلب التقديم بنجاح.");
    }
    setBusy(false);
  };

  const selectedCategory = categories.find(category => category.id === form.category_id);
  const professionFields = professionCategories.find(item => item.slug === selectedCategory?.slug)?.fields ?? [];
  const categoryParents = categories.filter(category => category.parent_id === null);
  const selectedGroup = categoryParents.find(category => category.id === selectedGroupId);
  const groupProfessions = categories.filter(category => category.parent_id === selectedGroupId);

  return <section className="jobs-board">
    <div className="jobs-board-heading">
      <div><span className="section-kicker">{view === "home" ? "فرص حقيقية من قاعدة البيانات" : "ابحث في الوظائف المنشورة"}</span>
        <h2>{view === "home" ? "أحدث فرص العمل" : "الوظائف المتاحة"}</h2></div>
      <button className="text-button" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> تحديث</button>
    </div>

    {(role === "admin" || (role === "employer" && verification === "verified")) && (true ?
      <button className="primary-button jobs-create-button" onClick={() => { setShowCategoryPicker(v => !v); setShowForm(false); setSelectedGroupId(null); setError(""); }}><PlusCircle size={17}/> {showCategoryPicker || showForm ? "إغلاق نشر الوظيفة" : "انشر وظيفة في قسمها"}</button> :
      <p className="profile-hint jobs-verification-hint">{role === "admin" ? "يلزم اعتماد جهة العمل التابعة لمالك المنصة قبل إظهار إعلاناته للعامة." : "حساب المؤسسة غير موثق بعد. بعد اعتماد الإدارة ستتمكن من نشر الوظائف."}</p>)}

    {showCategoryPicker && <div className="job-category-picker">
      <div className="job-form-heading"><div><span className="section-kicker">اختر المجال أولاً</span><h3>{selectedGroup ? selectedGroup.name_ar : "في أي قسم تريد نشر الوظيفة؟"}</h3></div>
        <button className="icon-button" onClick={() => { setShowCategoryPicker(false); setSelectedGroupId(null); }} aria-label="إغلاق"><X size={18}/></button></div>
      {!selectedGroup ? <div className="job-category-grid">{categoryParents.map((category,index) => <button className="job-category-tile" key={category.id} onClick={() => setSelectedGroupId(category.id)}>
        <span className="job-category-icon">{["⚕️","🏗️","🎓","🛠️","💻","🚚","🍽️","🧾","🛍️","🌱"][index % 10]}</span><strong>{category.name_ar}</strong><span>استكشف المهن المتاحة</span><span className="job-category-arrow">←</span>
      </button>)}</div> : <>
        <button className="text-button job-category-back" onClick={() => setSelectedGroupId(null)}>← العودة إلى الأقسام</button>
        <div className="job-profession-grid">{groupProfessions.map(category => <button className="job-profession-tile" key={category.id} onClick={() => {
          setForm(current => ({ ...current, category_id: category.id, profession_fields: {} }));
          setShowCategoryPicker(false); setShowForm(true);
        }}><strong>{category.name_ar}</strong><span>إنشاء إعلان لهذه المهنة ←</span></button>)}</div>
      </>}
    </div>}

    {showForm && <div className="job-publish-form">
      <div className="job-form-heading"><div><span className="section-kicker">القسم المحدد</span><h3>نشر وظيفة: {selectedCategory?.name_ar ?? "وظيفة جديدة"}</h3></div><button className="icon-button" onClick={() => { setShowForm(false); setShowCategoryPicker(true); }} aria-label="تغيير القسم"><X size={18}/></button></div>
      <button className="text-button" onClick={() => { setShowForm(false); setShowCategoryPicker(true); setSelectedGroupId(selectedCategory?.parent_id ?? null); }}>تغيير المهنة</button>
      {professionFields.length > 0 && <div className="profile-form-section"><h4>بيانات خاصة بالمهنة</h4>{professionFields.map(field => <label className="auth-field" key={field.key}><span>{field.label}{field.required ? " *" : " (اختياري)"}</span>{field.options ? <select required={field.required} value={form.profession_fields[field.key] ?? ""} onChange={e => setForm(current => ({ ...current, profession_fields: { ...current.profession_fields, [field.key]: e.target.value } }))}><option value="">اختر {field.label}</option>{field.options.map(option => <option key={option} value={option}>{option}</option>)}</select> : <input required={field.required} type={field.inputType ?? "text"} placeholder={field.placeholder ?? field.label} value={form.profession_fields[field.key] ?? ""} onChange={e => setForm(current => ({ ...current, profession_fields: { ...current.profession_fields, [field.key]: e.target.value } }))} />}</label>)}</div>}
      <label className="auth-field"><span>المسمى الوظيفي</span><input value={form.title} maxLength={160} onChange={e => setForm(s => ({...s, title:e.target.value}))} placeholder="مثلاً: محاسب، معلم رياضيات"/></label>
      <label className="auth-field"><span>وصف الوظيفة والمهام</span><textarea rows={5} value={form.description} onChange={e => setForm(s => ({...s, description:e.target.value}))}/></label>
      <div className="profile-two-columns">
        <label className="auth-field"><span>المدينة</span><input value={form.city} onChange={e => setForm(s => ({...s, city:e.target.value}))} placeholder="صنعاء"/></label>
        <label className="auth-field"><span>المنطقة / الحي (اختياري)</span><input value={form.district} onChange={e => setForm(s => ({...s, district:e.target.value}))}/></label>
      </div>
      <div className="profile-two-columns">
        <label className="auth-field"><span>نوع الدوام</span><select value={form.employment_type} onChange={e => setForm(s => ({...s, employment_type:e.target.value}))}><option>دوام كامل</option><option>دوام جزئي</option><option>عمل يومي</option><option>عمل مؤقت</option><option>عن بُعد</option></select></label>
        <label className="auth-field"><span>الفترة</span><select value={form.work_shift} onChange={e => setForm(s => ({...s, work_shift:e.target.value}))}><option>صباحي</option><option>مسائي</option><option>ليلي</option><option>مرن</option></select></label>
      </div>
      <div className="profile-two-columns">
        <label className="auth-field"><span>أقل راتب (ريال يمني)</span><input type="number" min="0" value={form.salary_min} onChange={e => setForm(s => ({...s, salary_min:e.target.value}))}/></label>
        <label className="auth-field"><span>أعلى راتب (ريال يمني)</span><input type="number" min="0" value={form.salary_max} onChange={e => setForm(s => ({...s, salary_max:e.target.value}))}/></label>
      </div>
      <label className="auth-field"><span>المتطلبات (افصل بينها بفاصلة)</span><textarea rows={3} value={form.requirements} onChange={e => setForm(s => ({...s, requirements:e.target.value}))}/></label>
      <button className="primary-button" disabled={busy} onClick={() => void publish()}>{busy ? "جارٍ النشر..." : "نشر الوظيفة"}</button>
    </div>}

    {view === "search" && <div className="jobs-filters">
      <label className="search-box"><input value={query} onChange={e => setQuery(e.target.value)} placeholder="المسمى الوظيفي أو المؤسسة أو المهارة"/></label>
      <label className="search-box"><MapPin size={17}/><input value={cityFilter} onChange={e => setCityFilter(e.target.value)} placeholder="المدينة"/></label>
    </div>}

    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {busy && jobs.length === 0 ? <div className="empty-state">جارٍ تحميل الوظائف...</div> :
      filtered.slice(0, view === "home" ? 4 : 100).map(job => <article className="job-card" key={job.id}>
        <div className="job-top"><div className="company-mark">{(job.organization_name || "م").slice(0,1)}</div><span className="job-status-label">منشورة</span></div>
        <h3>{job.title}</h3><p className="company">{job.organization_name}</p>
        {job.category_name && <div className="job-meta"><span>{job.category_group ? job.category_group + " · " : ""}{job.category_name}</span></div>}
        <div className="job-meta"><span><MapPin size={14}/>{job.city}{job.district ? "، " + job.district : ""}</span><span><BriefcaseBusiness size={14}/>{job.employment_type}</span></div>
        <div className="job-meta"><span><Clock3 size={14}/>{job.work_shift || "الفترة غير محددة"}</span></div>
        <div className="job-bottom"><span className="salary">{salaryText(job)}</span><button className="text-button" onClick={() => setSelected(job)}>التفاصيل</button></div>
      </article>)}
    {!busy && filtered.length === 0 && <div className="empty-state">{jobs.length === 0 ? "لا توجد وظائف منشورة حالياً. ستظهر الإعلانات بعد نشرها من المؤسسات الموثقة." : "لا توجد نتائج مطابقة للبحث."}</div>}

    {selected && <div className="job-detail-overlay"><section className="job-detail-panel">
      <div className="job-form-heading"><h3>{selected.title}</h3><button className="icon-button" onClick={() => setSelected(null)} aria-label="إغلاق"><X size={18}/></button></div>
      <p className="company">{selected.organization_name}</p>
      {selected.category_name && <p><strong>المهنة:</strong> {selected.category_group ? selected.category_group + " · " : ""}{selected.category_name}</p>}
      {selected.profession_fields && Object.keys(selected.profession_fields).length > 0 && <><h4>تفاصيل المهنة</h4><ul>{Object.entries(selected.profession_fields).filter(([, value]) => Boolean(value)).map(([key, value]) => <li key={key}><strong>{selected.profession_field_definitions?.find(field => field[0] === key)?.[1] ?? key}:</strong> {value}</li>)}</ul></>}
      <p><MapPin size={15}/> {selected.city}{selected.district ? "، " + selected.district : ""}</p>
      <p><BriefcaseBusiness size={15}/> {selected.employment_type} · {selected.work_shift || "الفترة غير محددة"}</p>
      <p><strong>الراتب:</strong> {salaryText(selected)}</p>
      <h4>وصف الوظيفة</h4><p className="job-description">{selected.description}</p>
      {selected.requirements?.length ? <><h4>المتطلبات</h4><ul>{selected.requirements.map((item,index)=><li key={index}>{item}</li>)}</ul></> : null}
      <button className="primary-button" disabled={busy || applied.includes(selected.id) || role === "employer"} onClick={() => void apply(selected)}>
        <Send size={17}/>{applied.includes(selected.id) ? "تم التقديم" : !session ? "سجّل الدخول للتقديم" : role === "employer" ? "التقديم للباحثين فقط" : busy ? "جارٍ الإرسال..." : "تقديم طلب"}
      </button>
    </section></div>}
  </section>;
}
