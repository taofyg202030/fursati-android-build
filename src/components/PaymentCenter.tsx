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

const purposeLabel = (purpose: string) =>
  purpose === "job_publish" ? "رسوم نشر إعلان وظيفة" :
  purpose === "contact_unlock" ? "رسوم فتح التواصل" :
  purpose === "seeker_request_publish" ? "رسوم نشر طلب الباحث عن عمل" :
  purpose === "job_promote" ? "رسوم ترويج وظيفة" :
  purpose === "registration" ? "رسوم تسجيل سابقة" : "عملية دفع";

const statusLabel = (status: string) =>
  status === "verified" ? "تم التأكيد" :
  status === "pending" ? "بانتظار تأكيد المحفظة" :
  status === "under_review" ? "قيد المراجعة" :
  status === "failed" ? "تعذر تأكيد الدفع" : status;

export default function PaymentCenter({ session }: { session: Session }) {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPayments = useCallback(async () => {
    if (!supabase) return;
    const { data, error: queryError } = await supabase
      .from("payment_transactions")
      .select("id,purpose,amount_yer,status,created_at,receipt_number,verified_at,provider,provider_reference")
      .eq("payer_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(50);
    if (queryError) throw queryError;
    setPayments((data ?? []) as PaymentRow[]);
  }, [session.user.id]);

  useEffect(() => {
    void loadPayments().catch((cause) => setError(toArabicError(cause, "تعذر تحميل سجل المدفوعات.")));
  }, [loadPayments]);

  const refresh = async () => {
    setBusy(true); setError("");
    try { await loadPayments(); setNotice("تم تحديث سجل المدفوعات."); }
    catch (cause) { setError(toArabicError(cause, "تعذر تحديث السجل.")); }
    finally { setBusy(false); }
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

  return <section className="payment-center">
    <div className="payment-center-heading">
      <div><span className="section-kicker">سجل الدفع</span><h3><WalletCards size={20}/> المدفوعات والإيصالات</h3></div>
      <button className="text-button" onClick={() => void refresh()} disabled={busy}><RefreshCw size={15}/> تحديث</button>
    </div>
    <p className="profile-hint">التصفح والبحث والتسجيل مجاني. تظهر هنا عمليات الدفع عبر محفظة جيب ورسوم نشر الإعلانات وفتح التواصل.</p>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    <div className="payment-history-heading"><h4>سجل الإيصالات</h4><span>{payments.length} عملية</span></div>
    {payments.length === 0 ? <div className="empty-state">لا توجد مدفوعات مسجلة حتى الآن.</div> : payments.map((payment) =>
      <article className="receipt-card" id={`receipt-${payment.id}`} key={payment.id}>
        <div className="receipt-topline"><strong>{purposeLabel(payment.purpose)}</strong><span className={payment.status === "verified" ? "receipt-status verified" : "receipt-status"}>{statusLabel(payment.status)}</span></div>
        <div className="receipt-amount">{payment.amount_yer} ريال يمني</div>
        <p>التاريخ: {new Date(payment.created_at).toLocaleString("ar-YE")}</p>
        {payment.status === "verified" && payment.receipt_number && <div className="receipt-confirmed">
          <strong>رقم الإيصال: <span dir="ltr">{payment.receipt_number}</span></strong>
          <p>تاريخ التأكيد: {payment.verified_at ? new Date(payment.verified_at).toLocaleString("ar-YE") : "—"}</p>
          <p>وسيلة الدفع: {payment.provider === "esaalat" ? "محفظة جيب عبر إيصالات" : payment.provider}</p>
          {payment.provider_reference && <p>مرجع التحويل: <span dir="ltr">{payment.provider_reference}</span></p>}
          <button className="text-button" onClick={() => printReceipt(`receipt-${payment.id}`)}><Printer size={15}/> طباعة / حفظ PDF</button>
        </div>}
        {payment.status !== "verified" && <small>هذا سجل طلب دفع وليس إيصالاً مؤكداً.</small>}
      </article>
    )}
  </section>;
}
