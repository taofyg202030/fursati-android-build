import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import { BriefcaseBusiness, MapPin, Clock3, Send, PlusCircle, RefreshCw, X, Pencil, Users, Megaphone, Lock, Share2 } from "lucide-react";
import { professionCategories } from "../data/professions";
import { readPublicCache, writePublicCache } from "../lib/offlineCache";

function readableError(cause: unknown, fallback: string) { return toArabicError(cause, fallback); }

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
  is_promoted?: boolean;
  promoted_at?: string | null;
  promoted_until?: string | null;
};

type Category = {
  id: string;
  slug: string;
  name_ar: string;
  parent_id: string | null;
  profession_fields: [string, string][];
  sort_order: number;
};

type Props = { session: Session | null; view: "home" | "search"; initialQuery?: string; initialJobId?: string; selectedProfessionName?: string; onRequireAuth?: () => void };

type PublishCheckout = {
  id: string; amount_yer: number; purpose: string; receipt_status: string;
  payment_code: string | null; pay_url: string | null; expires_at: string | null;
  receipt_number?: string | null;
  wallet_name?: string | null;
  wallet_account_number?: string | null;
  wallet_provider_name?: string | null;
};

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

export default function JobsBoard({ session, view, initialQuery = "", initialJobId = "", selectedProfessionName = "", onRequireAuth }: Props) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [draftJobs, setDraftJobs] = useState<{ id: string; title: string }[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [applied, setApplied] = useState<string[]>([]);
  const [role, setRole] = useState("");
  const [verification, setVerification] = useState("not_submitted");
  const [query, setQuery] = useState(initialQuery);
  const [cityFilter, setCityFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [employmentFilter, setEmploymentFilter] = useState("");
  const [educationFilter, setEducationFilter] = useState("");
  const [experienceFilter, setExperienceFilter] = useState("");
  const [selected, setSelected] = useState<Job | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingJobId, setEditingJobId] = useState<string | null>(null);
  const [candidateRows, setCandidateRows] = useState<{id:string;applicant_id:string;status:string;created_at:string}[]>([]);
  const [showCandidates, setShowCandidates] = useState(false);
  const [candidateJob, setCandidateJob] = useState<Job | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingJobId, setPendingJobId] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<PublishCheckout | null>(null);
  const [reference, setReference] = useState("");
  const [showAuthPrompt, setShowAuthPrompt] = useState(false);

  const load = useCallback(async () => {
    setBusy(true); setError("");
    try {
      if (!supabase) {
        const [cachedJobs, cachedCategories] = await Promise.all([
          readPublicCache<Job[]>("public-jobs-v1"),
          readPublicCache<Category[]>("active-categories-v1")
        ]);
        if (cachedJobs) setJobs(cachedJobs);
        if (cachedCategories) setCategories(cachedCategories);
        setRole(""); setVerification("not_submitted"); setApplied([]); setDraftJobs([]);
        setError(cachedJobs || cachedCategories ? "أنت غير متصل. تعرض البيانات العامة المحفوظة سابقاً؛ التقديم والدفع وتحديث الحساب غير متاح دون إنترنت." : "لا يوجد اتصال ولا توجد بيانات عامة محفوظة على هذا الجهاز.");
        return;
      }
      const [jobsResult, categoriesResult] = await Promise.all([
        supabase.from("public_job_listings")
          .select("id,employer_id,title,description,city,district,employment_type,work_shift,salary_min,salary_max,requirements,published_at,organization_name,category_id,category_name,category_group,profession_fields,profession_field_definitions,is_promoted,promoted_at,promoted_until")
          .order("published_at", { ascending: false }).limit(100),
        supabase.from("job_categories")
          .select("id,slug,name_ar,parent_id,profession_fields,sort_order")
          .eq("is_active", true).order("sort_order")
      ]);
      const { data: jobRows, error: jobsError } = jobsResult;
      const { data: categoryRows, error: categoryError } = categoriesResult;
      if (jobsError) {
        const cached = await readPublicCache<Job[]>("public-jobs-v1");
        if (!cached) throw jobsError;
        setJobs(cached);
        setNotice("تعذر تحديث الوظائف؛ نعرض آخر نسخة عامة محفوظة.");
      } else {
        const freshJobs = (jobRows ?? []) as Job[];
        setJobs(freshJobs);
        void writePublicCache("public-jobs-v1", freshJobs);
      }
      if (categoryError) {
        const cached = await readPublicCache<Category[]>("active-categories-v1");
        if (!cached) throw categoryError;
        setCategories(cached);
      } else {
        const freshCategories = (categoryRows ?? []) as Category[];
        setCategories(freshCategories);
        void writePublicCache("active-categories-v1", freshCategories);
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
        setRole(profile?.role === "admin" ? "job_seeker" : profile?.role ?? "");
        setVerification(employer?.verification_status ?? "not_submitted");
        setApplied((apps ?? []).map(item => item.job_id));
        if (profile?.role === "employer") {
          const { data: drafts, error: draftsError } = await supabase.from("jobs")
            .select("id,title").eq("employer_id", session.user.id).eq("status", "draft")
            .order("created_at", { ascending: false }).limit(20);
          if (draftsError) throw draftsError;
          setDraftJobs(drafts ?? []);
        } else {
          setDraftJobs([]);
        }
      } else { setRole(""); setVerification("not_submitted"); setApplied([]); setDraftJobs([]); }
    } catch (cause) {
      setError(readableError(cause, "تعذر تحميل الوظائف."));
    } finally { setBusy(false); }
  }, [session]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => { if (initialJobId && jobs.length) { const match = jobs.find(job => job.id === initialJobId); if (match) setSelected(match); } }, [initialJobId, jobs]);

  useEffect(() => {
    if (!selectedProfessionName || !categories.length || role !== "employer" || verification !== "verified") return;
    const match = categories.find(category => category.parent_id !== null && category.name_ar === selectedProfessionName);
    if (!match) return;
    setForm(current => ({ ...current, category_id: match.id, title: current.title || selectedProfessionName }));
    setShowForm(true);
    setError("");
  }, [selectedProfessionName, categories, role, verification]);


  useEffect(() => {
    if (!checkout?.id || checkout.receipt_status === "verified" || checkout.receipt_status === "failed" || !supabase || !session) return;
    const client = supabase;
    let active = true;
    let checking = false;
    const checkStatus = async () => {
      if (!active || checking) return;
      checking = true;
      try {
        const { data, error: statusError } = await client.functions.invoke("esaalat-payment-status", {
          body: { payment_id: checkout.id, payment_code: checkout.payment_code ?? undefined }
        });
        if (!active || statusError || !data?.payment) return;
        const payment = data.payment;
        if (payment.status === "verified") {
          setCheckout(current => current ? { ...current, receipt_status: "verified", receipt_number: payment.receipt_number } : current);
          if (checkout.purpose === "job_promote") {
            window.dispatchEvent(new Event("fursati-promoted-job-updated"));
            setNotice(payment.receipt_number ? `تم تأكيد رسوم الترويج وإصدار الإيصال رقم ${payment.receipt_number}. ظهر إعلانك للمشتركين لمدة 7 أيام كاملة.` : "تم تأكيد رسوم الترويج وظهر إعلانك للمشتركين لمدة 7 أيام كاملة.");
          } else {
            setPendingJobId(null); setShowForm(false); setForm(emptyForm);
            setNotice(payment.receipt_number ? `تم تأكيد رسوم النشر وإصدار الإيصال رقم ${payment.receipt_number}. أصبح الإعلان منشوراً.` : "تم تأكيد رسوم النشر وأصبح الإعلان منشوراً.");
          }
          await load();
        } else if (payment.status === "under_review") {
          setCheckout(current => current && current.receipt_status === "pending" ? { ...current, receipt_status: "under_review" } : current);
        } else if (payment.status === "failed") {
          setCheckout(current => current ? { ...current, receipt_status: "failed" } : current);
          setError(checkout.purpose === "job_promote" ? "تعذر تأكيد رسوم الترويج. راجع سجل الدفع قبل المحاولة مجدداً." : "تعذر تأكيد رسوم النشر. راجع سجل الدفع قبل المحاولة مجدداً.");
        }
      } finally {
        checking = false;
      }
    };
    void checkStatus();
    const timer = window.setInterval(() => { void checkStatus(); }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [checkout, session, load]);


  const filtered = useMemo(() => jobs.filter(job => {
    const haystack = [job.title, job.organization_name, job.city, job.description, job.employment_type, job.category_name, job.category_group].join(" ").toLowerCase();
    return haystack.includes(query.trim().toLowerCase()) && job.city.toLowerCase().includes(cityFilter.trim().toLowerCase()) && (!categoryFilter || job.category_name === categoryFilter) && (!employmentFilter || job.employment_type === employmentFilter) && (!educationFilter || job.profession_fields?.education_required === educationFilter) && (!experienceFilter || job.profession_fields?.experience_years_required === experienceFilter);
  }), [jobs, query, cityFilter, categoryFilter, employmentFilter, educationFilter, experienceFilter]);

  const startPublicationCheckout = async (jobId: string) => {
    if (!supabase) return;
    const { data, error: invokeError } = await supabase.functions.invoke("esaalat-create-intent", {
      body: { purpose: "job_publish", job_id: jobId }
    });
    if (invokeError) throw invokeError;
    if (!data?.payment) throw new Error(data?.error || "تم حفظ الإعلان كمسودة، لكن تعذر إنشاء طلب الدفع. يمكنك استكمال الدفع لاحقاً.");
    if (data.payment.pay_url) { window.location.assign(data.payment.pay_url); return; }
    setCheckout(data.payment as PublishCheckout);
    setReference("");
    setNotice("لن يُنشر الإعلان قبل تأكيد رسوم النشر البالغة 200 ريال يمني من إيصالات.");
  };

  const retryPublicationCheckout = async (draftId?: string) => {
    const targetJobId = draftId ?? pendingJobId;
    if (!targetJobId) return;
    setPendingJobId(targetJobId);
    setCheckout(null);
    setBusy(true); setError(""); setNotice("");
    try { await startPublicationCheckout(targetJobId); }
    catch (cause) { setError(toArabicError(cause, "تعذر استكمال طلب الدفع.")); }
    finally { setBusy(false); }
  };

  const submitPublicationReference = async () => {
    if (!supabase || !checkout) return;
    if (!reference.trim()) { setError("أدخل مرجع التحويل أولاً."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("esaalat-submit-reference", {
        body: { payment_id: checkout.id, reference: reference.trim() }
      });
      if (invokeError) throw invokeError;
      if (!data?.received) throw new Error(data?.error || "تعذر إرسال مرجع التحويل.");
      setCheckout(current => current ? { ...current, receipt_status: "under_review" } : current);
      setNotice(checkout.purpose === "job_promote" ? "تم إرسال مرجع الترويج إلى إيصالات. لن يظهر إعلانك للمشتركين لمدة 7 أيام إلا بعد تأكيد الدفع الموثق." : "تم إرسال المرجع إلى إيصالات. سيبقى الإعلان مسودة حتى يصل تأكيد الدفع الموثق.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إرسال مرجع التحويل."));
    } finally { setBusy(false); }
  };

  const startPromotionCheckout = async (jobId: string) => {
    if (!supabase) return;
    const { data, error: invokeError } = await supabase.functions.invoke("esaalat-create-intent", { body: { purpose: "job_promote", job_id: jobId } });
    if (invokeError) throw invokeError;
    if (!data?.payment) throw new Error(data?.error || "تعذر إنشاء طلب دفع الترويج.");
    setCheckout(data.payment as PublishCheckout);
    setReference("");
    setNotice("لن يظهر الإعلان للمشتركين في شريط الترويج إلا بعد تأكيد دفع 200 ريال من إيصالات، ويستمر الترويج 7 أيام كاملة.");
  };

  const promoteJob = async (job: Job) => {
    if (!session || !supabase) { onRequireAuth?.(); setError("سجّل الدخول بحساب المؤسسة للمتابعة."); return; }
    if (job.employer_id !== session.user.id) return;
    setBusy(true); setError(""); setNotice(""); setCheckout(null);
    try { await startPromotionCheckout(job.id); }
    catch (cause) { setError(toArabicError(cause, "تعذر إنشاء طلب الترويج.")); }
    finally { setBusy(false); }
  };

  const editJob = (job: Job) => {
    if (!session || job.employer_id !== session.user.id) return;
    setForm({ title: job.title, description: job.description, city: job.city, district: job.district ?? "", employment_type: job.employment_type, work_shift: job.work_shift ?? "صباحي", salary_min: job.salary_min == null ? "" : String(job.salary_min), salary_max: job.salary_max == null ? "" : String(job.salary_max), requirements: (job.requirements ?? []).join("، "), category_id: job.category_id ?? "", profession_fields: job.profession_fields ?? {} });
    setEditingJobId(job.id); setShowForm(true); setSelected(null); setError("");
  };

  const loadCandidates = async (job: Job) => {
    if (!supabase || !session || job.employer_id !== session.user.id) return;
    setBusy(true); setError("");
    try {
      const { data, error: candidatesError } = await supabase.from("applications").select("id,applicant_id,status,created_at").eq("job_id", job.id).order("created_at", { ascending: false });
      if (candidatesError) throw candidatesError;
      setCandidateRows(data ?? []); setCandidateJob(job); setShowCandidates(true);
    } catch (cause) { setError(toArabicError(cause, "تعذر تحميل المرشحين.")); }
    finally { setBusy(false); }
  };

  const requestEmployerContactForAppliedJob = async (job: Job, payForBoth: boolean) => {
    if (!supabase || !session || role !== "job_seeker") return;
    setBusy(true); setError(""); setNotice(""); setCheckout(null);
    try {
      const { data: application, error: applicationError } = await supabase.from("applications")
        .select("id,status").eq("job_id", job.id).eq("applicant_id", session.user.id).maybeSingle();
      if (applicationError) throw applicationError;
      if (!application || application.status !== "accepted") throw new Error("يجب أن تقبل المؤسسة طلب تقديمك أولاً قبل طلب فتح المحادثة.");
      const { data: unlockId, error: requestError } = await supabase.rpc("request_job_application_contact", { p_application_id: application.id });
      if (requestError) throw requestError;
      if (!unlockId) throw new Error("لم يتم إنشاء طلب فتح المحادثة.");
      const { error: approveError } = await supabase.rpc("approve_contact_unlock", { p_unlock_id: unlockId });
      if (approveError) throw approveError;
      const { data: unlock, error: unlockError } = await supabase.from("contact_unlocks")
        .select("requester_paid,target_paid").eq("id", unlockId).single();
      if (unlockError) throw unlockError;
      if (unlock.requester_paid) {
        setNotice("حصتك مسددة سابقاً. ننتظر موافقة المؤسسة وسداد حصتها إن لم تكن مدفوعة.");
      } else {
        if (payForBoth && unlock.target_paid) {
          throw new Error("المؤسسة سددت حصتها بالفعل؛ المتبقي عليك 200 ريال فقط. لا يمكن دفع 400 ريال بعد سداد أحد الطرفين.");
        }
        const expectedAmount = payForBoth ? 400 : 200;
        const { data, error: paymentError } = await supabase.functions.invoke("esaalat-create-intent", {
          body: { purpose: "contact_unlock", contact_unlock_id: unlockId, pay_for_both: payForBoth }
        });
        if (paymentError) throw paymentError;
        if (!data?.payment) throw new Error(data?.error || "تعذر تجهيز رسوم فتح المحادثة.");
        if (Number(data.payment.amount_yer) !== expectedAmount) {
          throw new Error(`أعاد خادم الدفع طلباً بقيمة ${data.payment.amount_yer} ريال بدلاً من ${expectedAmount} ريال. لم يتم اعتماد المبلغ المطلوب؛ راجع سجل الدفع ولا تدفع مرة أخرى.`);
        }
        setCheckout(data.payment as PublishCheckout);
        setReference("");
        setNotice(expectedAmount === 400 ? "تم تجهيز طلب دفع 400 ريال عن الطرفين. لن تُفتح المحادثة حتى تأكيد الدفع الموثق." : "تم تجهيز دفع حصتك 200 ريال. سيصل إشعار للطرف الآخر للموافقة وسداد حصته.");
      }
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إنشاء طلب فتح المحادثة."));
    } finally { setBusy(false); }
  };

  const requestCandidateContact = async (applicationId: string, payForBoth: boolean) => {
    if (!supabase || !session || !candidateJob || candidateJob.employer_id !== session.user.id) return;
    setBusy(true); setError(""); setNotice(""); setCheckout(null);
    try {
      const { data: unlockId, error: requestError } = await supabase.rpc("request_job_application_contact", { p_application_id: applicationId });
      if (requestError) throw requestError;
      if (!unlockId) throw new Error("لم يتم إنشاء طلب فتح المحادثة.");
      const { error: approveError } = await supabase.rpc("approve_contact_unlock", { p_unlock_id: unlockId });
      if (approveError) throw approveError;
      const { data: unlock, error: unlockError } = await supabase.from("contact_unlocks")
        .select("requester_paid,target_paid").eq("id", unlockId).single();
      if (unlockError) throw unlockError;
      if (unlock.requester_paid) {
        setNotice("تم سداد حصتك سابقاً. ننتظر موافقة الباحث وسداد حصته إن لم تكن مدفوعة.");
      } else {
        if (payForBoth && unlock.target_paid) {
          throw new Error("الباحث سدد حصته بالفعل؛ المتبقي على المؤسسة 200 ريال فقط. لا يمكن دفع 400 ريال بعد سداد أحد الطرفين.");
        }
        const expectedAmount = payForBoth ? 400 : 200;
        const { data, error: paymentError } = await supabase.functions.invoke("esaalat-create-intent", {
          body: { purpose: "contact_unlock", contact_unlock_id: unlockId, pay_for_both: payForBoth }
        });
        if (paymentError) throw paymentError;
        if (!data?.payment) throw new Error(data?.error || "تعذر تجهيز رسوم فتح المحادثة.");
        if (Number(data.payment.amount_yer) !== expectedAmount) {
          throw new Error(`أعاد خادم الدفع طلباً بقيمة ${data.payment.amount_yer} ريال بدلاً من ${expectedAmount} ريال. لم يتم اعتماد المبلغ المطلوب؛ راجع سجل الدفع ولا تدفع مرة أخرى.`);
        }
        setCheckout(data.payment as PublishCheckout);
        setReference("");
        setNotice(expectedAmount === 400
          ? "تم تجهيز طلب دفع 400 ريال عن الطرفين. لن تُفتح المحادثة حتى تأكيد الدفع الموثق."
          : "تم تجهيز دفع حصة المؤسسة 200 ريال. سيصل إشعار للباحث للموافقة ودفع حصته.");
      }
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إنشاء طلب فتح المحادثة."));
    } finally { setBusy(false); }
  };

  const updateCandidateStatus = async (applicationId: string, status: "reviewing" | "shortlisted" | "accepted" | "rejected") => {
    if (!supabase || !session || !candidateJob || candidateJob.employer_id !== session.user.id) return;
    setBusy(true); setError(""); setNotice("");
    const { error: updateError } = await supabase.from("applications").update({ status, updated_at: new Date().toISOString() }).eq("id", applicationId);
    if (updateError) setError(toArabicError(updateError, "تعذر تحديث حالة المرشح."));
    else {
      setCandidateRows(current => current.map(row => row.id === applicationId ? { ...row, status } : row));
      setNotice("تم تحديث حالة طلب المرشح.");
    }
    setBusy(false);
  };

  const closeJob = async (job: Job) => {
    if (!supabase || !session || job.employer_id !== session.user.id) return;
    if (!window.confirm("هل تريد إغلاق الوظيفة؟ سيتوقف استقبال طلبات التقديم مع الاحتفاظ بسجلها.")) return;
    setBusy(true); setError(""); setNotice("");
    const { error: closeError } = await supabase.from("jobs").update({ status: "closed", updated_at: new Date().toISOString() }).eq("id", job.id).eq("employer_id", session.user.id).eq("status", "published");
    if (closeError) setError(toArabicError(closeError, "تعذر إغلاق الوظيفة."));
    else { setNotice("تم إغلاق الوظيفة وإيقاف استقبال المتقدمين."); setSelected(null); await load(); }
    setBusy(false);
  };

  const shareJob = async (job: Job) => {
    const url = `${window.location.origin}/?job=${encodeURIComponent(job.id)}`;
    try {
      if (navigator.share) await navigator.share({ title: job.title, text: `فرصة عمل: ${job.title} — ${job.organization_name ?? "فرصتي للعمل"}`, url });
      else { await navigator.clipboard.writeText(url); setNotice("تم نسخ رابط الوظيفة للمشاركة."); }
    } catch (cause) { if (cause instanceof Error && cause.name !== "AbortError") setError("تعذرت مشاركة الرابط من هذا الجهاز."); }
  };

  const publish = async () => {
    if (!supabase) { setError("الاتصال بقاعدة البيانات غير متاح حالياً. حاول مجدداً."); return; }
    if (!session) { setError("انتهت جلسة الدخول. سجّل الدخول بحساب المؤسسة للانتقال إلى الدفع."); onRequireAuth?.(); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      if (role !== "employer" || verification !== "verified") throw new Error("نشر الإعلانات متاح للمؤسسات الموثقة فقط.");
      if (!form.category_id) throw new Error("اختر المهنة أو التصنيف الوظيفي أولاً.");
      if (form.title.trim().length < 4 || form.description.trim().length < 20 || form.city.trim().length < 2) {
        throw new Error("أكمل المسمى والوصف (20 حرفاً على الأقل) والمدينة.");
      }
      const min = form.salary_min.trim() ? Number(form.salary_min) : null;
      const max = form.salary_max.trim() ? Number(form.salary_max) : null;
      if ((min !== null && (!Number.isFinite(min) || min < 0)) || (max !== null && (!Number.isFinite(max) || max < 0)) || (min !== null && max !== null && min > max)) {
        throw new Error("تحقق من نطاق الراتب.");
      }
      const jobPayload = {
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
      };
      if (editingJobId) {
        const { error: updateError } = await supabase.from("jobs").update({ ...jobPayload, updated_at: new Date().toISOString() }).eq("id", editingJobId).eq("employer_id", session.user.id);
        if (updateError) throw updateError;
        setNotice("تم حفظ تعديلات الوظيفة بنجاح."); setEditingJobId(null); setShowForm(false); setForm(emptyForm); setSelected(null); await load();
      } else {
        const { data: draft, error: insertError } = await supabase.from("jobs").insert({ ...jobPayload, employer_id: session.user.id, status: "draft" }).select("id").single();
        if (insertError) throw insertError;
        if (!draft?.id) throw new Error("تم حفظ الإعلان لكن لم نستلم معرف المسودة.");
        setPendingJobId(draft.id);
        await startPublicationCheckout(draft.id);
      }
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إنشاء طلب النشر."));
    } finally { setBusy(false); }
  };

  const apply = async (job: Job) => {
    if (!session) { setError(""); setShowAuthPrompt(true); return; }
    if (role !== "job_seeker") { setError("التقديم متاح لحسابات الباحثين عن عمل."); return; }
    if (!supabase || applied.includes(job.id)) return;
    setBusy(true); setError(""); setNotice("");
    const { error: applyError } = await supabase.from("applications").insert({
      job_id: job.id, applicant_id: session.user.id
    });
    if (applyError) {
      setError(applyError.code === "23505" ? "سبق أن تقدمت لهذه الوظيفة." : toArabicError(applyError, "تعذر إرسال طلب التقديم."));
    } else {
      setApplied(current => [...current, job.id]);
      setNotice("تم إرسال طلب التقديم بنجاح.");
    }
    setBusy(false);
  };

  const selectedCategory = categories.find(category => category.id === form.category_id);
  const selectedProfession = professionCategories.find(item => item.nameAr === selectedCategory?.name_ar);
  const professionFields: [string, string][] = selectedProfession?.fields.map(field => [field.key, field.label]) ?? selectedCategory?.profession_fields ?? [];
  const professionFieldLabel = (categoryName: string | null | undefined, key: string, fallback?: string) =>
    professionCategories.find(item => item.nameAr === categoryName)?.fields.find(field => field.key === key)?.label ?? fallback ?? key;
  const categoryParents = categories.filter(category => category.parent_id === null);

  return <section className="jobs-board">
    <div className="jobs-board-heading">
      <div><span className="section-kicker">{view === "home" ? "فرص حقيقية من قاعدة البيانات" : "ابحث في الوظائف المنشورة"}</span>
        <h2>الشركات الباحثة عن موظفين</h2></div>
      <button className="text-button" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> تحديث</button>
    </div>

    {role !== "employer" && <p className="profile-hint">يمكنك تصفح جميع منشورات الشركات ومتابعة طلبات الموظفين مجاناً. زر «نشر طلب موظفين» مخصص لحسابات المؤسسات الموثقة فقط.</p>}

    <button className="primary-button jobs-create-button" onClick={() => {
      setError("");
      if (!session) { onRequireAuth?.(); setError("سجّل الدخول بحساب مؤسسة للمتابعة في نشر طلب الموظفين."); return; }
      if (role !== "employer") { setError("نشر طلب موظفين متاح لحسابات المؤسسات فقط. حسابك الحالي باحث عن عمل."); return; }
      if (verification !== "verified") { setError("يلزم توثيق حساب المؤسسة واعتماده قبل نشر طلب موظفين."); return; }
      if (showForm) { setShowForm(false); setEditingJobId(null); setForm(emptyForm); }
      else { setEditingJobId(null); setForm(emptyForm); setShowForm(true); }
    }}><PlusCircle size={17}/> {showForm ? "إغلاق نموذج طلب الموظفين" : "نشر طلب موظفين — 200 ريال"}</button>

    {showForm && <div className="job-publish-form">
      {!editingJobId && <p className="profile-hint">رسوم نشر طلب الموظفين 200 ريال يمني. سيُحفظ الطلب كمسودة ولن يظهر للباحثين إلا بعد تأكيد إيصال الدفع من إيصالات.</p>}
      <div className="job-form-heading"><h3>{editingJobId ? "تعديل الوظيفة" : "نشر طلب موظفين"}</h3><button className="icon-button" onClick={() => { setShowForm(false); setEditingJobId(null); setForm(emptyForm); }} aria-label="إغلاق"><X size={18}/></button></div>
      <label className="auth-field"><span>المهنة / التصنيف (مطلوب)</span><select required value={form.category_id} onChange={e => setForm(current => ({ ...current, category_id: e.target.value, profession_fields: {} }))}><option value="">اختر المهنة</option>{categories.filter(category => category.parent_id !== null).map(category => { const parent = categoryParents.find(item => item.id === category.parent_id); return <option key={category.id} value={category.id}>{parent ? parent.name_ar + " — " : ""}{category.name_ar}</option>; })}</select></label>
      {professionFields.length > 0 && <div className="profile-form-section"><h4>بيانات خاصة بالمهنة</h4>{professionFields.map(([key, label]) => <label className="auth-field" key={key}><span>{label}</span><input value={form.profession_fields[key] ?? ""} onChange={e => setForm(current => ({ ...current, profession_fields: { ...current.profession_fields, [key]: e.target.value } }))} /></label>)}</div>}
      <label className="auth-field"><span>المسمى الوظيفي</span><input value={form.title} maxLength={160} onChange={e => setForm(s => ({...s, title:e.target.value}))} placeholder="مثلاً: محاسب، معلم رياضيات"/></label>
      <label className="auth-field"><span>وصف الوظيفة</span><textarea rows={4} value={form.description} onChange={e => setForm(s => ({...s, description:e.target.value}))} placeholder="اكتب نبذة واضحة عن الوظيفة"/></label>\n      <label className="auth-field"><span>المهام والمسؤوليات</span><textarea rows={3} value={form.profession_fields.tasks ?? ""} onChange={e => setForm(s => ({...s, profession_fields:{...s.profession_fields,tasks:e.target.value}}))} placeholder="اكتب المهام اليومية والمسؤوليات"/></label>\n      <div className="profile-two-columns"><label className="auth-field"><span>المؤهل المطلوب</span><select value={form.profession_fields.education_required ?? ""} onChange={e => setForm(s => ({...s, profession_fields:{...s.profession_fields,education_required:e.target.value}}))}><option value="">غير محدد</option>{["ابتدائية","إعدادية","ثانوية","دبلوم","بكالوريوس","ماجستير","دكتوراه"].map(v=><option key={v}>{v}</option>)}</select></label><label className="auth-field"><span>سنوات الخبرة المطلوبة</span><select value={form.profession_fields.experience_years_required ?? "0"} onChange={e => setForm(s => ({...s, profession_fields:{...s.profession_fields,experience_years_required:e.target.value}}))}>{["0","1","2","3","5","10"].map(v=><option key={v} value={v}>{v === "0" ? "بلا خبرة" : v + " سنوات"}</option>)}</select></label></div>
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
      <label className="auth-field"><span>المهارات المطلوبة (افصل بفاصلة)</span><textarea rows={3} value={form.requirements} onChange={e => setForm(s => ({...s, requirements:e.target.value}))}/></label>\n      <div className="profile-two-columns"><label className="auth-field"><span>عدد الموظفين المطلوب</span><input type="number" min="1" max="10000" value={form.profession_fields.employees_count ?? "1"} onChange={e => setForm(s => ({...s, profession_fields:{...s.profession_fields,employees_count:e.target.value}}))}/></label><label className="auth-field"><span>آخر موعد للتقديم</span><input type="date" value={form.profession_fields.application_deadline ?? ""} onChange={e => setForm(s => ({...s, profession_fields:{...s.profession_fields,application_deadline:e.target.value}}))}/></label></div>
      {!editingJobId && <p className="profile-hint">لن يُنشر الإعلان إلا بعد دفع رسوم النشر البالغة 200 ريال يمني وتأكيد الدفع عبر محفظة جيب من خلال إيصالات.</p>}
      <button className="primary-button" disabled={busy} onClick={() => void publish()}>{busy ? "جارٍ الحفظ..." : editingJobId ? "حفظ تعديلات الوظيفة" : "متابعة ودفع رسوم النشر (200 ريال)"}</button>
    </div>}

    {draftJobs.filter(draft => draft.id !== pendingJobId).length > 0 && <div className="checkout-card">
      <strong>إعلانات محفوظة كمسودات — لم تُنشر بعد</strong>
      <p>كل إعلان يحتاج رسوم نشر مستقلة بقيمة 200 ريال يمني.</p>
      {draftJobs.filter(draft => draft.id !== pendingJobId).map(draft => <div className="job-bottom" key={draft.id}>
        <span>{draft.title}</span>
        <button className="text-button" disabled={busy} onClick={() => void retryPublicationCheckout(draft.id)}>استكمال دفع 200 ريال</button>
      </div>)}
    </div>}
    {pendingJobId && !checkout && <div className="checkout-card">
      <strong>الإعلان محفوظ كمسودة ولم يُنشر بعد</strong><p>يلزم دفع 200 ريال يمني لتفعيل النشر.</p>
      <button className="primary-button" disabled={busy} onClick={() => void retryPublicationCheckout()}>{busy ? "جارٍ التجهيز..." : "استكمال دفع رسوم النشر 200 ريال"}</button>
    </div>}
    {checkout && <div className="job-detail-overlay payment-checkout-overlay"><section className="job-detail-panel checkout-page">
      <div className="job-form-heading"><h3>إتمام الدفع قبل نشر الإعلان</h3><button className="icon-button" onClick={() => setCheckout(null)} aria-label="إغلاق صفحة الدفع والعودة للمسودة"><X size={18}/></button></div>
      <p className="profile-hint">ادفع من محفظة جيب عبر صفحة إيصالات الآمنة. سيظل الإعلان مسودة حتى يصل تأكيد الدفع الموثق.</p>
      <div className="checkout-status"><strong>{checkout.receipt_status === "verified" ? (checkout.purpose === "job_promote" ? "تم تأكيد الترويج" : "تم تأكيد الدفع ونشر الإعلان") : checkout.receipt_status === "under_review" ? "مرجع التحويل قيد التحقق" : checkout.receipt_status === "failed" ? "تعذر تأكيد الدفع" : "بانتظار تأكيد الدفع"}</strong></div>
      <p>{checkout.purpose === "job_promote" ? "رسوم ترويج الوظيفة: " : "رسوم نشر الإعلان: "}<strong>{checkout.amount_yer} ريال يمني</strong></p>
      <div className="payment-wallet-panel">
        <strong>طريقة الدفع: محفظة جيب عبر إيصالات</strong>
        {checkout.wallet_name && <p>اسم المحفظة: <b>{checkout.wallet_name}</b></p>}
        {checkout.wallet_account_number && <p>حوّل إلى رقم المحفظة: <b dir="ltr">{checkout.wallet_account_number}</b></p>}
        {!checkout.pay_url && <small>لا تحوّل إلى أي رقم غير المعروض هنا، ولا تُغلق الصفحة قبل إرسال مرجع العملية.</small>}
      </div>
      {checkout.payment_code && <div className="payment-code-row"><p>كود الدفع: <strong dir="ltr">{checkout.payment_code}</strong></p><button type="button" className="text-button" onClick={() => { void navigator.clipboard.writeText(checkout.payment_code || "").then(() => setNotice("تم نسخ كود الدفع."), () => setError("تعذر نسخ كود الدفع؛ انسخه يدوياً.")); }}>نسخ الكود</button></div>}
      {checkout.pay_url && <a className="primary-button payment-hosted-button" href={checkout.pay_url} target="_self" rel="noopener">الانتقال إلى صفحة الدفع الآمنة في إيصالات</a>}
      {checkout.expires_at && <small>ينتهي الطلب: {new Date(checkout.expires_at).toLocaleString("ar-YE")}</small>}
      {checkout.receipt_status === "pending" && <>
        <label htmlFor="job-publish-reference">مرجع عملية جيب</label>
        <input id="job-publish-reference" value={reference} onChange={event => setReference(event.target.value)} placeholder="أدخل مرجع العملية بعد التحويل" dir="ltr" maxLength={128}/>
        <button className="primary-button" disabled={busy || !reference.trim()} onClick={() => void submitPublicationReference()}>{busy ? "جارٍ الإرسال..." : "إرسال المرجع للتحقق"}</button>
        <small>{checkout.purpose === "job_promote" ? "لن تظهر الوظيفة في شريط الترويج قبل تأكيد إيصالات الموثق." : "لا يُنشر الإعلان عند إرسال المرجع؛ ينتظر تأكيد الدفع الموثق من إيصالات."}</small>
      </>}
      {checkout.receipt_status === "under_review" && <p>تم إرسال المرجع. انتظر إشعار تأكيد الدفع؛ لا تعِد إرسال المرجع.</p>}
      {checkout.receipt_status === "verified" && checkout.receipt_number && <p>رقم الإيصال: <strong dir="ltr">{checkout.receipt_number}</strong></p>}
      {checkout.receipt_status === "failed" && pendingJobId && <button className="primary-button" disabled={busy} onClick={() => void retryPublicationCheckout(pendingJobId)}>إعادة طلب دفع رسوم النشر 200 ريال</button>}
      {checkout.receipt_status === "pending" && !checkout.payment_code && !checkout.pay_url && !checkout.wallet_account_number && <p className="auth-error">لم تصل بيانات التحويل أو رابط الدفع من إيصالات. لم يتم طلب منك دفع أي مبلغ؛ أعد المحاولة لاحقاً.</p>}
      <button className="text-button" onClick={() => setCheckout(null)}>العودة إلى الإعلان كمسودة</button>
    </section></div>}

    {view === "search" && <div className="jobs-filters">
      <label className="search-box"><input value={query} onChange={e => setQuery(e.target.value)} placeholder="المسمى الوظيفي أو المؤسسة أو المهارة"/></label>
      <label className="search-box"><MapPin size={17}/><input value={cityFilter} onChange={e => setCityFilter(e.target.value)} placeholder="المحافظة أو المدينة"/></label>
      <label className="search-box"><select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}><option value="">كل التخصصات</option>{Array.from(new Set(jobs.map(job => job.category_name).filter((name): name is string => Boolean(name)))).sort((a,b)=>a.localeCompare(b,"ar")).map(name=><option key={name} value={name}>{name}</option>)}</select></label>
      <label className="search-box"><select value={employmentFilter} onChange={e => setEmploymentFilter(e.target.value)}><option value="">كل أنواع الدوام</option>{["دوام كامل","دوام جزئي","عمل يومي","عمل مؤقت","عن بُعد"].map(type=><option key={type}>{type}</option>)}</select></label>
      <label className="search-box"><select value={educationFilter} onChange={e => setEducationFilter(e.target.value)}><option value="">كل المؤهلات</option>{Array.from(new Set(jobs.map(job => job.profession_fields?.education_required).filter((value): value is string => Boolean(value)))).sort((a,b)=>a.localeCompare(b,"ar")).map(value=><option key={value} value={value}>{value}</option>)}</select></label>
      <label className="search-box"><select value={experienceFilter} onChange={e => setExperienceFilter(e.target.value)}><option value="">كل سنوات الخبرة</option>{Array.from(new Set(jobs.map(job => job.profession_fields?.experience_years_required).filter((value): value is string => Boolean(value)))).sort((a,b)=>Number(a)-Number(b)).map(value=><option key={value} value={value}>{value === "0" ? "بلا خبرة" : value + " سنة"}</option>)}</select></label>
      <button className="text-button" type="button" onClick={() => { setQuery(""); setCityFilter(""); setCategoryFilter(""); setEmploymentFilter(""); setEducationFilter(""); setExperienceFilter(""); }}>مسح الفلاتر</button>
      <p className="profile-hint">نتائج البحث: {filtered.length} وظيفة · البحث والتصفح مجانيان</p>
    </div>}

    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {busy && jobs.length === 0 ? <div className="empty-state">جارٍ تحميل الوظائف...</div> :
      filtered.slice(0, view === "home" ? 4 : 100).map(job => <article className="job-card" key={job.id}>
        <div className="job-top"><div className="company-mark">{(job.organization_name || "م").slice(0,1)}</div><span className="job-status-label">مؤسسة موثقة</span></div>
        <h3>{job.title}</h3><p className="company">{job.organization_name}</p>
        {job.profession_fields && Object.entries(job.profession_fields).filter(([key, value]) => Boolean(value) && !["tasks","application_deadline"].includes(key)).slice(0,4).map(([key, value]) => <p className="company" key={key}>{({education_required:"المؤهل المطلوب",experience_years_required:"الخبرة المطلوبة",employees_count:"عدد الموظفين"} as Record<string,string>)[key] ?? professionFieldLabel(job.category_name, key, job.profession_field_definitions?.find(field => field[0] === key)?.[1])}: {value === "0" && key === "experience_years_required" ? "بلا خبرة" : value}</p>)}
        {job.requirements?.length ? <p className="company">المتطلبات: {job.requirements.slice(0,2).join("، ")}</p> : null}
        {job.is_promoted && <span className="featured">وظيفة مروّجة</span>}
        {job.category_name && <div className="job-meta"><span>{job.category_group ? job.category_group + " · " : ""}{job.category_name}</span></div>}
        <div className="job-meta"><span><MapPin size={14}/>{job.city}{job.district ? "، " + job.district : ""}</span><span><BriefcaseBusiness size={14}/>{job.employment_type}</span></div>
        <div className="job-meta"><span><Clock3 size={14}/>{job.work_shift || "الفترة غير محددة"}</span></div>
        <div className="job-bottom"><span className="salary">{salaryText(job)}</span><button className="text-button" onClick={() => setSelected(job)}>التفاصيل</button></div>
      </article>)}
    {!busy && filtered.length === 0 && <div className="empty-state">{jobs.length === 0 ? "لا توجد منشورات للشركات حالياً. ستظهر طلبات الموظفين هنا بعد نشرها من المؤسسات الموثقة." : "لا توجد نتائج مطابقة للبحث."}</div>}

    {showCandidates && candidateJob && <div className="job-detail-overlay"><section className="job-detail-panel"><div className="job-form-heading"><h3>المرشحون للوظيفة — {candidateJob.title}</h3><button className="icon-button" onClick={() => setShowCandidates(false)} aria-label="إغلاق"><X size={18}/></button></div><p className="profile-hint">تُعرض حالة الطلب دون كشف رقم الهاتف أو بيانات التواصل. فتح البيانات يخضع لنظام الدفع وموافقة الطرفين.</p><strong>إجمالي المتقدمين: {candidateRows.length}</strong>{candidateRows.length === 0 ? <div className="empty-state">لا يوجد متقدمون لهذه الوظيفة حتى الآن.</div> : candidateRows.map((candidate,index)=><article className="application-card" key={candidate.id}><strong>المرشح {candidateRows.length-index}</strong><span>{({submitted:"تم استلام الطلب",reviewing:"قيد المراجعة",shortlisted:"ضمن القائمة المختصرة",accepted:"مقبول مبدئياً",rejected:"غير مقبول",withdrawn:"سحب الطلب"} as Record<string,string>)[candidate.status] ?? candidate.status}</span><small>{new Date(candidate.created_at).toLocaleDateString("ar-YE")}</small>{candidate.status === "accepted" && <div className="application-actions"><button className="text-button" disabled={busy} onClick={() => void requestCandidateContact(candidate.id, false)}>أدفع حصتي لفتح المحادثة — 200 ريال</button><button className="text-button" disabled={busy} onClick={() => void requestCandidateContact(candidate.id, true)}>أدفع عن الطرفين — 400 ريال</button></div>}{!["accepted","rejected","withdrawn"].includes(candidate.status) && <div className="application-actions">{candidate.status==="submitted"&&<button className="text-button" disabled={busy} onClick={()=>void updateCandidateStatus(candidate.id,"reviewing")}>بدء المراجعة</button>}{(candidate.status==="submitted"||candidate.status==="reviewing")&&<button className="text-button" disabled={busy} onClick={()=>void updateCandidateStatus(candidate.id,"shortlisted")}>ترشيح</button>}<button className="text-button" disabled={busy} onClick={()=>void updateCandidateStatus(candidate.id,"accepted")}>قبول مبدئي</button><button className="text-button danger-text" disabled={busy} onClick={()=>void updateCandidateStatus(candidate.id,"rejected")}>رفض</button></div>}</article>)}</section></div>}
    {showAuthPrompt && <div className="job-detail-overlay"><section className="job-detail-panel">
      <div className="job-form-heading"><h3>يلزم إنشاء حساب للمتابعة</h3><button className="icon-button" onClick={() => setShowAuthPrompt(false)} aria-label="إغلاق"><X size={18}/></button></div>
      <p>يرجى تسجيل حساب في تطبيق فرصتي للعمل أو تسجيل الدخول حتى تتمكن من إرسال طلب التقديم ومتابعته.</p>
      <p className="profile-hint">إنشاء الحساب والتصفح والبحث مجاني، ولا يوجد اشتراك.</p>
      <button className="primary-button" onClick={() => { setShowAuthPrompt(false); onRequireAuth?.(); }}>إنشاء حساب / تسجيل الدخول</button>
    </section></div>}
    {selected && <div className="job-detail-overlay"><section className="job-detail-panel">
      <div className="job-form-heading"><h3>{selected.title}</h3><button className="icon-button" onClick={() => setSelected(null)} aria-label="إغلاق"><X size={18}/></button></div>
      <p className="company">{selected.organization_name}</p>
      {selected.category_name && <p><strong>المهنة:</strong> {selected.category_group ? selected.category_group + " · " : ""}{selected.category_name}</p>}
      {selected.profession_fields && Object.keys(selected.profession_fields).length > 0 && <><h4>تفاصيل المهنة</h4><ul>{Object.entries(selected.profession_fields).filter(([, value]) => Boolean(value)).map(([key, value]) => <li key={key}><strong>{professionFieldLabel(selected.category_name, key, selected.profession_field_definitions?.find(field => field[0] === key)?.[1])}:</strong> {value}</li>)}</ul></>}
      <p><MapPin size={15}/> {selected.city}{selected.district ? "، " + selected.district : ""}</p>
      <p><BriefcaseBusiness size={15}/> {selected.employment_type} · {selected.work_shift || "الفترة غير محددة"}</p>
      <p><strong>الراتب:</strong> {salaryText(selected)}</p>
      <h4>وصف الوظيفة</h4><p className="job-description">{selected.description}</p>
      {selected.requirements?.length ? <><h4>المتطلبات</h4><ul>{selected.requirements.map((item,index)=><li key={index}>{item}</li>)}</ul></> : null}
      {session && selected.employer_id === session.user.id ? <div className="job-owner-actions">
        <button className="job-owner-action" disabled={busy} onClick={() => editJob(selected)}><Pencil size={17}/> تعديل الوظيفة</button>
        <button className="job-owner-action" disabled={busy} onClick={() => void loadCandidates(selected)}><Users size={17}/> المرشحون للوظيفة</button>
        <button className="job-owner-action promotion-action" disabled={busy || selected.is_promoted} onClick={() => void promoteJob(selected)}><Megaphone size={17}/> {selected.is_promoted ? "الوظيفة مروّجة بالفعل" : "ترويج الوظيفة لمدة 7 أيام — 200 ريال"}</button>
        <button className="job-owner-action close-action" disabled={busy} onClick={() => void closeJob(selected)}><Lock size={17}/> إغلاق الوظيفة</button>
        <button className="job-owner-action" disabled={busy} onClick={() => void shareJob(selected)}><Share2 size={17}/> مشاركة الوظيفة</button>
      </div> : <div className="job-owner-actions">{session && role === "job_seeker" && applied.includes(selected.id) && <><button className="job-owner-action" disabled={busy} onClick={() => void requestEmployerContactForAppliedJob(selected, false)}>أدفع حصتي لفتح المحادثة — 200 ريال</button><button className="job-owner-action" disabled={busy} onClick={() => void requestEmployerContactForAppliedJob(selected, true)}>دفع عن الطرفين — 400 ريال</button></>}<button className="primary-button" disabled={busy || applied.includes(selected.id) || role === "employer"} onClick={() => void apply(selected)}>
        <Send size={17}/>{applied.includes(selected.id) ? "تم التقديم" : !session ? "سجّل الدخول للتقديم" : role === "employer" ? "التقديم للباحثين فقط" : busy ? "جارٍ الإرسال..." : "تقديم طلب"}
      </button><button className="job-owner-action" onClick={() => void shareJob(selected)}><Share2 size={17}/> مشاركة الوظيفة</button></div>}
    </section></div>}
  </section>;
}
