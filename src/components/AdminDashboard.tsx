import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import {
  ArrowRight, BriefcaseBusiness, CheckCircle2, ClipboardList, FileText,
  Flag, FolderTree, Mail, RefreshCw, ScrollText, ShieldCheck, Users,
  Wallet, XCircle
} from "lucide-react";

type SectionKey = "users" | "verification" | "jobs" | "requests" | "payments" | "reports" | "audit" | "categories" | "contact";
type DataRow = Record<string, unknown>;
type RequestRow = {
  user_id: string; organization_name: string; organization_type: string | null;
  description: string | null; identity_document_path: string | null; work_card_path: string | null;
  commercial_register_path: string | null; submitted_at: string | null;
  profiles: { display_name: string; city: string | null; email: string | null; phone_number: string | null } | null;
};
const sections: {id:SectionKey;label:string;icon:typeof Users;description:string}[] = [
  {id:"users",label:"المستخدمون",icon:Users,description:"حسابات المستخدمين وحالاتها"},
  {id:"verification",label:"مراجعة التوثيق",icon:ShieldCheck,description:"طلبات المؤسسات المنتظرة للمراجعة"},
  {id:"jobs",label:"الوظائف",icon:BriefcaseBusiness,description:"الوظائف المنشورة وحالاتها"},\n  {id:"requests",label:"الطلبات",icon:ClipboardList,description:"طلبات التقديم على الوظائف"},
  {id:"payments",label:"المدفوعات والإيرادات",icon:Wallet,description:"عمليات الدفع وحالات التحقق والإيرادات"},
  {id:"reports",label:"البلاغات",icon:Flag,description:"بلاغات المستخدمين والوظائف"},
  {id:"audit",label:"سجل التدقيق",icon:ScrollText,description:"سجل العمليات الإدارية والنظامية"},
  {id:"categories",label:"التصنيفات المهنية",icon:FolderTree,description:"المهن والتصنيفات المنشورة"},
  {id:"contact",label:"التواصل مع المؤسسات",icon:Mail,description:"طلبات فتح التواصل بين الأطراف"},
];
const labels: Record<string,string> = {
  display_name:"الاسم",role:"نوع الحساب",city:"المدينة",email:"البريد الإلكتروني",phone_number:"الهاتف",
  organization_name:"المؤسسة",verification_status:"حالة التوثيق",title:"العنوان",status:"الحالة",
  description:"الوصف",employment_type:"نوع العمل",created_at:"تاريخ الإنشاء",submitted_at:"تاريخ الإرسال",
  amount_yer:"المبلغ (ريال)",purpose:"الغرض",provider:"وسيلة الدفع",provider_reference:"مرجع العملية",
  verified_at:"تاريخ التحقق",action:"العملية",entity_type:"نوع السجل",entity_id:"معرّف السجل",
  actor_id:"منفذ العملية",reason:"سبب البلاغ",details:"التفاصيل",name_ar:"اسم التصنيف",
  requester_id:"مقدم الطلب",target_user_id:"المؤسسة/الطرف الآخر",requester_paid:"دفع مقدم الطلب",
  target_paid:"دفع الطرف الآخر",requester_approved:"موافقة مقدم الطلب",target_approved:"موافقة الطرف الآخر",
};
const formatValue = (key:string,value:unknown) => {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "نعم" : "لا";
  if (key.endsWith("_at") && typeof value === "string") return new Date(value).toLocaleString("ar-YE");
  if (key === "amount_yer") return Number(value).toLocaleString("ar-YE") + " ريال";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};
