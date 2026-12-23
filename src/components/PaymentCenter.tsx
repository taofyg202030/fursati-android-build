import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { ChevronDown, ChevronUp, Printer, RefreshCw, WalletCards } from "lucide-react";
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
  wallet_name: string | null;
  wallet_account_number: string | null;
};

const purposeLabel = (purpose: string) =>
  purpose === "job_publish" ? "رسوم نشر وظيفة / طلب موظفين" :
  purpose === "contact_unlock" ? "رسوم فتح التواصل" :
  purpose === "seeker_request_publish" ? "رسوم نشر طلب الباحث عن عمل" :
  purpose === "job_promote" ? "رسوم ترويج وظيفة" : "عملية دفع";

const statusLabel = (status: string, hasReceipt: boolean) =>
  status === "verified" ? (hasReceipt ? "إيصال مؤكد" : "تم التأكيد - بيانات الإيصال غير مكتملة") :
  status === "pending" ? "بانتظار تأكيد المحفظة" :
  status === "under_review" ? "قيد المراجعة" :
  status === "failed" ? "تعذر تأكيد الدفع" : status;

export default function PaymentCenter({ session }: { session: Session }) {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showPaymentRequests, setShowPaymentRequests] = useState(false);

  const loadPayments = useCallback(async () => {
    if (!supabase) return;
    const { data, error: queryError } = await supabase.from("payment_transactions")
      .select("id,purpose,amount_yer,status,created_at,receipt_number,verified_at,provider,provider_reference,wallet_name,wallet_account_number")
      .eq("payer_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (queryError) throw queryError;
    setPayments((data ?? []) as PaymentRow[]);
  }, [session.user.id]);

  useEffect(() => {
    void loadPayments().catch((cause) => {
      const e = cause as { code?: string; message?: string; details?: string; hint?: string };
      console.error("PaymentCenter database error:", e);
      setError([e.code, e.message, e.details, e.hint].filter(Boolean).join(" | ") || toArabicError(cause, "تعذر تحميل سجل المدفوعات."));
    });
  }, [loadPayments]);

  const refresh = async () => {
    setBusy(true); setError(""); setNotice("");
    try { await loadPayments(); setNotice("تم تحديث سجل المدفوعات."); }
    catch (cause) { setError(toArabicError(cause, "تعذر تحديث السجل.")); }
    finally { setBusy(false); }
  };

  const printReceipt = (id: string) => {
    const receipt = document.getElementById(id);
    if (!receipt) return;
    receipt.classList.add("print-target");
    const reset = () => receipt.classList.remove("print-target");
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
        <p>وسيلة الدفع: {payment.provider === "esaalat" ? "محفظة جيب عبر إيصالات" : payment.provider === "manual" ? "تحويل يدوي عبر المحافظ" : payment.provider}</p>
        {payment.provider_reference && <p>مرجع التحويل: <span dir="ltr">{payment.provider_reference}</span></p>}{payment.wallet_name && <p>المحفظة: {payment.wallet_name}</p>}
        <button className="text-button" onClick={() => printReceipt(`receipt-${payment.id}`)}><Printer size={15}/> طباعة / حفظ PDF</button>
      </div> : <small>
        {payment.status === "verified"
          ? "تم تسجيل التأكيد، لكن بيانات رقم الإيصال أو تاريخ التأكيد لم تكتمل بعد."
          : "هذا طلب دفع وليس إيصالاً مؤكداً. لا تُنفذ الخدمة قبل تأكيد الدفع من الخادم."}
      </small>}
    </article>
  );

  return <section className="payment-center">
    <div className="payment-center-heading">
      <div><span className="section-kicker">سجل الدفع</span><h3><WalletCards size={20}/> المدفوعات والإيصالات</h3></div>
      <button className="text-button" onClick={() => void refresh()} disabled={busy}><RefreshCw size={15}/> تحديث</button>
    </div>
    <p className="profile-hint">إنشاء الحساب والتصفح مجانيان. تُطلب الرسوم فقط عند بدء نشر خدمة مدفوعة، أو عند فتح التواصل وفق شروط المنصة.</p>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    <div className="payment-history-heading"><h4>الإيصالات المؤكدة</h4><span>{confirmedReceipts.length} إيصال</span></div>
    {confirmedReceipts.length === 0
      ? <div className="empty-state">لا توجد إيصالات مؤكدة حتى الآن.</div>
      : confirmedReceipts.map((payment) => renderPaymentCard(payment, true))}
    <div className="payment-history-heading"><h4>طلبات الدفع غير المؤكدة</h4><span>{paymentRequests.length} طلب</span></div>
    {paymentRequests.length === 0
      ? <div className="empty-state">لا توجد طلبات دفع غير مؤكدة.</div>
      : <>
        <button
          type="button"
          className="text-button"
          aria-expanded={showPaymentRequests}
          onClick={() => setShowPaymentRequests((visible) => !visible)}
        >
          {showPaymentRequests ? <><ChevronUp size={16}/> إخفاء طلبات الدفع غير المؤكدة</> : <><ChevronDown size={16}/> إظهار طلبات الدفع غير المؤكدة ({paymentRequests.length})</>}
        </button>
        {showPaymentRequests && paymentRequests.map((payment) => renderPaymentCard(payment, false))}
      </>}
  </section>;
}
