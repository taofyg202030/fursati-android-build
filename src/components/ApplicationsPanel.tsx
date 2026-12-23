import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import ManualWalletPaymentDialog, { type ManualWalletPaymentRequest } from "./ManualWalletPaymentDialog";
import { ClipboardList, RefreshCw, CheckCircle2, XCircle, RotateCcw, WalletCards, ShieldCheck } from "lucide-react";

type Row = {
  id: string; job_id: string; applicant_id: string; status: string; created_at: string;
  job_title: string; city: string; employment_type: string; employer_id: string;
};
type Unlock = {
  id: string; requester_id: string; target_user_id: string; related_job_id: string | null; related_seeker_request_id: string | null; contact_mode: string;
  requester_paid: boolean; target_paid: boolean; requester_approved: boolean; target_approved: boolean; status: string;
  job_title: string;
};
type ContactDetails = { display_name?: string | null; phone_number?: string | null; email?: string | null };
type Checkout = { id: string; amount_yer: number; payment_code?: string | null; pay_url?: string | null; expires_at?: string | null; receipt_status?: string; wallet_name?: string | null; wallet_account_number?: string | null; wallet_provider_name?: string | null };

const statusLabels: Record<string,string> = {
  submitted: "تم استلام الطلب", reviewing: "قيد المراجعة", shortlisted: "ضمن القائمة المختصرة",
  accepted: "مقبول — بانتظار طلب العمل", rejected: "غير مقبول", withdrawn: "منسحب"
};

