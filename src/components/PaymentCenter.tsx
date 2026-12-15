import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Printer, RefreshCw, WalletCards } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type PaymentRow = {
  id: string;
  purpose: string;
  amount_yer: number;
  status: string;
  created_at: string;
  receipt_number: string | null;
  verified_at: string | null;
  provider: string;
  provider_reference: string | null;
};

type RegistrationCheckout = {
  id: string;
  amount_yer: number;
  purpose: string;
  receipt_status: string;
  payment_code?: string | null;
  pay_url?: string | null;
  expires_at?: string | null;
  wallet_name?: string | null;
  wallet_account_number?: string | null;
  wallet_provider_name?: string | null;
  receipt_number?: string | null;
};

const purposeLabel = (purpose: string) =>
  purpose === "job_publish" ? "رسوم نشر إعلان وظيفة" :
  purpose === "contact_unlock" ? "رسوم فتح التواصل" :
  purpose === "seeker_request_publish" ? "رسوم نشر طلب الباحث عن عمل" :
  purpose === "job_promote" ? "رسوم ترويج وظيفة" :
  purpose === "registration" ? "رسوم التسجيل لمرة واحدة" : "عملية دفع";

const statusLabel = (status: string, hasReceipt: boolean) =>
  status === "verified" ? (hasReceipt ? "إيصال مؤكد" : "تم التأكيد - الإيصال قيد التجهيز") :
  status === "pending" ? "بانتظار تأكيد المحفظة" :
  status === "under_review" ? "قيد المراجعة" :
  status === "failed" ? "تعذر تأكيد الدفع" : status;