export default function AdminDashboard() {
  const [allowed,setAllowed]=useState(false),[checked,setChecked]=useState(false);
  const [active,setActive]=useState<SectionKey|null>(null);
  const [rows,setRows]=useState<DataRow[]>([]),[verification,setVerification]=useState<RequestRow[]>([]);
  const [summary,setSummary]=useState({users:0,pending:0,jobs:0,contacts:0,revenue:0});
  const [selected,setSelected]=useState<RequestRow|null>(null),[note,setNote]=useState("");
  const [links,setLinks]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");

  const checkAdmin=useCallback(async()=>{
    if(!supabase)return false;
    const {data:userData,error:userError}=await supabase.auth.getUser(); if(userError)throw userError;
    if(!userData.user)throw new Error("يرجى تسجيل الدخول بحساب الإدارة.");
    const {data:me,error:meError}=await supabase.from("profiles").select("role").eq("id",userData.user.id).single();
    if(meError)throw meError; const ok=me?.role==="admin"; setAllowed(ok);setChecked(true);return ok;
  },[]);
  const loadSummary=useCallback(async()=>{
    if(!supabase)return;
    const [u,v,j,c,p]=await Promise.all([
      supabase.from("profiles").select("id",{count:"exact",head:true}),
      supabase.from("employer_profiles").select("user_id",{count:"exact",head:true}).eq("verification_status","pending"),
      supabase.from("jobs").select("id",{count:"exact",head:true}).eq("status","published"),
      supabase.from("contact_unlocks").select("id",{count:"exact",head:true}),
      supabase.from("payment_transactions").select("amount_yer").eq("status","verified")
    ]);
    for(const x of [u,v,j,c,p])if(x.error)throw x.error;
    const revenue=(p.data??[]).reduce((sum,item)=>sum+Number(item.amount_yer||0),0);
    setSummary({users:u.count??0,pending:v.count??0,jobs:j.count??0,contacts:c.count??0,revenue});
  },[]);
  const loadSection=useCallback(async(key:SectionKey)=>{
    if(!supabase)return;
    setBusy(true);setError("");setRows([]);setVerification([]);setSelected(null);
    try{
      const ok=await checkAdmin();if(!ok)throw new Error("هذه الصفحة مخصصة للمسؤول فقط.");
      if(key==="verification"){
        const {data,error:e}=await supabase.from("employer_profiles").select("user_id, organization_name, organization_type, description, identity_document_path, work_card_path, commercial_register_path, submitted_at, profiles!employer_profiles_user_id_fkey(display_name, city, email, phone_number)").eq("verification_status","pending").order("submitted_at",{ascending:true});
        if(e)throw e;setVerification((data??[]) as unknown as RequestRow[]);
      }else{
        const specs:Record<Exclude<SectionKey,"verification">,{table:string;select:string;sort:string}> = {
          users:{table:"profiles",select:"id, display_name, role, city, email, phone_number, is_active, created_at",sort:"created_at"},
          jobs:{table:"jobs",select:"id, title, city, status, employment_type, employer_id, created_at",sort:"created_at"},
          requests:{table:"applications",select:"id, job_id, applicant_id, status, cover_message, created_at",sort:"created_at"},
          payments:{table:"payment_transactions",select:"id, payer_id, purpose, amount_yer, provider, provider_reference, status, verified_at, created_at",sort:"created_at"},
          reports:{table:"reports",select:"id, reporter_id, target_user_id, job_id, reason, details, status, reviewed_by, created_at, resolved_at",sort:"created_at"},
          audit:{table:"audit_logs",select:"id, actor_id, action, entity_type, entity_id, metadata, created_at",sort:"created_at"},
          categories:{table:"job_categories",select:"id, name_ar, slug, parent_id, is_active, sort_order, profession_fields",sort:"sort_order"},
          contact:{table:"contact_unlocks",select:"id, requester_id, target_user_id, related_job_id, requester_paid, target_paid, requester_approved, target_approved, status, created_at",sort:"created_at"}
        };
        const spec=specs[key as Exclude<SectionKey,"verification">];
        let query=supabase.from(spec.table).select(spec.select).order(spec.sort,{ascending:false}).limit(100);
        if(key==="categories")query=supabase.from(spec.table).select(spec.select).order(spec.sort,{ascending:true}).limit(200);
        const {data,error:e}=await query;if(e)throw e;setRows((data??[]) as DataRow[]);
      }
      setActive(key);
    }catch(cause){setError(toArabicError(cause,"تعذر تحميل بيانات هذا القسم."));}
    finally{setBusy(false);}
  },[checkAdmin]);
  const loadHome=useCallback(async()=>{
    setBusy(true);setError("");
    try{const ok=await checkAdmin();if(!ok)return;await loadSummary();setActive(null);}
    catch(cause){setError(toArabicError(cause,"تعذر تحميل لوحة الإدارة."));}
    finally{setBusy(false);}
  },[checkAdmin,loadSummary]);
  useEffect(()=>{void loadHome();},[loadHome]);

  const openDocument=async(path:string|null,label:string)=>{
    if(!supabase||!path)return;
    const {data,error:e}=await supabase.storage.from("employer-verification").createSignedUrl(path,300);
    if(e){setError(toArabicError(e,"تعذر الوصول إلى المستند."));return;}
    setLinks(old=>({...old,[label]:data.signedUrl}));
  };
  const review=async(decision:"verified"|"rejected")=>{
    if(!supabase||!selected)return;
    if(decision==="rejected"&&note.trim().length<3){setError("اكتب سبب الرفض أو النواقص بوضوح.");return;}
    setBusy(true);setError("");setNotice("");
    const {error:e}=await supabase.rpc("review_employer_verification",{p_user_id:selected.user_id,p_decision:decision,p_note:note.trim()||null});
    if(e)setError(toArabicError(e,"تعذر حفظ قرار المراجعة."));
    else{setNotice(decision==="verified"?"تم اعتماد المؤسسة وإشعار صاحبها.":"تم رفض الطلب وإشعار صاحبه بالملاحظة.");setSelected(null);setNote("");await loadSection("verification");await loadSummary();}
    setBusy(false);
  };
  if(!checked)return <section className="admin-panel"><p>جارٍ التحقق من صلاحية الحساب...</p></section>;
  if(!allowed)return null;
  const activeSection=sections.find(s=>s.id===active);
  return <section className="admin-panel admin-dashboard-v2">
    <div className="admin-v2-top"><div><span className="section-kicker">إدارة المنصة</span><h2>لوحة الإدارة</h2></div><button className="admin-refresh" onClick={()=>active?void loadSection(active):void loadHome()} disabled={busy}><RefreshCw size={17}/> تحديث</button></div>
    {error&&<p className="auth-error" role="alert">{error}</p>}{notice&&<p className="auth-success" role="status">{notice}</p>}
    {active===null?<>
      <div className="admin-v2-stats">
        <div><strong>{summary.users.toLocaleString("ar-YE")}</strong><span>المستخدمون</span></div>
        <div><strong>{summary.revenue.toLocaleString("ar-YE")} ريال</strong><span>إجمالي الإيرادات المؤكدة</span></div>
        <div><strong>{summary.pending.toLocaleString("ar-YE")}</strong><span>وثائق بانتظار المراجعة</span></div>
        <div><strong>{summary.jobs.toLocaleString("ar-YE")}</strong><span>وظائف مفتوحة</span></div>
        <div><strong>{summary.contacts.toLocaleString("ar-YE")}</strong><span>طلبات التواصل</span></div>
      </div>
      <div className="admin-v2-menu">{sections.map(item=>{const Icon=item.icon;return <button key={item.id} onClick={()=>void loadSection(item.id)}><span className="admin-v2-icon"><Icon size={21}/></span><span className="admin-v2-menu-copy"><strong>{item.label}</strong><small>{item.description}</small></span><ArrowRight size={17}/></button>;})}</div>
    </>:<>
      <div className="admin-v2-section-head"><button onClick={()=>{setActive(null);setSelected(null);setError("");setNotice("");}}><ArrowRight size={17}/> رجوع للوحة الإدارة</button><h3>{activeSection?.label}</h3><p>{activeSection?.description}</p></div>
      {active==="verification"?<>
        <div className="admin-count">طلبات قيد المراجعة: <strong>{verification.length}</strong></div>
        {verification.length===0?<div className="empty-state">لا توجد طلبات توثيق معلّقة حالياً.</div>:verification.map(row=><button className="verification-row" key={row.user_id} onClick={()=>{setSelected(row);setLinks({});setNote("");}}>
          <strong>{row.organization_name}</strong><span>المسؤول: {row.profiles?.display_name||"بدون اسم"}</span><span>المدينة: {row.profiles?.city||"—"}</span><small>{row.submitted_at?new Date(row.submitted_at).toLocaleString("ar-YE"):"وقت الإرسال غير متوفر"}</small>
        </button>)}
        {selected&&<div className="verification-detail"><h4>{selected.organization_name}</h4><p>المسؤول: {selected.profiles?.display_name||"—"}</p><p>نوع النشاط: {selected.organization_type||"—"}</p><p>المدينة: {selected.profiles?.city||"—"}</p><p>البريد: {selected.profiles?.email||"—"} | الهاتف: {selected.profiles?.phone_number||"—"}</p><p>{selected.description||"لا توجد نبذة."}</p>
          <div className="verification-docs">{([[selected.identity_document_path,"وثيقة الهوية"],[selected.work_card_path,"بطاقة العمل"],[selected.commercial_register_path,"السجل التجاري (اختياري)"]] as [string|null,string][]).map(([path,label])=><div key={label}><button className="text-button" disabled={!path} onClick={()=>void openDocument(path,label)}><FileText size={16}/>{label}</button>{links[label]&&<a href={links[label]} target="_blank" rel="noreferrer">فتح الملف</a>}</div>)}</div>
          <label className="auth-field"><span>ملاحظة المراجعة (إلزامية عند الرفض)</span><textarea rows={3} value={note} onChange={e=>setNote(e.target.value)} placeholder="سبب الرفض أو المستند الناقص"/></label>
          <div className="admin-actions"><button className="primary-button" disabled={busy} onClick={()=>void review("verified")}><CheckCircle2 size={17}/> اعتماد المؤسسة</button><button className="secondary-button" disabled={busy} onClick={()=>void review("rejected")}><XCircle size={17}/> رفض</button></div>
        </div>}
      </>:<>
        <div className="admin-count">عدد السجلات المعروضة: <strong>{rows.length}</strong>{rows.length===100?" — تم عرض أحدث 100 سجل":""}</div>
        {rows.length===0?<div className="empty-state">لا توجد بيانات في هذا القسم حالياً.</div>:<div className="admin-v2-records">{rows.map((row,index)=><article className="admin-v2-record" key={String(row.id??index)}><div className="admin-v2-record-title"><strong>{String(row.title??row.organization_name??row.display_name??row.name_ar??row.action??row.reason??row.id??"سجل")}</strong><span>{formatValue("status",row.status??row.verification_status??row.role??"")}</span></div><dl>{Object.entries(row).filter(([key])=>!["id","title","organization_name","display_name","name_ar","action","reason"].includes(key)).slice(0,7).map(([key,value])=><div key={key}><dt>{labels[key]??key}</dt><dd>{formatValue(key,value)}</dd></div>)}</dl></article>)}</div>}
      </>}
    </>}
    {busy&&<p className="admin-v2-loading">جارٍ تحميل البيانات…</p>}
  </section>;
}
