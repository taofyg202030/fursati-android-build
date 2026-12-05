import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { ExternalLink, Printer, RefreshCw, ShieldCheck, WalletCards } from "lucide-react";
import { supabase } from "../lib/supabase";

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
  esaalat_payment_code: string | null;
};

type Checkout = {
  id: string;
  amount_yer: number;
  purpose: string;
  receipt_status: string;
  payment_code: string | null;
  pay_url: string | null;
  expires_at: string | null;
};

const purposeLabel = (purpose: string) =>
  purpose === "registration" ? "رسوم تسجيل الحساب" :
  purpose === "contact_unlock" ? "فتح التواصل — حصة طرف واحد" : "عملية دفع";

const statusLabel = (status: string) =>
  status === "verified" ? "تم التأكيد" :
  status === "pending" ? "بانتظار تأكيد المحفظة" :
  status === "under_review" ? "قيد المراجعة" :
  status === "failed" ? "تعذر تأكيد الدفع" : status;

export default function PaymentCenter({ session, onRegistrationPaid }: { session: Session; onRegistrationPaid?: () => void }) {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPayments = useCallback(async () => {
    if (!supabase) return;
    const { data, error: queryError } = await supabase
      .from("payment_transactions")
      .select("id,purpose,amount_yer,status,created_at,receipt_number,verified_at,provider,provider_reference,esaalat_payment_code")
      .eq("payer_id", session.user.id)
      .order("created_at", { ascending: false })
      .limit(30);
    if (queryError) throw queryError;
    setPayments((data ?? []) as PaymentRow[]);
  }, [session.user.id]);

  useEffect(() => {
    void loadPayments().catch((cause) => setError(cause instanceof Error ? cause.message : "تعذر تحميل سجل المدفوعات."));
  }, [loadPayments]);

  useEffect(() => {
    if (payments.some(payment => payment.purpose === "registration" && payment.status === "verified")) {
      onRegistrationPaid?.();
    }
  }, [payments, onRegistrationPaid]);

  useEffect(() => {
    if (!checkout || checkout.receipt_status === "verified") return;
    const timer = window.setInterval(() => {
      void loadPayments().then(() => {
        if (!supabase) return;
        return supabase.from("payment_transactions")
          .select("id,purpose,amount_yer,status,created_at,receipt_number,verified_at,provider,provider_reference,esaalat_payment_code")
          .eq("id", checkout.id).eq("payer_id", session.user.id).maybeSingle()
          .then(({ data }) => {
            if (data?.status === "verified") {
              setCheckout((current) => current ? { ...current, receipt_status: "verified" } : current);
              setNotice("تم تأكيد الدفع. أصبح الإيصال متاحاً في سجل المدفوعات.");
            } else if (data?.status === "under_review") {
              setCheckout((current) => current && current.receipt_status === "pending"
                ? { ...current, receipt_status: "under_review" }
                : current);
            }
          });
      }).catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [checkout, loadPayments, session.user.id]);

  const createRegistrationPayment = async () => {
    if (!supabase) return;
    setBusy(true); setError(""); setNotice(""); setReference("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("esaalat-create-intent", {
        body: { purpose: "registration" }
      });
      if (invokeError) throw invokeError;
      if (!data?.payment) throw new Error(data?.error || "لم يتم إنشاء طلب الدفع.");
      setCheckout(data.payment as Checkout);
      setNotice("تم إنشاء طلب الدفع. أكمل التحويل، ثم أدخل مرجع العملية الظاهر في محفظتك.");
      await loadPayments();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر إنشاء طلب الدفع.");
    } finally { setBusy(false); }
  };

  const submitReference = async () => {
    if (!supabase || !checkout) return;
    const cleanReference = reference.trim();
    if (!cleanReference) { setError("أدخل مرجع التحويل أولاً."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("esaalat-submit-reference", {
        body: { payment_id: checkout.id, reference: cleanReference }
      });
      if (invokeError) throw invokeError;
      if (!data?.received) throw new Error(data?.error || "لم يتم إرسال مرجع التحويل.");
      setNotice("تم إرسال مرجع التحويل إلى إيصالات. انتظر التحقق الآلي؛ لن يُعتمد الدفع قبل وصول التأكيد.");
      await loadPayments();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر إرسال مرجع التحويل.");
    } finally { setBusy(false); }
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

  const refresh = async () => {
    setBusy(true); setError("");
    try { await loadPayments(); setNotice("تم تحديث سجل المدفوعات."); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحديث السجل."); }
    finally { setBusy(false); }
  };

  return <section className="payment-center">
    <div className="payment-center-heading">
      <div><span className="section-kicker">الدفع والإيصالات</span><h3><WalletCards size={20}/> المدفوعات والرسوم</h3></div>
      <button className="text-button" onClick={() => void refresh()} disabled={busy}><RefreshCw size={15}/> تحديث</button>
    </div>
    <div className="payment-fee-card">
      <div><strong>رسوم التسجيل</strong><p>تُدفع مرة واحدة عند إنشاء الحساب.</p></div>
      <strong className="payment-amount">200 <small>ريال يمني</small></strong>
      <button className="primary-button" disabled={busy} onClick={() => void createRegistrationPayment()}>
        {busy ? "جارٍ التجهيز..." : "إنشاء طلب دفع"}
      </button>
    </div>
    {checkout && <div className="checkout-card">
      <div className="checkout-status"><ShieldCheck size={18}/><strong>{checkout.receipt_status === "verified" ? "تم تأكيد الدفع" : checkout.receipt_status === "under_review" ? "مرجع التحويل قيد المراجعة" : "طلب الدفع بانتظار التأكيد"}</strong></div>
      <p>المبلغ: <strong>{checkout.amount_yer} ريال يمني</strong></p>
      {checkout.payment_code && <p>كود عملية إيصالات: <strong dir="ltr">{checkout.payment_code}</strong></p>}
      {checkout.expires_at && <p>ينتهي الطلب: {new Date(checkout.expires_at).toLocaleString("ar-YE")}</p>}
      {checkout.pay_url && <a className="payment-link" href={checkout.pay_url} target="_blank" rel="noreferrer">فتح صفحة الدفع <ExternalLink size={15}/></a>}
      {checkout.receipt_status === "pending" && <>
        <label htmlFor="esaalat-reference">مرجع التحويل الظاهر في محفظتك</label>
        <input id="esaalat-reference" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={128} autoComplete="off" placeholder="اكتب مرجع العملية بعد التحويل" />
        <button className="primary-button" disabled={busy || !reference.trim()} onClick={() => void submitReference()}>
          {busy ? "جارٍ الإرسال..." : "إرسال مرجع التحويل للتحقق"}
        </button>
        <small>أدخل المرجع بعد تنفيذ التحويل فقط. لا يُعتمد الدفع ولا يصدر إيصال مؤكد إلا بعد مطابقة إيصالات للمحفظة والمرجع والمبلغ.</small>
      </>}
      {checkout.receipt_status === "under_review" && <p>تم إرسال المرجع إلى إيصالات، والطلب قيد المراجعة. لا تعِد إرسال المرجع؛ انتظر نتيجة التحقق.</p>}
    </div>}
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
          <p>وسيلة الدفع: {payment.provider === "esaalat" ? "إيصالات" : payment.provider}</p>
          {payment.provider_reference && <p>مرجع التحويل: <span dir="ltr">{payment.provider_reference}</span></p>}
          <button className="text-button" onClick={() => printReceipt(`receipt-${payment.id}`)}><Printer size={15}/> طباعة / حفظ PDF</button>
        </div>}
        {payment.status !== "verified" && <small>هذا سجل طلب دفع وليس إيصالاً مؤكداً.</small>}
      </article>
    )}
  </section>;
}