export default function ApplicationsPanel({session}:{session:Session|null}) {
  const [role,setRole]=useState("");
  const [rows,setRows]=useState<Row[]>([]);
  const [unlocks,setUnlocks]=useState<Unlock[]>([]);
  const [contactDetails,setContactDetails]=useState<Record<string,ContactDetails>>({});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [checkout,setCheckout]=useState<Checkout|null>(null);
  const [reference,setReference]=useState("");
  const [manualRequest,setManualRequest]=useState<ManualWalletPaymentRequest|null>(null);

  const load=useCallback(async()=>{
    if(!supabase||!session){setRows([]);setUnlocks([]);setContactDetails({});return;}
    const client = supabase;
    setBusy(true);setError("");
    try{
      const {data:profile,error:profileError}=await supabase.from("profiles").select("role").eq("id",session.user.id).single();
      if(profileError)throw profileError;
      setRole(profile.role);
      let jobRows:{id:string;title:string;city:string;employment_type:string;employer_id:string}[]=[];
      if(profile.role==="employer"){
        const {data,error}=await supabase.from("jobs").select("id,title,city,employment_type,employer_id").eq("employer_id",session.user.id);
        if(error)throw error;
        jobRows=data??[];
        if(jobRows.length){
          const {data:apps,error:appsError}=await supabase.from("applications").select("id,job_id,applicant_id,status,created_at").in("job_id",jobRows.map(j=>j.id)).order("created_at",{ascending:false});
          if(appsError)throw appsError;
          const byId=new Map(jobRows.map(j=>[j.id,j]));
          setRows((apps??[]).map(a=>({...a,job_title:byId.get(a.job_id)?.title??"وظيفة",city:byId.get(a.job_id)?.city??"",employment_type:byId.get(a.job_id)?.employment_type??"",employer_id:byId.get(a.job_id)?.employer_id??""})));
        }else setRows([]);
      }else if(profile.role==="job_seeker"){
        const {data:apps,error:appsError}=await supabase.from("applications").select("id,job_id,applicant_id,status,created_at").eq("applicant_id",session.user.id).order("created_at",{ascending:false});
        if(appsError)throw appsError;
        if(!apps?.length)setRows([]);
        else{
          const {data:jobs,error:jobsError}=await supabase.from("jobs").select("id,title,city,employment_type,employer_id").in("id",apps.map(a=>a.job_id));
          if(jobsError)throw jobsError;
          const byId=new Map((jobs??[]).map(j=>[j.id,j]));
          setRows(apps.map(a=>({...a,job_title:byId.get(a.job_id)?.title??"وظيفة غير متاحة",city:byId.get(a.job_id)?.city??"",employment_type:byId.get(a.job_id)?.employment_type??"",employer_id:byId.get(a.job_id)?.employer_id??""})));
        }
      }else setRows([]);
      const {data:unlockRows,error:unlockError}=await supabase.from("contact_unlocks")
        .select("id,requester_id,target_user_id,related_job_id,related_seeker_request_id,contact_mode,requester_paid,target_paid,requester_approved,target_approved,status")
        .or(`requester_id.eq.${session.user.id},target_user_id.eq.${session.user.id}`).order("created_at",{ascending:false});
      if(unlockError)throw unlockError;
      const ids=[...new Set((unlockRows??[]).map(u=>u.related_job_id).filter((id):id is string=>Boolean(id)))];
      const requestIds=[...new Set((unlockRows??[]).map(u=>u.related_seeker_request_id).filter((id):id is string=>Boolean(id)))];
      let titles=new Map<string,string>();
      if(ids.length){
        const {data:jobs,error:jobsError}=await supabase.from("jobs").select("id,title").in("id",ids);
        if(jobsError)throw jobsError;
        titles=new Map((jobs??[]).map(j=>[j.id,j.title]));
      }
      if(requestIds.length){
        const {data:requests,error:requestsError}=await supabase.rpc("get_contact_seeker_request_titles",{p_request_ids:requestIds});
        if(requestsError)throw requestsError;
        for(const request of requests??[]) titles.set(request.id, "مقابلة: "+request.profession_name);
      }
      setUnlocks((unlockRows??[]).map(u=>({...u,job_title:(u.related_job_id?titles.get(u.related_job_id):undefined)??(u.related_seeker_request_id?titles.get(u.related_seeker_request_id):undefined)??(u.contact_mode==="directory_paid"?"تواصل من دليل المؤسسات":"طلب عمل")})));
      const detailRows = await Promise.all((unlockRows ?? []).filter(u => u.status === "available").map(async u => {
        const { data, error } = await client.rpc("get_unlocked_contact_details", { p_unlock_id: u.id });
        return !error && data ? [u.id, data as ContactDetails] as const : null;
      }));
      setContactDetails(Object.fromEntries(detailRows.filter((item): item is readonly [string, ContactDetails] => item !== null)));
    }catch(cause){setError(cause instanceof Error?cause.message:"تعذر تحميل الطلبات.");}
    finally{setBusy(false);}
  },[session]);

  useEffect(()=>{void load();},[load]);

  useEffect(()=>{
    if(!checkout||checkout.receipt_status==="verified"||checkout.receipt_status==="failed"||!supabase||!session)return;
    const client = supabase;
    let active=true;
    const timer=window.setInterval(async()=>{
      const {data,error}=await client.from("payment_transactions").select("status,receipt_number").eq("id",checkout.id).eq("payer_id",session.user.id).maybeSingle();
      if(!active||error||!data)return;
      if(data.status==="verified"){
        setCheckout(current=>current?{...current,receipt_status:"verified"}:current);
        setNotice(data.receipt_number ? "تم تأكيد الدفع وإصدار الإيصال رقم "+data.receipt_number+". جاري تحديث طلب التواصل." : "تم تأكيد الدفع. جاري تحديث طلب التواصل.");
        await load();
      }else if(data.status==="failed"){
        setError("تعذر تأكيد هذا الدفع. راجع مرجع التحويل أو تواصل مع الدعم.");
        setCheckout(current=>current?{...current,receipt_status:"failed"}:current);
      }
    },5000);
    return()=>{active=false;window.clearInterval(timer);};
  },[checkout,session,load]);

  const updateStatus=async(id:string,status:"reviewing"|"shortlisted"|"accepted"|"rejected"|"withdrawn")=>{
    if(!supabase)return;
    setBusy(true);setError("");setNotice("");
    const {error}=await supabase.from("applications").update({status,updated_at:new Date().toISOString()}).eq("id",id);
    if(error)setError(toArabicError(error, "تعذر تنفيذ العملية."));
    else{setNotice("تم تحديث حالة الطلب. بعد القبول يمكنك الضغط على «عرض بيانات الطرف الآخر» لبدء إجراء فتح البيانات المدفوع.");await load();}
    setBusy(false);
  };

  const createWorkRequest=async(row:Row)=>{
    if(!supabase||!session)return;
    setBusy(true);setError("");setNotice("");
    try{
      // Use the trusted RPC: direct table inserts skipped the notification sent to the recipient.
      const {data:unlockId,error:requestError}=await supabase.rpc("request_job_application_contact",{
        p_application_id:row.id
      });
      if(requestError)throw requestError;
      if(!unlockId)throw new Error("لم يتم إنشاء طلب التواصل.");
      const {error:approvalError}=await supabase.rpc("approve_contact_unlock",{p_unlock_id:unlockId});
      if(approvalError)throw approvalError;
      setNotice("تم إرسال طلب التواصل للطرف الآخر وإشعاره. وافق الطرف الآخر، ثم أكمل رسوم التواصل: 200 ريال لكل طرف أو 400 ريال عن الطرفين. لن تُكشف بيانات الاتصال قبل اكتمال الموافقة والدفع.");
      await load();
    }catch(cause){setError(toArabicError(cause,"تعذر إرسال طلب التواصل. راجع حالة الطلب قبل إعادة المحاولة."));}
    finally{setBusy(false);}
  };

  const createContactPayment=async(unlockId:string,payForBoth:boolean,payForOther=false)=>{
    if(!supabase)return;
    setBusy(true);setError("");setNotice("");
    try{
      const expectedAmount=payForBoth?400:200;
      const {data,error}=await supabase.functions.invoke("esaalat-create-intent",{
        body:{purpose:"contact_unlock",contact_unlock_id:unlockId,pay_for_both:payForBoth,pay_for_other:payForOther}
      });
      if(error){
        let detail:Record<string,unknown>|null=null;
        try{detail=await (error as {context?:Response}).context?.json() as Record<string,unknown>;}catch{}
        if(detail?.active_provider_status==="RESERVATION_PENDING"){
          throw new Error("يوجد حجز دفع سابق بقيمة 200 ريال لم يكتمل ربطه بإيصالات. لا تحوّل أي مبلغ الآن؛ أعد محاولة إكمال طلب 200 الحالي أو اطلب مراجعة الإدارة قبل إنشاء طلب جديد.");
        }
        if(Number(detail?.active_amount_yer)===200&&Number(detail?.requested_amount_yer)===400){
          const owner=detail?.active_payment_payer==="other_participant"?"الطرف الآخر لديه":"لديك";
          const expiry=typeof detail?.active_expires_at==="string"?` وينتهي الطلب في ${new Date(detail.active_expires_at).toLocaleString("ar-YE")}.`:" وينتهي طلب إيصالات تلقائياً بعد ساعة من إنشائه إذا لم يُستكمل.";
          throw new Error(`${owner} طلب دفع قائم بقيمة 200 ريال. لا يمكن إنشاء طلب 400 ريال قبل انتهاء الطلب القائم أو إلغائه من لوحة إيصالات لتجنب الخصم المزدوج.${expiry}`);
        }
        throw error;
      }
      if(!data?.payment)throw new Error(data?.error||"تعذر إنشاء طلب الدفع.");
      if(Number(data.payment.amount_yer)!==expectedAmount){
        throw new Error(`طلب الدفع الذي أعاده الخادم بقيمة ${data.payment.amount_yer} ريال، بينما اخترت ${expectedAmount} ريال. لم يتم اعتماد الطلب؛ لا تحوّل أي مبلغ قبل مراجعة الحالة.`);
      }
      setCheckout({...data.payment,receipt_status:data.payment.receipt_status??"pending"} as Checkout);
      setReference("");
      setNotice(payForBoth
        ?"تم إنشاء طلب دفع واحد بقيمة 400 ريال عن الطرفين. أكمل التحويل ثم أرسل مرجع العملية للتحقق."
        :payForOther
          ?"تم إنشاء طلب دفع بقيمة 200 ريال إضافية عن الطرف الآخر. بعد تأكيد الإيصال تُسجل حصتا الطرفين."
          :"تم إنشاء طلب دفع بقيمة 200 ريال لحصتك. أكمل التحويل ثم أرسل مرجع العملية للتحقق.");
    }catch(cause){setError(toArabicError(cause,"تعذر إنشاء طلب الدفع."));}
    finally{setBusy(false);}
  };

  const approveContactRequest=async(unlockId:string)=>{
    if(!supabase)return;
    setBusy(true);setError("");setNotice("");
    try{
      const {error}=await supabase.rpc("approve_contact_unlock",{p_unlock_id:unlockId});
      if(error)throw error;
      setNotice("تم تسجيل موافقتك. تُستكمل الرسوم بدفع 200 ريال من كل طرف أو 400 ريال من طرف واحد، ولا يُفتح التواصل إلا بموافقة الطرفين.");
      await load();
    }catch(cause){setError(cause instanceof Error?cause.message:"تعذر تسجيل الموافقة.");}
    finally{setBusy(false);}
  };

  const submitReference=async()=>{
    if(!supabase||!checkout)return;
    if(!reference.trim()){setError("أدخل مرجع التحويل أولاً.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      const {data,error}=await supabase.functions.invoke("esaalat-submit-reference",{body:{payment_id:checkout.id,reference:reference.trim()}});
      if(error)throw error;
      if(!data?.received)throw new Error(data?.error||"لم يتم إرسال المرجع.");
      setNotice("تم إرسال المرجع للتحقق من إيصالات. لن يُفتح التواصل قبل تأكيد الدفع وموافقة الطرفين.");
      await load();
    }catch(cause){setError(cause instanceof Error?cause.message:"تعذر إرسال مرجع التحويل.");}
    finally{setBusy(false);}
  };

  if(!session)return <div className="empty-panel"><ClipboardList size={34}/><h2>طلبات التقديم</h2><p>سجّل الدخول لمتابعة طلباتك أو مراجعة الطلبات الواردة لمؤسستك.</p></div>;

  return <section className="applications-panel">
    <div className="jobs-board-heading"><div><span className="section-kicker">متابعة الفرص</span><h2>{role==="employer"?"طلبات التقديم الواردة":"طلبات التقديم الخاصة بي"}</h2></div>
      <button className="text-button" onClick={()=>void load()} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
    <p className="profile-hint">{role==="employer"?"راجع المتقدمين، ثم أرسل طلب عمل للمرشح المقبول.":"تابع حالة طلباتك وطلبات العمل الواردة من أصحاب المؤسسات."}</p>
    {error&&<p className="auth-error" role="alert">{error}</p>}
    {notice&&<p className="auth-success" role="status">{notice}</p>}
    {busy&&rows.length===0?<div className="empty-state">جارٍ تحميل الطلبات...</div>:rows.length===0?<div className="empty-state">لا توجد طلبات حالياً.</div>:rows.map(row=><article className="application-card" key={row.id}>
      <div><strong>{row.job_title}</strong><span>{row.city} · {row.employment_type}</span><small>{new Date(row.created_at).toLocaleDateString("ar-YE")}</small></div>
      <span className={"application-status status-"+row.status}>{statusLabels[row.status]??row.status}</span>
      {role==="employer"&&row.status!=="accepted"&&row.status!=="rejected"&&row.status!=="withdrawn"&&<div className="application-actions">
        {row.status==="submitted"&&<button className="text-button" disabled={busy} onClick={()=>void updateStatus(row.id,"reviewing")}>بدء المراجعة</button>}
        {(row.status==="submitted"||row.status==="reviewing")&&<button className="text-button" disabled={busy} onClick={()=>void updateStatus(row.id,"shortlisted")}>ترشيح</button>}
        <button className="text-button" disabled={busy} onClick={()=>void updateStatus(row.id,"accepted")}><CheckCircle2 size={15}/> قبول مبدئي</button>
        <button className="text-button danger-text" disabled={busy} onClick={()=>void updateStatus(row.id,"rejected")}><XCircle size={15}/> رفض</button>
      </div>}
      {role==="employer"&&row.status==="accepted"&&<div className="application-actions">
        <button className="primary-button" disabled={busy} onClick={()=>void createWorkRequest(row)}><WalletCards size={16}/> عرض بيانات الباحث عن عمل — 200 ريال</button>
      </div>}
      {role==="job_seeker"&&(row.status==="submitted"||row.status==="reviewing")&&<button className="text-button" disabled={busy} onClick={()=>void updateStatus(row.id,"withdrawn")}><RotateCcw size={15}/> سحب الطلب</button>}
      {role==="job_seeker"&&row.status==="accepted"&&<button className="primary-button" disabled={busy} onClick={()=>void createWorkRequest(row)}><WalletCards size={16}/> عرض بيانات صاحب العمل — 200 ريال</button>}
    </article>)}
    {unlocks.length>0&&<><div className="payment-history-heading"><h3>طلبات التواصل والدفع</h3><span>{unlocks.length} طلب</span></div>
      {unlocks.map(u=>{
        const minePaid=u.requester_id===session.user.id?u.requester_paid:u.target_paid;
        const bothPaid=u.requester_paid&&u.target_paid;
        const otherPaid=u.requester_id===session.user.id?u.target_paid:u.requester_paid;
        return <article className="application-card" key={u.id}>
          <div><strong>{u.job_title}</strong><span>{u.contact_mode==="directory_paid" ? (u.requester_id===session.user.id?"طلب تواصل من دليل المؤسسات أرسلته":"طلب تواصل من دليل المؤسسات وارد إليك") : u.related_seeker_request_id ? (u.requester_id===session.user.id?"طلب مقابلة أرسلته":"طلب مقابلة واردة إليك") : (u.requester_id===session.user.id?"طلب عمل أرسلته":"طلب عمل وارد إليك")}</span>
            <small>الدفع: {bothPaid?"اكتملت رسوم الطرفين (400 ريال)":minePaid&&!otherPaid?"تم تأكيد دفع حصتك 200 ريال؛ تبقى 200 ريال على الطرف الآخر، ويمكنك دفعها عنه.":otherPaid&&!minePaid?"تم تأكيد دفع 200 ريال من الطرف الآخر؛ تبقى حصتك 200 ريال.":"لم تُسدد الرسوم بعد؛ 200 ريال لكل طرف أو 400 ريال بدفعة واحدة عن الطرفين."}</small>
            <small>الموافقة: {u.requester_approved&&u.target_approved?"موافقة الطرفين": "بانتظار موافقة الطرفين"}</small></div>
          <span className={"application-status "+(u.status==="available"?"status-accepted":"")}>{u.status==="available"?"تم فتح البيانات والتواصل": "البيانات ورقم الهاتف مقفلة حتى اكتمال الشروط"}</span>
          {u.status==="available"&&<div className="profile-form-section"><strong>بيانات التواصل التي فُتحت بعد الدفع والموافقة</strong>
            {contactDetails[u.id]?.display_name&&<small>الاسم: {contactDetails[u.id].display_name}</small>}
            {contactDetails[u.id]?.phone_number&&<small>رقم الهاتف: <b dir="ltr">{contactDetails[u.id].phone_number}</b></small>}
            {contactDetails[u.id]?.email&&<small>البريد الإلكتروني: <b dir="ltr">{contactDetails[u.id].email}</b></small>}
            {!contactDetails[u.id]&&<small>تم استيفاء شروط الفتح؛ حدّث الصفحة لتحميل بيانات التواصل.</small>}
          </div>}
          {u.status!=="available"&&<div className="application-actions">
            {!minePaid&&<button className="text-button" disabled={busy} onClick={()=>setManualRequest({purpose:"contact_unlock",contactUnlockId:u.id})}>ادفع 200 ريال</button>}
            {!u.requester_paid&&!u.target_paid&&<button className="primary-button contact-pay-both" disabled={busy} aria-label="دفع 400 ريال عن الطرفين" onClick={()=>setManualRequest({purpose:"contact_unlock",contactUnlockId:u.id,payForBoth:true})}>ادفع 400 ريال عن الطرفين</button>}
            {minePaid&&!otherPaid&&<button className="primary-button contact-pay-both" disabled={busy} onClick={()=>{if(window.confirm("هل تريد دفع 200 ريال إضافية نيابة عن الطرف الآخر؟ لن تُسجل الحصة إلا بعد تأكيد الدفع."))setManualRequest({purpose:"contact_unlock",contactUnlockId:u.id,payForOther:true});}}>ادفع 200 ريال عن الطرف الآخر</button>}
            {!(u.requester_id===session.user.id?u.requester_approved:u.target_approved)&&<button className="text-button" disabled={busy} onClick={()=>void approveContactRequest(u.id)}>أوافق على فتح التواصل</button>}
          </div>}
        </article>;
      })}
    </>}
    {checkout&&<div className="checkout-card">
      <strong>طلب دفع فتح التواصل</strong>
      <p>المبلغ: <b>{checkout.amount_yer} ريال يمني</b></p>
      <p className="checkout-status"><ShieldCheck size={17}/>{checkout.receipt_status==="verified"?"تم تأكيد الدفع وإصدار الإيصال":checkout.receipt_status==="failed"?"تعذر تأكيد الدفع":"بانتظار تأكيد إيصالات"}</p>
      {checkout.wallet_name&&<p>محفظة التحصيل: <b>{checkout.wallet_name}</b></p>}
      {checkout.wallet_provider_name&&<p>مقدم المحفظة: <b>{checkout.wallet_provider_name}</b></p>}
      {checkout.wallet_account_number&&<p>رقم حساب التحويل: <b dir="ltr">{checkout.wallet_account_number}</b></p>}
      {checkout.payment_code&&<p>كود إيصالات: <b dir="ltr">{checkout.payment_code}</b></p>}
      {checkout.pay_url&&<p><a className="payment-link" href={checkout.pay_url} target="_blank" rel="noreferrer">فتح صفحة الدفع</a></p>}
      {checkout.expires_at&&<small>ينتهي: {new Date(checkout.expires_at).toLocaleString("ar-YE")}</small>}
      {!checkout.pay_url&&checkout.receipt_status!=="verified"&&checkout.receipt_status!=="failed"&&<>
        <label htmlFor="work-payment-reference">مرجع التحويل من محفظتك</label>
        <input id="work-payment-reference" value={reference} onChange={e=>setReference(e.target.value)} placeholder="أدخل مرجع العملية بعد التحويل" dir="ltr" maxLength={128}/>
        <button className="primary-button" disabled={busy||!reference.trim()} onClick={()=>void submitReference()}>{busy?"جارٍ الإرسال...":"إرسال المرجع للتحقق"}</button>
        <small>سيتم تحديث الحالة تلقائياً بعد وصول تأكيد إيصالات. لا تُرسل المرجع إلا بعد تنفيذ التحويل.</small>
      </>}
      {checkout.receipt_status==="verified"&&<small>تم تسجيل التأكيد في سجل المدفوعات. لا يُفتح التواصل إلا بعد استيفاء الدفع وموافقة الطرفين.</small>}
    </div>}
      {manualRequest&&<ManualWalletPaymentDialog
        request={manualRequest}
        amount={manualRequest.payForBoth?400:200}
        onClose={()=>setManualRequest(null)}
        onEsaalat={()=>{
          const request=manualRequest;
          setManualRequest(null);
          if(request.contactUnlockId)void createContactPayment(
            request.contactUnlockId,
            request.payForBoth??false,
            request.payForOther??false
          );
        }}
        onSubmitted={()=>{
          setManualRequest(null);
          setNotice("تم تسجيل مرجع التحويل اليدوي. لن تُفتح بيانات التواصل إلا بعد مراجعة المسؤول وتأكيد الدفع وموافقة الطرفين.");
          void load();
        }}
      />}
  </section>;
}
