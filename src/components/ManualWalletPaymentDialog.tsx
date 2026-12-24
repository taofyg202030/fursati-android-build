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
    if(reference.trim()===selected.account){setError("مرجع العملية لا يمكن أن يكون رقم حساب الاستقبال. أدخل رقم المرجع الصادر بعد تنفيذ التحويل.");return;}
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
        <label className="auth-field"><span>اختر المحفظة التي ستحوّل منها</span><select value={wallet} onChange={event=>{setWallet(event.target.value as keyof typeof wallets);setCopied(false);setReference("");setError("");}}><option value="alkuraimi">الكريمي</option><option value="jeeb">جيب</option><option value="other">محافظ أخرى</option></select></label>
        <div className="manual-wallet-guide">
          <h4>بيانات التحويل</h4>
          <p>المحفظة: <strong>{selected.label}</strong></p>
          {wallet==="other"&&<p>اسم المستفيد: <strong>{selected.beneficiary}</strong></p>}
          <p>{wallet==="jeeb"?"رقم المحفظة:":wallet==="alkuraimi"?"رقم الحساب:":"رقم التحويل:"} <strong dir="ltr">{selected.account}</strong></p>
          <p>المبلغ: <strong>{amount.toLocaleString("ar-YE")} ريال يمني</strong> (حسب قيمة الخدمة المطلوبة).</p>
          <button type="button" className="text-button" onClick={()=>void copyAccount()}><Copy size={15}/>{copied?<><Check size={15}/> تم النسخ</>:wallet==="jeeb"?"نسخ رقم المحفظة":wallet==="alkuraimi"?"نسخ رقم الحساب":"نسخ رقم التحويل"}</button>
          <h4>خطوات الدفع</h4>
          <ol>
            {wallet==="alkuraimi"?<>
              <li>افتح تطبيق الكريمي.</li><li>اختر خدمة التحويل.</li><li>أدخل رقم الحساب الموضح أعلاه.</li><li>أدخل المبلغ المطلوب.</li><li>تأكد من بيانات المستفيد قبل التحويل.</li><li>نفّذ التحويل واحتفظ برقم مرجع العملية.</li><li>ارجع إلى تطبيق فرصتي وأدخل رقم المرجع لإرسال طلب تأكيد الدفع.</li>
            </>:wallet==="jeeb"?<>
              <li>افتح تطبيق جيب.</li><li>اختر خدمة التحويل.</li><li>أدخل رقم المحفظة الموضح أعلاه.</li><li>أدخل المبلغ المطلوب.</li><li>راجع بيانات المستفيد.</li><li>نفّذ التحويل واحتفظ برقم مرجع العملية.</li><li>ارجع إلى فرصتي وأدخل رقم المرجع لإرسال طلب تأكيد الدفع.</li>
            </>:<>
              <li>افتح تطبيق المحفظة التي تستخدمها.</li><li>اختر التحويل إلى محفظة أو رقم هاتف.</li><li>أدخل اسم المستفيد ورقم التحويل الموضحين أعلاه.</li><li>أدخل المبلغ المطلوب.</li><li>تأكد من صحة اسم المستفيد والرقم.</li><li>نفّذ التحويل واحتفظ برقم مرجع العملية.</li><li>ارجع إلى فرصتي وأدخل رقم المرجع لإرسال طلب تأكيد الدفع.</li>
            </>}
          </ol>
          <h4>ماذا يحدث بعد التحويل؟</h4>
          <ul><li>يظهر إشعار بأن طلب الدفع أُرسل بنجاح وهو قيد المراجعة.</li><li>يراجع مسؤول المنصة بيانات التحويل.</li><li>عند اعتماد الدفع، تُفعّل الخدمة المطلوبة تلقائياً.</li><li>عند رفض الدفع، يظهر سبب الرفض للمستخدم.</li></ul>
          <p className="profile-hint">تنبيه: لا تشارك الرقم السري للمحفظة أو رمز التحقق مع أي شخص. ولا تعتبر الخدمة مدفوعة حتى يظهر تأكيد اعتماد العملية داخل تطبيق فرصتي.</p>
        </div>
        <label className="auth-field"><span>رقم مرجع العملية بعد التحويل</span><input value={reference} onChange={event=>setReference(event.target.value)} dir="ltr" maxLength={128} placeholder="أدخل مرجع العملية كما يظهر في المحفظة"/></label>
        {error&&<p className="auth-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={busy||reference.trim().length<4} onClick={()=>void submit()}>{busy?"جارٍ تسجيل طلب الدفع...":"إرسال طلب الدفع للمراجعة"}</button>
        <p className="profile-hint">لن تُنشر الخدمة أو تُجدد المحادثة حتى يطابق المسؤول التحويل ويقبل الطلب.</p>
        <button className="text-button" onClick={()=>setMethod(null)}>تغيير وسيلة الدفع</button>
      </div>}
      <button className="text-button" onClick={onClose}>إغلاق</button>
    </section>
  </div>;
}