export default function PaymentCenter({ session }: { session: Session }) {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [registrationPaid, setRegistrationPaid] = useState(false);
  const [registrationLoaded, setRegistrationLoaded] = useState(false);
  const [checkout, setCheckout] = useState<RegistrationCheckout | null>(null);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPayments = useCallback(async () => {
    if (!supabase) return;
    const [paymentResult, profileResult] = await Promise.all([
      supabase.from("payment_transactions")
        .select("id,purpose,amount_yer,status,created_at,receipt_number,verified_at,provider,provider_reference")
        .eq("payer_id", session.user.id)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase.from("profiles")
        .select("registration_paid")
        .eq("id", session.user.id)
        .maybeSingle(),
    ]);
    if (paymentResult.error) throw paymentResult.error;
    if (profileResult.error) throw profileResult.error;
    setPayments((paymentResult.data ?? []) as PaymentRow[]);
    setRegistrationPaid(profileResult.data?.registration_paid === true);
    setRegistrationLoaded(true);
  }, [session.user.id]);

  useEffect(() => {
    void loadPayments().catch((cause) => setError(toArabicError(cause, "تعذر تحميل سجل المدفوعات.")));
  }, [loadPayments]);

  useEffect(() => {
    if (!checkout || checkout.receipt_status === "verified" || checkout.receipt_status === "failed" || !supabase) return;
    let active = true;
    const timer = window.setInterval(async () => {
      const { data, error: queryError } = await supabase!
        .from("payment_transactions")
        .select("status,receipt_number")
        .eq("id", checkout.id)
        .eq("payer_id", session.user.id)
        .maybeSingle();
      if (!active || queryError || !data) return;
      if (data.status === "verified") {
        setCheckout(current => current ? { ...current, receipt_status: "verified", receipt_number: data.receipt_number } : current);
        await loadPayments();
      } else if (data.status === "failed") {
        setCheckout(current => current ? { ...current, receipt_status: "failed" } : current);
      } else if (data.status === "under_review") {
        setCheckout(current => current && current.receipt_status !== "under_review"
          ? { ...current, receipt_status: "under_review" } : current);
      }
    }, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [checkout, session.user.id, loadPayments]);

  const refresh = async () => {
    setBusy(true); setError(""); setNotice("");
    try { await loadPayments(); setNotice("تم تحديث سجل المدفوعات وحالة رسوم التسجيل."); }
    catch (cause) { setError(toArabicError(cause, "تعذر تحديث السجل.")); }
    finally { setBusy(false); }
  };

  const startRegistrationPayment = async () => {
    if (!supabase || registrationPaid) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("esaalat-create-intent", {
        body: { purpose: "registration" },
      });
      if (invokeError) throw invokeError;
      if (!data?.payment) throw new Error(data?.error || "تعذر إنشاء طلب رسوم التسجيل.");
      if (Number(data.payment.amount_yer) !== 200) {
        throw new Error("أعاد خادم الدفع مبلغاً غير رسوم التسجيل المطلوبة (200 ريال). لا تحوّل أي مبلغ قبل مراجعة الإدارة.");
      }
      const receiptStatus = data.payment.receipt_status ?? "pending";
      if (receiptStatus === "under_review") {
        setCheckout({ ...data.payment, receipt_status: receiptStatus } as RegistrationCheckout);
        setNotice("مرجع رسوم التسجيل قيد التحقق. لا تبدأ تحويلاً جديداً؛ انتظر تأكيد إيصالات.");
        return;
      }
      if (data.payment.pay_url) {
        window.location.assign(data.payment.pay_url);
        return;
      }
      setCheckout({ ...data.payment, receipt_status: receiptStatus } as RegistrationCheckout);
      setReference("");
      setNotice("تم إنشاء طلب رسوم التسجيل. أكمل التحويل وأرسل مرجع العملية لتأكيد الدفع.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر تجهيز رسوم التسجيل."));
    } finally {
      setBusy(false);
    }
  };

  const submitReference = async () => {
    if (!supabase || !checkout || !reference.trim()) {
      setError("أدخل مرجع التحويل أولاً.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("esaalat-submit-reference", {
        body: { payment_id: checkout.id, reference: reference.trim() },
      });
      if (invokeError) throw invokeError;
      if (data?.verified === true) {
        setCheckout(current => current ? { ...current, receipt_status: "verified" } : current);
        await loadPayments();
        setNotice("تم تأكيد رسوم التسجيل.");
      } else {
        setCheckout(current => current ? { ...current, receipt_status: "under_review" } : current);
        setNotice("تم إرسال مرجع التحويل إلى إيصالات. انتظر التأكيد الموثق ولا تعِد إرسال المرجع.");
      }
      setReference("");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إرسال مرجع التحويل."));
    } finally {
      setBusy(false);
    }
  };

  const printReceipt = (id: string) => {
    const receipt = document.getElementById(id);
    if (!receipt) return;
    document.body.dataset.printReceipt = id;
    receipt.classList.add("print-target");
    const reset = () => {
      delete document.body.dataset.printReceipt;
      receipt.classList.remove("print-target");
    };
    window.addEventListener("afterprint", reset, { once: true });
    window.print();
  };

  const confirmedReceipts = payments.filter((payment) =>
    payment.status === "verified" && Boolean(payment.receipt_number) && Boolean(payment.verified_at)
  );
  const confirmedIds = new Set(confirmedReceipts.map((payment) => payment.id));
  const paymentRequests = payments.filter((payment) => !confirmedIds.has(payment.id));

  const renderPaymentCard = (payment: PaymentRow, isConfirmedReceipt: boolean) => (
    <article className="receipt-card" id={isConfirmedReceipt ? `receipt-${payment.id}` : undefined} key={payment.id}>
      <div className="receipt-topline">
        <strong>{purposeLabel(payment.purpose)}</strong>
        <span className={isConfirmedReceipt ? "receipt-status verified" : "receipt-status"}>
          {statusLabel(payment.status, isConfirmedReceipt)}
        </span>
      </div>
      <div className="receipt-amount">{payment.amount_yer} ريال يمني</div>
      <p>تاريخ الطلب: {new Date(payment.created_at).toLocaleString("ar-YE")}</p>
      {isConfirmedReceipt ? <div className="receipt-confirmed">
        <strong>رقم الإيصال: <span dir="ltr">{payment.receipt_number}</span></strong>
        <p>تاريخ التأكيد: {new Date(payment.verified_at!).toLocaleString("ar-YE")}</p>
        <p>وسيلة الدفع: {payment.provider === "esaalat" ? "محفظة جيب عبر إيصالات" : payment.provider}</p>
        {payment.provider_reference && <p>مرجع التحويل: <span dir="ltr">{payment.provider_reference}</span></p>}
        <button className="text-button" onClick={() => printReceipt(`receipt-${payment.id}`)}><Printer size={15}/> طباعة / حفظ PDF</button>
      </div> : <small>
        {payment.status === "verified"
          ? "تم تسجيل التأكيد، لكن بيانات رقم الإيصال أو تاريخ التأكيد لم تكتمل بعد؛ لذلك لن يظهر كإيصال مؤكد."
          : "هذا طلب دفع وليس إيصالاً مؤكداً. لن يُنشر الإعلان أو يُفتح التواصل قبل تأكيد الدفع من الخادم."}
      </small>}
    </article>
  );

  return <section className="payment-center">
    <div className="payment-center-heading">
      <div><span className="section-kicker">سجل الدفع</span><h3><WalletCards size={20}/> المدفوعات والإيصالات</h3></div>
      <button className="text-button" onClick={() => void refresh()} disabled={busy}><RefreshCw size={15}/> تحديث</button>
    </div>
    <p className="profile-hint">التصفح والبحث مجانيان. رسوم التسجيل 200 ريال لمرة واحدة بعد إنشاء الحساب، ولا تُخصم أثناء إرسال رمز التأكيد.</p>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}

    {registrationLoaded && !registrationPaid && <div className="checkout-card registration-payment-gate">
      <div className="receipt-topline"><strong>إكمال رسوم التسجيل</strong><span className="receipt-status">غير مكتمل</span></div>
      <p>يلزم دفع رسوم تسجيل لمرة واحدة بقيمة <b>200 ريال يمني</b> لتفعيل إجراءات الحساب. لن يُطلب منك دفعها مرة أخرى بعد التأكيد.</p>
      <button className="primary-button" disabled={busy || !!checkout} onClick={() => void startRegistrationPayment()}>
        {busy ? "جارٍ تجهيز الدفع..." : "دفع رسوم التسجيل — 200 ريال"}
      </button>
    </div>}
    {registrationLoaded && registrationPaid && <p className="auth-success" role="status">تم تأكيد رسوم التسجيل لمرة واحدة لهذا الحساب.</p>}

    {checkout && <div className="checkout-card registration-payment-checkout">
      <strong>طلب رسوم التسجيل — 200 ريال</strong>
      <p className="checkout-status">{checkout.receipt_status === "verified" ? "تم تأكيد الدفع وإصدار الإيصال" :
        checkout.receipt_status === "under_review" ? "مرجع التحويل قيد التحقق" :
        checkout.receipt_status === "failed" ? "تعذر تأكيد الدفع" : "بانتظار تأكيد الدفع"}</p>
      {checkout.wallet_name && <p>اسم المحفظة: <b>{checkout.wallet_name}</b></p>}
      {checkout.wallet_provider_name && <p>مقدم المحفظة: <b>{checkout.wallet_provider_name}</b></p>}
      {checkout.wallet_account_number && <p>رقم حساب التحويل: <b dir="ltr">{checkout.wallet_account_number}</b></p>}
      {checkout.payment_code && <p>كود إيصالات: <b dir="ltr">{checkout.payment_code}</b></p>}
      {checkout.pay_url && checkout.receipt_status === "pending" && <a className="primary-button payment-hosted-button" href={checkout.pay_url} target="_self" rel="noopener">فتح صفحة الدفع الآمنة في إيصالات</a>}
      {checkout.expires_at && <small>ينتهي الطلب: {new Date(checkout.expires_at).toLocaleString("ar-YE")}</small>}
      {checkout.receipt_status === "pending" && !checkout.pay_url && <div className="payment-reference-form">
        <label className="auth-field"><span>مرجع التحويل</span><input value={reference} onChange={event => setReference(event.target.value)} placeholder="أدخل مرجع عملية التحويل"/></label>
        <button className="primary-button" disabled={busy || !reference.trim()} onClick={() => void submitReference()}>إرسال المرجع للتحقق</button>
      </div>}
      {checkout.receipt_status === "under_review" && <p>تم إرسال المرجع. انتظر إشعار تأكيد الدفع ولا تُعد إرسال المرجع.</p>}
      {checkout.receipt_status === "verified" && <p>رقم الإيصال: <b dir="ltr">{checkout.receipt_number || "تم التأكيد"}</b></p>}
      {checkout.receipt_status === "failed" && <button className="primary-button" disabled={busy} onClick={() => {setCheckout(null);void startRegistrationPayment();}}>إعادة طلب رسوم التسجيل</button>}
    </div>}

    <div className="payment-history-heading">
      <h4>الإيصالات المؤكدة</h4><span>{confirmedReceipts.length} إيصال</span>
    </div>
    {confirmedReceipts.length === 0
      ? <div className="empty-state">لا توجد إيصالات مؤكدة حتى الآن.</div>
      : confirmedReceipts.map((payment) => renderPaymentCard(payment, true))}

    <div className="payment-history-heading">
      <h4>طلبات الدفع وحالتها</h4><span>{paymentRequests.length} طلب</span>
    </div>
    {paymentRequests.length === 0
      ? <div className="empty-state">لا توجد طلبات دفع معلّقة أو غير مكتملة.</div>
      : paymentRequests.map((payment) => renderPaymentCard(payment, false))}
  </section>;
}
