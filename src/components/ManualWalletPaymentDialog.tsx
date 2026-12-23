import { useState } from "react";
import { Check, Copy, WalletCards, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

export type ManualWalletPaymentRequest = {
  purpose: "job_publish" | "job_promote" | "seeker_request_publish" | "seeker_request_promote" | "employer_search" | "contact_unlock";
  jobId?: string;
  seekerRequestId?: string;
  contactUnlockId?: string;
  employerSearchSessionId?: string;
  payForBoth?: boolean;
  payForOther?: boolean;
};

const wallets = {
  jeeb: { label: "جيب", account: "103936", beneficiary: "محفظة جيب" },
  alkuraimi: { label: "الكريمي", account: "3002983469", beneficiary: "محفظة الكريمي" },
  other: { label: "محفظة أخرى", account: "778015000", beneficiary: "توفيق حمود احمد بزره" },
} as const;

export default function ManualWalletPaymentDialog({
  request, amount, onClose, onEsaalat, onSubmitted
}: {
  request: ManualWalletPaymentRequest;
  amount: number;
  onClose: () => void;
  onEsaalat: () => void;
  onSubmitted: (paymentId: string) => void;
}) {
  const [method,setMethod]=useState<"manual"|"esaalat"|null>(null);
  const [wallet,setWallet]=useState<keyof typeof wallets>("jeeb");
  const [reference,setReference]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [copied,setCopied]=useState(false);
  const selected=wallets[wallet];
  const copyAccount=async()=>{
    try{await navigator.clipboard.writeText(selected.account);setCopied(true);}
    catch{setError("تعذر نسخ الرقم تلقائياً؛ يمكنك تحديده ونسخه يدوياً.");}
  };
  const submit=async()=>{
    if(!supabase)return;
    if(reference.trim().length<4){setError("أدخل مرجع التحويل كما يظهر في المحفظة.");return;}
    setBusy(true);setError("");
    try{
      const {data,error:rpcError}=await supabase.rpc("submit_manual_wallet_payment",{
        p_purpose:request.purpose,
        p_reference:reference.trim(),
        p_wallet_key:wallet,
        p_job_id:request.jobId??null,
        p_seeker_request_id:request.seekerRequestId??null,
        p_contact_unlock_id:request.contactUnlockId??null,
        p_employer_search_session_id:request.employerSearchSessionId??null,
        p_pay_for_both:request.payForBoth??false,
        p_covers_other_share:request.payForOther??false
      });
      if(rpcError)throw rpcError;
      if(typeof data!=="string")throw new Error("لم يرجع النظام رقم طلب الدفع.");
      onSubmitted(data);
    }catch(cause){setError(toArabicError(cause,"تعذر تسجيل طلب الدفع اليدوي."));}
    finally{setBusy(false);}
  };
  return <div className="job-detail-overlay payment-checkout-overlay">
    <section className="job-detail-panel checkout-page manual-wallet-dialog" role="dialog" aria-modal="true" aria-label="اختيار وسيلة الدفع">
      <div className="job-form-heading"><h3><WalletCards size={19}/> اختيار وسيلة الدفع</h3><button className="icon-button" onClick={onClose} aria-label="إغلاق"><X size={18}/></button></div>
      <p className="profile-hint">المبلغ المحدد لهذه الخدمة: <strong>{amount} ريال يمني</strong>. لا يمكن تعديله.</p>
      {!method&&<div className="manual-payment-methods">
        <button className="primary-button" onClick={()=>setMethod("esaalat")}>الدفع عبر إيصالات</button>
        <button className="secondary-button" onClick={()=>setMethod("manual")}>الدفع عبر المحافظ والتحويل اليدوي</button>
      </div>}
      {method==="esaalat"&&<div><p>سيتم فتح مسار الدفع الآمن الحالي عبر إيصالات.</p><button className="primary-button" onClick={onEsaalat}>متابعة إلى إيصالات</button><button className="text-button" onClick={()=>setMethod(null)}>رجوع</button></div>}
      {method==="manual"&&<div className="payment-wallet-panel">
        <label className="auth-field"><span>اختر المحفظة التي ستحوّل منها</span><select value={wallet} onChange={event=>{setWallet(event.target.value as keyof typeof wallets);setCopied(false);}}><option value="jeeb">جيب</option><option value="alkuraimi">الكريمي</option><option value="other">محفظة أخرى</option></select></label>
        <p>اسم المستفيد: <strong>{selected.beneficiary}</strong></p>
        <p>رقم الحساب: <strong dir="ltr">{selected.account}</strong></p>
        <button type="button" className="text-button" onClick={()=>void copyAccount()}><Copy size={15}/>{copied?<><Check size={15}/> تم النسخ</>:"نسخ رقم الحساب"}</button>
        <p className="profile-hint">حوّل المبلغ المحدد فقط، ثم أدخل مرجع العملية الصادر من المحفظة. لا تستخدم كود إيصالات بدلاً من مرجع التحويل.</p>
        <label className="auth-field"><span>مرجع التحويل</span><input value={reference} onChange={event=>setReference(event.target.value)} dir="ltr" maxLength={128} placeholder="أدخل مرجع الحوالة"/></label>
        {error&&<p className="auth-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy||reference.trim().length<4} onClick={()=>void submit()}>{busy?"جارٍ تسجيل طلب الدفع...":"إرسال طلب الدفع للمراجعة"}</button>
        <p className="profile-hint">لن تُنشر الخدمة أو تُجدد المحادثة حتى يطابق المسؤول التحويل ويقبل الطلب.</p>
        <button className="text-button" onClick={()=>setMethod(null)}>تغيير وسيلة الدفع</button>
      </div>}
      <button className="text-button" onClick={onClose}>إغلاق</button>
    </section>
  </div>;
}
