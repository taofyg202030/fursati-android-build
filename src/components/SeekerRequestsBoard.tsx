import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { BriefcaseBusiness, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import { professionCategories } from "../data/professions";

function readableError(cause: unknown, fallback: string) { return toArabicError(cause, fallback); }

function isMeaningfulValue(value: string, minimum = 3) {
  const normalized = value.trim().replace(/\s+/g, " ");
  const meaningful = Array.from(normalized).filter(char => /[\p{L}\p{N}]/u.test(char));
  const distinct = new Set(meaningful.map(char => char.toLocaleLowerCase("ar")));
  return meaningful.length >= minimum && distinct.size >= 2;
}

type WorkRequest = {
  id: string;
  display_name: string;
  age: number | null;
  work_capabilities: string;
  profession: string;
  city: string;
  education: string;
  experience_summary: string;
  experience_years: number | null;
  previous_work: string;
  status: "draft" | "published" | "closed";
  published_at: string | null;
};
type DraftWorkRequest = { id: string; profession_name: string; created_at: string };
type DraftPayment = { status: string; esaalat_intent_id: string | null; esaalat_payment_code: string | null };
type IncomingContactRequest = {
  id: string; requester_id: string; organization_name: string; profession_name: string;
  requester_paid: boolean; target_paid: boolean; requester_approved: boolean;
  target_approved: boolean; status: string; created_at: string;
};
type Checkout = {
  id: string;
  amount_yer: number;
  payment_code?: string | null;
  pay_url?: string | null;
  expires_at?: string | null;
  receipt_status: string;
  purpose?: string;
  wallet_name?: string | null;
  wallet_account_number?: string | null;
  wallet_provider_name?: string | null;
  receipt_number?: string | null;
};

export default function SeekerRequestsBoard({ session, initialQuery = "", initialProfessionName = "", onRequireAuth }: { session: Session | null; initialQuery?: string; initialProfessionName?: string; onRequireAuth?: () => void }) {
  const [rows, setRows] = useState<WorkRequest[]>([]);
  const [drafts, setDrafts] = useState<DraftWorkRequest[]>([]);
  const [draftPayments, setDraftPayments] = useState<Record<string, DraftPayment>>({});
  const paymentActionLock = useRef(false);
  const [incomingRequests, setIncomingRequests] = useState<IncomingContactRequest[]>([]);
  const [role, setRole] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [showDrafts, setShowDrafts] = useState(false);
  const [profession, setProfession] = useState("");
  const [otherProfession, setOtherProfession] = useState("");
  const [city, setCity] = useState("");
  const [experience, setExperience] = useState("");
  const [shift, setShift] = useState<string[]>([]);
  const [employment, setEmployment] = useState<string[]>([]);
  const [skills, setSkills] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [query, setQuery] = useState(initialQuery);
  const [cityFilter, setCityFilter] = useState("");
  const [experienceFilter, setExperienceFilter] = useState("");
  const [qualificationFilter, setQualificationFilter] = useState("");
  const [selectedRequest, setSelectedRequest] = useState<WorkRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [reference, setReference] = useState("");
  const [employerSearchRemaining, setEmployerSearchRemaining] = useState<number | null>(null);
  const [employerSearchSessionId, setEmployerSearchSessionId] = useState<string | null>(null);

  const selectedProfession = professionCategories.find(item => item.slug === profession);
  const custom = profession === "__other__";
  const professionName = custom ? otherProfession.trim() : selectedProfession?.nameAr ?? "";
  const professionFields = selectedProfession?.fields ?? [];

  const load = useCallback(async () => {
    if (!supabase) return;
    setBusy(true); setError("");
    try {
      let currentRole = "";
      if (session) {
        const { data: profile, error: profileError } = await supabase.from("profiles")
          .select("role").eq("id", session.user.id).single();
        if (profileError) throw profileError;
        currentRole = profile.role === "admin" ? "job_seeker" : profile.role ?? "";
        setRole(currentRole);
      } else setRole("");
      setRows([]);
      if (session && currentRole === "employer") {
        const { data: quota, error: quotaError } = await supabase.rpc("get_employer_search_status");
        if (quotaError) throw quotaError;
        setEmployerSearchRemaining(Number(quota?.[0]?.remaining_today ?? 5));
        const { data: openSession, error: openSessionError } = await supabase.rpc("get_my_open_employer_search_session");
        if (openSessionError) throw openSessionError;
        setEmployerSearchSessionId(typeof openSession === "string" ? openSession : null);
        setDrafts([]); setDraftPayments({}); setIncomingRequests([]);
        return;
      }
      setEmployerSearchRemaining(null);
      if (session) {
        const { data: ownDrafts, error: draftError } = await supabase.rpc("get_my_seeker_request_drafts");
        if (draftError) throw draftError;
        const draftRows = (ownDrafts ?? []) as DraftWorkRequest[];
        setDrafts(draftRows);
        if (draftRows.length) {
          const { data: paymentRows, error: paymentRowsError } = await supabase.from("payment_transactions")
            .select("seeker_request_id,status,esaalat_intent_id,esaalat_payment_code,created_at")
            .eq("payer_id", session.user.id).eq("purpose", "seeker_request_publish")
            .in("seeker_request_id", draftRows.map(row => row.id))
            .order("created_at", { ascending: false });
          if (paymentRowsError) throw paymentRowsError;
          const paymentMap: Record<string, DraftPayment> = {};
          for (const payment of paymentRows ?? []) {
            if (payment.seeker_request_id && !paymentMap[payment.seeker_request_id]) {
              paymentMap[payment.seeker_request_id] = payment as DraftPayment;
            }
          }
          setDraftPayments(paymentMap);
        } else setDraftPayments({});
        const { data: incoming, error: incomingError } = await supabase.rpc("get_incoming_contact_requests");
        if (incomingError) throw incomingError;
        setIncomingRequests((incoming ?? []) as IncomingContactRequest[]);
      } else {
        setDrafts([]);
        setDraftPayments({});
        setIncomingRequests([]);
      }
    } catch (cause) {
      setError(readableError(cause, "تعذر تحميل طلبات الباحثين عن عمل."));
    } finally { setBusy(false); }
  }, [session]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!initialProfessionName || role !== "job_seeker") return;
    const match = professionCategories.find(item => item.nameAr === initialProfessionName);
    if (!match) return;
    setProfession(match.slug);
    setFields({});
    setError("");
  }, [initialProfessionName, role]);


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
          if (checkout.purpose === "employer_search" && employerSearchSessionId) {
            const { data: results, error: resultsError } = await client.rpc("get_paid_seeker_search_results", { p_session_id: employerSearchSessionId });
            if (resultsError) throw resultsError;
            setRows((results ?? []) as WorkRequest[]);
            setNotice("تم تأكيد رسوم البحث 200 ريال. ظهرت نتائج المرشحين الخاصة بهذه العملية.");
            const { data: quota } = await client.rpc("get_employer_search_status");
            setEmployerSearchRemaining(Number(quota?.[0]?.remaining_today ?? 0));
            setEmployerSearchSessionId(null);
          } else {
            setNotice(checkout.purpose === "contact_unlock"
              ? "تم تأكيد دفعة فتح التواصل. يجري تحديث حالة موافقة الطرفين والرصيد المتبقي."
              : payment.receipt_number ? "تم تأكيد رسوم النشر وإصدار الإيصال " + payment.receipt_number + ". ظهر طلبك في قائمة المهنة." : "تم تأكيد الدفع ونشر طلبك في قائمة المهنة.");
          }
          if (checkout.purpose !== "employer_search") await load();
        } else if (payment.status === "failed") {
          setCheckout(current => current ? { ...current, receipt_status: "failed" } : current);
          setError("تعذر تأكيد الدفع. راجع سجل المدفوعات قبل إنشاء طلب جديد.");
        } else if (payment.status === "under_review") {
          setCheckout(current => current ? { ...current, receipt_status: "under_review" } : current);
        }
      } finally {
        checking = false;
      }
    };
    void checkStatus();
    const timer = window.setInterval(() => { void checkStatus(); }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [checkout, session, load, employerSearchSessionId]);


  const qualificationOf = (row: WorkRequest) => row.education ?? "";
  const filtered = useMemo(() => rows.filter(row => {
    const haystack = [row.display_name, row.work_capabilities, row.profession, row.city, row.education, row.previous_work].join(" ").toLocaleLowerCase("ar");
    const terms = query.split("|").map(term => term.trim().toLocaleLowerCase("ar")).filter(Boolean);
    const matchesQuery = !terms.length || terms.some(term => haystack.includes(term));
    return row.status === "published" && matchesQuery &&
      (!cityFilter || row.city === cityFilter) &&
      (!experienceFilter || (experienceFilter === "0" ? Number(row.experience_years ?? 0) === 0 : Number(row.experience_years ?? 0) >= Number(experienceFilter))) &&
      (!qualificationFilter || qualificationOf(row) === qualificationFilter);
  }), [rows, query, cityFilter, experienceFilter, qualificationFilter]);
  const cities = useMemo(() => Array.from(new Set(rows.map(row => row.city).filter(Boolean))).sort((a,b)=>a.localeCompare(b,"ar")), [rows]);
  const qualifications = useMemo(() => Array.from(new Set(rows.map(qualificationOf).filter(Boolean))).sort((a,b)=>a.localeCompare(b,"ar")), [rows]);

  const toggle = (value: string, values: string[], setter: (next: string[]) => void) =>
    setter(values.includes(value) ? values.filter(item => item !== value) : [...values, value]);

  const publishRequest = async () => {
    if (!supabase) { setError("الاتصال بقاعدة البيانات غير متاح حالياً. حاول مجدداً."); return; }
    if (!session) { setError("انتهت جلسة الدخول. سجّل الدخول بحساب الباحث عن عمل للانتقال إلى الدفع."); onRequireAuth?.(); return; }
    if (paymentActionLock.current) return;
    paymentActionLock.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      if (role !== "job_seeker") throw new Error("نشر طلب العمل متاح لحسابات الباحثين عن عمل فقط.");
      if (!professionName || (custom && !isMeaningfulValue(professionName))) throw new Error("اختر مهنة صحيحة أو اكتب اسم مهنة واضحاً لا يقل عن ثلاثة أحرف.");
      if (!isMeaningfulValue(city, 2) || !/[\p{L}]/u.test(city)) throw new Error("أدخل اسم مدينة أو محافظة صحيحاً، وليس حرفاً أو رمزاً منفرداً.");
      for (const field of professionFields.filter(item => item.key !== "experience_years").slice(0, 3)) {
        const value = fields[field.key]?.trim() ?? "";
        if (value && !isMeaningfulValue(value)) throw new Error("تحقق من حقل «" + field.label + "»: أدخل قيمة فعلية من ثلاثة أحرف على الأقل.");
      }
      const skillItems = skills.split(/[،,]/).map(item => item.trim()).filter(Boolean);
      if (skillItems.some(item => !isMeaningfulValue(item))) throw new Error("اكتب كل مهارة بشكل واضح من ثلاثة أحرف على الأقل، أو افصل المهارات بفاصلة.");
      const years = experience.trim() ? Number(experience) : null;
      if (years !== null && (!Number.isFinite(years) || years < 0 || years > 80)) throw new Error("تحقق من سنوات الخبرة.");
      const recentCutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      const { data: recentDraft, error: recentDraftError } = await supabase.from("job_seeker_requests")
        .select("id").eq("user_id", session.user.id).eq("profession_name", professionName)
        .eq("city", city.trim()).eq("status", "draft").gte("created_at", recentCutoff)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (recentDraftError) throw recentDraftError;
      let draftId = recentDraft?.id as string | undefined;
      if (!draftId) {
        const { data: draft, error: insertError } = await supabase.from("job_seeker_requests").insert({
          user_id: session.user.id,
          profession_name: professionName,
          profession_slug: selectedProfession?.slug ?? null,
          city: city.trim(),
          experience_years: years,
          work_shift: shift,
          employment_type: employment,
          skills: skillItems,
          profession_fields: Object.fromEntries(Object.entries(fields).filter(([key]) => professionFields.slice(0, 3).some(field => field.key === key))),
          status: "draft"
        }).select("id").single();
        if (insertError) throw insertError;
        draftId = draft.id;
      } else {
        setNotice("وجدنا مسودة حديثة للمهنة والمدينة نفسيهما؛ سنكمل عليها بدلاً من إنشاء نسخة مكررة.");
      }
      if (!draftId) throw new Error("تعذر تحديد مسودة طلب العمل.");
      const { data: paymentData, error: paymentError } = await supabase.functions.invoke("esaalat-create-intent", {
        body: { purpose: "seeker_request_publish", seeker_request_id: draftId }
      });
      if (paymentError) throw paymentError;
      if (!paymentData?.payment) throw new Error(paymentData?.error || "تعذر تجهيز رسوم نشر طلب العمل.");
      setShowForm(false);
      if (paymentData.payment.pay_url) { window.location.assign(paymentData.payment.pay_url); return; }
      setCheckout({ ...paymentData.payment, receipt_status: paymentData.payment.receipt_status ?? "pending" } as Checkout);
      setReference("");
      setNotice("رسوم نشر طلب العمل 200 ريال. سيظهر طلبك بعد تأكيد الدفع من إيصالات.");
      await load();
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إنشاء طلب العمل."));
    } finally { paymentActionLock.current = false; setBusy(false); }
  };

  const startEmployerSearch = async () => {
    if (!supabase) { setError("الاتصال بقاعدة البيانات غير متاح حالياً."); return; }
    if (!session) { onRequireAuth?.(); setError("سجّل الدخول بحساب مؤسسة موثقة لإجراء البحث."); return; }
    if (role !== "employer") { setError("البحث عن المرشحين متاح للمؤسسات الموثقة فقط."); return; }
    if (employerSearchRemaining === 0) { setError("استهلكت خمس عمليات البحث المسموحة لهذا اليوم. يمكنك المحاولة غداً."); return; }
    setBusy(true); setError(""); setNotice(""); setRows([]);
    try {
      const filters = {
        query: query.trim(),
        city: cityFilter.trim(),
        min_experience: experienceFilter,
        qualification: qualificationFilter,
        profession: initialProfessionName || ""
      };
      let sessionId = employerSearchSessionId;
      if (!sessionId) {
        const { data: createdSession, error: sessionError } = await supabase.rpc("create_employer_search_session", { p_filters: filters });
        if (sessionError) throw sessionError;
        if (typeof createdSession !== "string") throw new Error("تعذر إنشاء جلسة البحث المدفوع.");
        sessionId = createdSession;
        setEmployerSearchSessionId(sessionId);
      }
      const { data, error: paymentError } = await supabase.functions.invoke("esaalat-create-intent", {
        body: { purpose: "employer_search", employer_search_session_id: sessionId }
      });
      if (paymentError) {
        const { data: cancelled } = await supabase.rpc("cancel_my_employer_search_session", { p_session_id: sessionId });
        if (cancelled === true) setEmployerSearchSessionId(null);
        throw paymentError;
      }
      if (!data?.payment) throw new Error(data?.error || "تعذر تجهيز رسوم البحث.");
      setCheckout({ ...data.payment, purpose: "employer_search", receipt_status: data.payment.receipt_status ?? "pending" } as Checkout);
      setReference("");
      setNotice("رسوم البحث 200 ريال. لن تظهر نتائج المرشحين إلا بعد تأكيد الدفع.");
      await load();
    } catch (cause) {
      setError(toArabicError(cause, "تعذر بدء البحث المدفوع."));
    } finally { setBusy(false); }
  };

  const requestInterview = async (row: WorkRequest, payForBoth: boolean) => {
    if (!supabase || !session) return;
    setBusy(true); setError(""); setNotice("");
    try {
      if (role !== "employer") throw new Error("طلب المقابلة متاح للمؤسسات الموثقة فقط.");
      const { data: employer, error: employerError } = await supabase.from("employer_profiles")
        .select("verification_status").eq("user_id", session.user.id).maybeSingle();
      if (employerError) throw employerError;
      if (employer?.verification_status !== "verified") throw new Error("يجب توثيق المؤسسة قبل إرسال طلب مقابلة.");
      const { data: unlockId, error: requestError } = await supabase.rpc("request_seeker_interview", { p_request_id: row.id });
      if (requestError) throw requestError;
      if (!unlockId) throw new Error("لم يتم إنشاء طلب المقابلة.");
      const { error: approveError } = await supabase.rpc("approve_contact_unlock", { p_unlock_id: unlockId });
      if (approveError) throw approveError;
      const { data: unlock, error: unlockError } = await supabase.from("contact_unlocks")
        .select("requester_paid,target_paid").eq("id", unlockId).single();
      if (unlockError) throw unlockError;
      if (unlock.requester_paid) {
        setNotice("طلب المقابلة موجود وحصة المؤسسة مسددة بالفعل. ننتظر موافقة الباحث وسداد حصته إن لم تكن مدفوعة.");
      } else {
        const { data, error: paymentError } = await supabase.functions.invoke("esaalat-create-intent", {
          body: { purpose: "contact_unlock", contact_unlock_id: unlockId, pay_for_both: payForBoth && !unlock.target_paid }
        });
        if (paymentError) throw paymentError;
        if (!data?.payment) throw new Error(data?.error || "تعذر إنشاء طلب دفع رسوم التواصل.");
        setCheckout({ ...data.payment, receipt_status: data.payment.receipt_status ?? "pending" } as Checkout);
        setSelectedRequest(null);
        setReference("");
        setNotice(payForBoth && !unlock.target_paid
          ? "تم تجهيز دفع 400 ريال عن الطرفين. تظل المحادثة وبيانات الاتصال مقفلة حتى موافقة الباحث وتأكيد الدفع."
          : "تم تجهيز دفع حصة المؤسسة 200 ريال. سيصل للباحث إشعار ليراجع الطلب ويدفع حصته ويوافق على التواصل.");
      }
      await load();
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إرسال طلب المقابلة."));
    } finally { setBusy(false); }
  };

  const respondToInterview = async (request: IncomingContactRequest, payForBoth: boolean) => {
    if (!supabase || !session) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: approveError } = await supabase.rpc("approve_contact_unlock", { p_unlock_id: request.id });
      if (approveError) throw approveError;
      if (request.target_paid) {
        setNotice("تم تسجيل موافقتك. ننتظر اكتمال شروط الطرف الآخر لفتح المحادثة.");
      } else {
        if (payForBoth && request.requester_paid) {
          throw new Error("سبق أن سدد الطرف الآخر حصته؛ المتبقي عليك 200 ريال فقط.");
        }
        const { data, error: paymentError } = await supabase.functions.invoke("esaalat-create-intent", {
          body: { purpose: "contact_unlock", contact_unlock_id: request.id, pay_for_both: payForBoth }
        });
        if (paymentError) throw paymentError;
        if (!data?.payment) throw new Error(data?.error || "تعذر إنشاء طلب دفع رسوم التواصل.");
        // Match the job-publication flow: open the hosted Esaalat checkout immediately.
        if (data.payment.pay_url) {
          window.location.assign(data.payment.pay_url);
          return;
        }
        // Keep the in-app payment page as a fallback when Esaalat returns wallet details only.
        setCheckout({ ...data.payment, receipt_status: data.payment.receipt_status ?? "pending" } as Checkout);
        setSelectedRequest(null);
        setReference("");
        setNotice(payForBoth
          ? "تم تجهيز دفع 400 ريال عن الطرفين. ستُفتح المحادثة بعد تأكيد الدفع."
          : "تم تجهيز دفع حصتك 200 ريال. ستُفتح المحادثة بعد تأكيد دفع الطرف الآخر وموافقتكما.");
      }
      await load();
    } catch (cause) {
      setError(toArabicError(cause, "تعذر الرد على طلب المقابلة."));
    } finally { setBusy(false); }
  };

  const resumeDraftPayment = async (requestId: string) => {
    if (!supabase || paymentActionLock.current) return;
    paymentActionLock.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: paymentError } = await supabase.functions.invoke("esaalat-create-intent", {
        body: { purpose: "seeker_request_publish", seeker_request_id: requestId }
      });
      if (paymentError) throw paymentError;
      if (!data?.payment) throw new Error(data?.error || "تعذر استكمال طلب الدفع.");
      if (data.payment.pay_url) { window.location.assign(data.payment.pay_url); return; }
      setCheckout({ ...data.payment, receipt_status: data.payment.receipt_status ?? "pending" } as Checkout);
      setReference("");
      setNotice("هذه عملية الدفع المرتبطة بالمسودة. لم ننشئ عملية دفع جديدة.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر استكمال دفع طلب العمل."));
    } finally { paymentActionLock.current = false; setBusy(false); }
  };

  const submitReference = async () => {
    if (!supabase || !checkout || !reference.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("esaalat-submit-reference", {
        body: { payment_id: checkout.id, reference: reference.trim() }
      });
      if (invokeError) throw invokeError;
      if (!data?.received) throw new Error(data?.error || "تعذر إرسال مرجع التحويل.");
      setCheckout(current => current ? { ...current, receipt_status: "under_review" } : current);
      setNotice(checkout.purpose === "contact_unlock"
        ? "تم إرسال مرجع دفع التواصل للتحقق. لن تُفتح المحادثة قبل تأكيد الدفع وموافقة الطرفين."
        : "تم إرسال مرجع التحويل للتحقق. سيظهر طلبك بعد وصول تأكيد الدفع الموثق.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إرسال المرجع."));
    } finally { setBusy(false); }
  };

  return <section className="applications-panel seeker-requests-board">
    <div className="jobs-board-heading">
      <div><span className="section-kicker">فرص مقدمي العمل</span><h2>جميع الباحثين عن عمل</h2></div>
      <button className="text-button" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> تحديث</button>
    </div>
    <button className="primary-button jobs-create-button" onClick={() => {
      setError("");
      if (!session) { setError("سجّل الدخول بحساب باحث عن عمل حتى تتمكن من نشر طلبك المهني."); onRequireAuth?.(); return; }
      if (role !== "job_seeker") { setError("نشر طلب العمل متاح لحسابات الباحثين عن عمل فقط. نوع حسابك الحالي لا يملك صلاحية النشر."); return; }
      setShowForm(value => !value);
    }}>
      <BriefcaseBusiness size={17}/>{showForm ? "إغلاق نموذج طلب العمل" : "نشر طلب عمل — 200 ريال"}
    </button>
    {!session && <p className="profile-hint">تصفح طلبات الباحثين متاح. سجّل الدخول لنشر طلب عمل برسوم 200 ريال.</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {showForm && <div className="job-publish-form">
      <h3>بيانات طلب العمل</h3>
      <div className="auth-field">
        <span>اختر مهنتك من قائمة المنصة</span>
        <div className="profession-picker-groups">
          {Array.from(new Set(professionCategories.map(item => item.groupAr))).map(group => {
            const groupItems = professionCategories.filter(item => item.groupAr === group);
            const chooseProfession = (slug: string) => { setProfession(slug); setOtherProfession(""); setFields({}); };
            return <section className="profession-picker-group" key={group}>
              <h4>{group}</h4>
              <div className="profession-picker-options">
                {groupItems.slice(0, 5).map(item =>
                  <button type="button" key={item.slug} className={profession === item.slug ? "profession-choice selected" : "profession-choice"}
                    aria-pressed={profession === item.slug} onClick={() => chooseProfession(item.slug)}>{item.nameAr}</button>)}
              </div>
              {groupItems.length > 5 && <details className="profession-more">
                <summary>باقي المهن ({groupItems.length - 5})</summary>
                <div className="profession-picker-options">
                  {groupItems.slice(5).map(item =>
                    <button type="button" key={item.slug} className={profession === item.slug ? "profession-choice selected" : "profession-choice"}
                      aria-pressed={profession === item.slug} onClick={() => chooseProfession(item.slug)}>{item.nameAr}</button>)}
                </div>
              </details>}
            </section>;
          })}
        </div>
        <button type="button" className={custom ? "profession-choice profession-other selected" : "profession-choice profession-other"}
          aria-pressed={custom} onClick={() => { setProfession("__other__"); setFields({}); }}>مهنة أخرى — غير موجودة في القائمة</button>
      </div>
      {custom && <label className="auth-field"><span>اسم المهنة الأخرى</span><input value={otherProfession} onChange={event => setOtherProfession(event.target.value)} maxLength={120} placeholder="اكتب اسم مهنتك"/></label>}
      {professionFields.length > 0 && <div className="profile-form-section"><h4>حقول مهنية خاصة بـ {selectedProfession?.nameAr}</h4>
        {professionFields.filter(field => field.key !== "experience_years").slice(0, 3).map(field => <label className="auth-field" key={field.key}><span>{field.label}</span>
          <input value={fields[field.key] ?? ""} minLength={3} maxLength={160} onChange={event => setFields(current => ({ ...current, [field.key]: event.target.value }))}/></label>)}
      </div>}
      <div className="profile-two-columns">
        <label className="auth-field"><span>المدينة / المحافظة</span><input value={city} onChange={event => setCity(event.target.value)} placeholder="صنعاء"/></label>
        <label className="auth-field"><span>سنوات الخبرة</span><input type="number" min="0" max="80" value={experience} onChange={event => setExperience(event.target.value)}/></label>
      </div>
      <fieldset className="profile-choice-group"><legend>فترة العمل</legend><div className="profile-choice-options">
        {["صباحي","مسائي","ليلي","مرن"].map(value => <label className="profile-check" key={value}><input type="checkbox" checked={shift.includes(value)} onChange={() => toggle(value, shift, setShift)}/><span>{value}</span></label>)}
      </div></fieldset>
      <fieldset className="profile-choice-group"><legend>نوع الدوام</legend><div className="profile-choice-options">
        {["دوام كامل","دوام جزئي","عمل يومي","عمل مؤقت","عن بُعد"].map(value => <label className="profile-check" key={value}><input type="checkbox" checked={employment.includes(value)} onChange={() => toggle(value, employment, setEmployment)}/><span>{value}</span></label>)}
      </div></fieldset>
      <label className="auth-field"><span>المهارات</span><input value={skills} onChange={event => setSkills(event.target.value)} placeholder="افصل المهارات بفاصلة"/></label>
      <p className="profile-hint">كل عملية نشر جديدة لطلب عمل تكلف 200 ريال، دون حد لعدد مرات النشر.</p>
      <button className="primary-button" disabled={busy} onClick={() => void publishRequest()}>{busy ? "جارٍ حفظ الطلب وتجهيز النشر..." : "متابعة ودفع رسوم النشر (200 ريال)"}</button>
    </div>}
    {checkout && <div className="job-detail-overlay payment-checkout-overlay"><section className="job-detail-panel checkout-page">
      <div className="job-form-heading"><h3>{checkout.purpose === "contact_unlock" ? "إتمام دفع رسوم فتح التواصل" : checkout.purpose === "employer_search" ? "دفع رسوم البحث عن المرشحين" : "إتمام دفع رسوم نشر طلب العمل"}</h3><button className="icon-button" onClick={() => setCheckout(null)} aria-label="إغلاق صفحة الدفع والعودة للمسودة"><X size={18}/></button></div>
      <p className="profile-hint">ادفع من محفظة جيب عبر صفحة إيصالات الآمنة. {checkout.purpose === "contact_unlock" ? "لن تظهر بيانات الاتصال ولن تُفتح المحادثة إلا بعد موافقة الطرفين وتأكيد الرسوم." : checkout.purpose === "employer_search" ? "لن تظهر نتائج الباحثين إلا بعد تأكيد الدفع الموثق." : "سيظل طلب العمل مسودة حتى يصل تأكيد الدفع الموثق."}</p>
      <strong>{checkout.purpose === "contact_unlock" ? "رسوم فتح التواصل" : checkout.purpose === "employer_search" ? "رسوم البحث عن المرشحين" : "رسوم نشر طلب العمل"}</strong><p>المبلغ: <b>{checkout.amount_yer} ريال يمني</b></p>
      <p className="checkout-status"><ShieldCheck size={17}/>{checkout.receipt_status === "verified" ? (checkout.purpose === "employer_search" ? "تم تأكيد الدفع وإتاحة نتائج البحث" : "تم تأكيد الدفع ونشر الطلب")} : checkout.receipt_status === "failed" ? "تعذر تأكيد الدفع" : checkout.receipt_status === "under_review" ? "مرجع التحويل قيد المراجعة" : "بانتظار تأكيد الدفع"}</p>
      {checkout.pay_url ? <>
        <p className="profile-hint">أكمل الدفع داخل صفحة إيصالات الآمنة. لا تُدخل مرجع تحويل يدوياً عند استخدام رابط الدفع.</p>
        {checkout.payment_code && <p>كود الدفع: <b dir="ltr">{checkout.payment_code}</b></p>}
        <a className="primary-button payment-hosted-button" href={checkout.pay_url} target="_self" rel="noopener">الانتقال إلى صفحة الدفع الآمنة في إيصالات</a>
      </> : checkout.wallet_account_number ? <>
        <div className="payment-wallet-panel">
          <strong>طريقة الدفع: محفظة جيب عبر إيصالات</strong>
          {checkout.wallet_name && <p>اسم المحفظة: <b>{checkout.wallet_name}</b></p>}
          <p>حوّل إلى رقم المحفظة: <b dir="ltr">{checkout.wallet_account_number}</b></p>
          <small>لا تحوّل إلى أي رقم غير المعروض هنا. بعد التحويل أدخل مرجع العملية لإرساله إلى إيصالات للتحقق.</small>
        </div>
        {checkout.payment_code && <p>كود الدفع: <b dir="ltr">{checkout.payment_code}</b></p>}
        {checkout.receipt_status !== "verified" && checkout.receipt_status !== "failed" && <>
          <label htmlFor="seeker-request-reference">مرجع التحويل</label>
          <input id="seeker-request-reference" value={reference} onChange={event => setReference(event.target.value)} dir="ltr" maxLength={128} placeholder="أدخل مرجع العملية بعد التحويل"/>
          <button className="primary-button" disabled={busy || !reference.trim()} onClick={() => void submitReference()}>{busy ? "جارٍ الإرسال..." : "إرسال المرجع للتحقق"}</button>
        </>}
      </> : <p className="auth-error">لم تصل من إيصالات بيانات دفع قابلة للاستخدام (رابط الدفع أو رقم المحفظة). لم يُطلب منك دفع أي مبلغ؛ أعد المحاولة لاحقاً.</p>}
      <button className="text-button" onClick={() => setCheckout(null)}>العودة إلى الصفحة السابقة</button>
    </section></div>}
    {session && role === "job_seeker" && incomingRequests.length > 0 && <div className="checkout-card incoming-contact-requests">
      <strong>طلبات مقابلة من المؤسسات</strong>
      <p>راجع الجهة وقرر الموافقة. لن تظهر بيانات الاتصال إلا بعد اكتمال الرسوم وموافقة الطرفين.</p>
      {incomingRequests.map(request => <article className="application-card" key={request.id}>
        <div><strong>{request.organization_name}</strong><span>تطلب مراجعة ملفك المهني: {request.profession_name}</span>
          <small>{new Date(request.created_at).toLocaleString("ar-YE")}</small>
          <small>{request.requester_paid ? "حصة المؤسسة مدفوعة" : "حصة المؤسسة لم تُسدد بعد"} · {request.target_paid ? "حصتك مدفوعة" : "حصتك غير مدفوعة"}</small>
        </div>
        {!request.target_approved && request.target_paid && <button className="primary-button" disabled={busy} onClick={() => void respondToInterview(request, false)}>أوافق على فتح التواصل</button>}
        {!request.target_paid && <button className="primary-button" disabled={busy} onClick={() => void respondToInterview(request, false)}>أوافق وأدفع حصتي — 200 ريال</button>}
        {!request.requester_paid && !request.target_paid && <button className="secondary-button" disabled={busy} onClick={() => void respondToInterview(request, true)}>أدفع 400 ريال عن الطرفين</button>}
      </article>)}
    </div>}
    {session && drafts.length > 0 && <div className="checkout-card seeker-drafts-section">
      <button type="button" className="text-button" onClick={() => setShowDrafts(value => !value)} aria-expanded={showDrafts}>
        {showDrafts ? "إخفاء طلباتي غير المنشورة" : `طلباتي غير المنشورة (${drafts.length}) — عرض / استكمال`}
      </button>
      {showDrafts && drafts.map(row => {
      const payment = draftPayments[row.id];
      const paymentLabel = payment?.status === "verified" ? "تم تأكيد الدفع؛ جارٍ تحديث حالة النشر." :
        payment?.status === "under_review" ? "مرجع الدفع قيد المراجعة." :
        payment?.status === "pending" ? "توجد عملية دفع قائمة؛ سيُعاد فتحها دون إنشاء عملية جديدة." :
        payment?.status === "failed" ? "محاولة الدفع السابقة تعذرت؛ يمكن إعادة تجهيزها." :
        "لم تُسجل عملية دفع لهذه المسودة بعد.";
      return <article className="checkout-card" key={row.id}>
        <strong>طلب عمل محفوظ كمسودة: {row.profession_name}</strong>
        <p>{paymentLabel} لن يظهر الطلب في القوائم العامة إلا بعد تأكيد الدفع الموثق.</p>
        {payment?.status !== "verified" && <button className="primary-button" disabled={busy} onClick={() => void resumeDraftPayment(row.id)}>{payment?.status === "pending" || payment?.status === "under_review" ? "فتح عملية الدفع الحالية" : "استكمال دفع 200 ريال ونشر الطلب"}</button>}
      </article>;
      })}
    </div>}
    {session && role === "employer" && <>
    <div className="seeker-directory-intro">
      <div><span className="section-kicker">👥 البحث عن الباحثين عن عمل</span><h3>ابحث عن المرشح المناسب</h3></div>
      <p>ابحث بالاسم أو العمل أو المهنة أو المنطقة أو المؤهل...</p>
    </div>
    <div className="seeker-directory-filters">
      <label className="auth-field"><span>بحث</span><div className="occupation-search-input"><Search size={17}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="ابحث بالاسم أو العمل أو المهنة أو المنطقة أو المؤهل..."/></div></label>
      <label className="auth-field"><span>المحافظة</span><select value={cityFilter} onChange={event => setCityFilter(event.target.value)}><option value="">كل المحافظات</option>{cities.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
      <label className="auth-field"><span>الخبرة</span><select value={experienceFilter} onChange={event => setExperienceFilter(event.target.value)}><option value="">الخبرة (الكل)</option><option value="0">بلا خبرة</option><option value="1">سنة فأكثر</option><option value="2">سنتان فأكثر</option><option value="3">3 سنوات فأكثر</option><option value="5">5 سنوات فأكثر</option></select></label>
      <label className="auth-field"><span>المؤهل</span><select value={qualificationFilter} onChange={event => setQualificationFilter(event.target.value)}><option value="">كل المؤهلات</option>{qualifications.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
      <button className="text-button" type="button" onClick={() => {setQuery("");setCityFilter("");setExperienceFilter("");setQualificationFilter("");}}>مسح الفلاتر</button>
    </div>
    <div className="checkout-card employer-search-payment-panel">
      <strong>بحث المرشحين للمؤسسات الموثقة</strong>
      <p>كل عملية بحث تكلف 200 ريال، والحد الأقصى خمس عمليات في اليوم. المتبقي اليوم: {employerSearchRemaining ?? "—"} من 5.</p>
      <button className="primary-button" disabled={busy || employerSearchRemaining === 0} onClick={() => void startEmployerSearch()}>{busy ? "جارٍ تجهيز الدفع..." : employerSearchSessionId ? "استكمال دفع البحث الحالي — 200 ريال" : "ابدأ البحث وادفع 200 ريال"}</button>
    </div>
    <p className="profile-hint">عدد النتائج: {filtered.length}</p>
    <p className="seeker-privacy-note">🔒 لا تظهر أرقام الهواتف أو البريد أو وثائق الهوية هنا — إطلاقاً. فتح التواصل يتطلب رسوم 200 ريال لكل طرف بعد موافقتكم.</p>
    {busy && rows.length === 0 ? <div className="empty-state">جارٍ تحميل الطلبات...</div> : filtered.length === 0 ? <div className="empty-state">لا توجد طلبات منشورة مطابقة حالياً.</div> :
      filtered.map(row => <button type="button" className="seeker-directory-card seeker-directory-card-compact" key={row.id} onClick={() => setSelectedRequest(row)} aria-label={`عرض الملف المهني لـ ${row.display_name || "باحث مخفي"}`}>
        <span className="seeker-avatar">{(row.display_name === "مخفي" ? "ب" : row.display_name).trim().slice(0,1) || "ب"}</span>
        <span className="seeker-summary">
          <strong>{row.display_name || "مخفي"}</strong>
          <span className="seeker-compact-line">{[row.work_capabilities, row.profession !== "غير محددة" ? row.profession : "", row.city].filter(Boolean).join(" · ") || "بيانات مهنية متاحة"}</span>
          <span className="seeker-compact-meta">{row.age == null ? "العمر غير محدد" : row.age + " سنة"} · {row.experience_years == null ? "الخبرة غير محددة" : row.experience_years + " سنة خبرة"}</span>
          <span className="seeker-compact-action">عرض الملف المهني وطلب التواصل ←</span>
        </span>
      </button>)}
    </>}
    {selectedRequest && <div className="job-detail-overlay"><section className="job-detail-panel seeker-detail-panel">
      <div className="job-form-heading"><h3>بيانات الباحث الظاهرة للعامة</h3><button className="icon-button" onClick={() => setSelectedRequest(null)} aria-label="رجوع"><X size={18}/></button></div>
      <button className="text-button seeker-back-button" onClick={() => setSelectedRequest(null)}>← رجوع</button>
      <h2>{selectedRequest.display_name || "مخفي"}</h2>
      <dl className="seeker-public-fields">
        <div><dt>العمر</dt><dd>{selectedRequest.age == null ? "غير محدد" : selectedRequest.age + " سنة"}</dd></div>
        <div><dt>العمل الذي يستطيع أداءه</dt><dd>{selectedRequest.work_capabilities || "غير محدد"}</dd></div>
        <div><dt>المهنة</dt><dd>{selectedRequest.profession || "غير محددة"}</dd></div>
        <div><dt>المنطقة</dt><dd>{selectedRequest.city || "غير محددة"}</dd></div>
        <div><dt>المؤهل الدراسي</dt><dd>{selectedRequest.education || "غير محدد"}</dd></div>
        <div><dt>الخبرة</dt><dd>{selectedRequest.experience_summary || "غير محددة"}</dd></div>
        <div><dt>العمل السابق</dt><dd>{selectedRequest.previous_work || "غير محدد"}</dd></div>
        <div><dt>سنوات الخبرة</dt><dd>{selectedRequest.experience_years == null ? "غير محددة" : selectedRequest.experience_years + " سنة"}</dd></div>
        <div><dt>رقم الهاتف</dt><dd className="private-value">مخفي؛ يرسله الباحث داخل المحادثة إذا أراد</dd></div>
      </dl>
      <p className="seeker-privacy-note">🔒 بقية التفاصيل ووسائل الاتصال لا تظهر في الدليل. لا تظهر إلا إذا اختار الباحث مشاركتها داخل محادثة مفتوحة بعد استكمال الموافقات والرسوم.</p>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p className="auth-success" role="status">{notice}</p>}
      {session && role === "employer" && <button className="primary-button seeker-contact-button" disabled={busy} onClick={() => void requestInterview(selectedRequest, false)}><BriefcaseBusiness size={16}/> {busy ? "جارٍ إرسال طلب التواصل..." : "اختيار هذا المرشح وطلب فتح التواصل (200 ريال)"}</button>}
      {session && role === "employer" && <button className="secondary-button" disabled={busy} onClick={() => void requestInterview(selectedRequest, true)}>{busy ? "جارٍ تجهيز الطلب..." : "دفع 400 ريال عن الطرفين"}</button>}
      {!session && <p className="profile-hint">سجّل الدخول بحساب مؤسسة موثقة لطلب التواصل مع هذا الباحث.</p>}
    </section></div>}
  </section>;
}
