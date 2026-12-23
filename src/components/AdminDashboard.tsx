import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import AdminReferralCommissions from "./AdminReferralCommissions";
import { toArabicError } from "../lib/errorMessages";
import {
  ArrowRight, BriefcaseBusiness, CheckCircle2, ClipboardList, FileText,
  Flag, FolderTree, Mail, RefreshCw, ScrollText, ShieldCheck, Users,
  Wallet, XCircle
} from "lucide-react";

type SectionKey = "users" | "account_verification" | "verification" | "publication_review" | "jobs" | "requests" | "payments" | "revenue" | "reports" | "audit" | "categories" | "contact" | "referrals";
type DataRow = Record<string, unknown>;
type RequestRow = {
  user_id: string; organization_name: string; organization_type: string | null;
  description: string | null; identity_document_path: string | null; work_card_path: string | null;
  commercial_register_path: string | null; submitted_at: string | null;
  profiles: { display_name: string; city: string | null; email: string | null; phone_number: string | null } | null;
};
const sections: {id:SectionKey;label:string;icon:typeof Users;description:string}[] = [
  {id:"users",label:"المستخدمون",icon:Users,description:"حسابات المستخدمين وحالاتها"},
  {id:"account_verification",label:"توثيق حسابات الأشخاص",icon:Users,description:"مراجعة بيانات حساب الباحث عند التسجيل"},
  {id:"verification",label:"توثيق المؤسسات",icon:ShieldCheck,description:"مراجعة مستندات المؤسسات"},
  {id:"publication_review",label:"الموافقة على النشر",icon:ClipboardList,description:"طلبات ووظائف مدفوعة بانتظار موافقة الإدارة"},
  {id:"jobs",label:"الوظائف",icon:BriefcaseBusiness,description:"الوظائف المنشورة وحالاتها"},
  {id:"requests",label:"الطلبات",icon:ClipboardList,description:"طلبات التقديم وطلبات الباحثين عن عمل"},
  {id:"payments",label:"المدفوعات",icon:Wallet,description:"طلبات الدفع والإيصالات وحالات التحقق"},
  {id:"revenue",label:"الإيرادات",icon:Wallet,description:"الإيرادات المؤكدة من عمليات الدفع الفعلية"},
  {id:"referrals",label:"دعوات الأصدقاء والعمولات",icon:Wallet,description:"مراجعة عمولات الإحالة وكشوف الصرف الشهرية"},
  {id:"reports",label:"البلاغات",icon:Flag,description:"بلاغات المستخدمين والوظائف"},
  {id:"audit",label:"سجل التدقيق",icon:ScrollText,description:"سجل العمليات الإدارية والنظامية"},
  {id:"categories",label:"التصنيفات المهنية",icon:FolderTree,description:"المهن والتصنيفات المنشورة"},
  {id:"contact",label:"التواصل مع المؤسسات والمستخدمين",icon:Mail,description:"رسائل الإدارة المجانية ومتابعة طلبات التواصل المدفوعة"},
];
const labels: Record<string,string> = {
  id:"رقم السجل", display_name:"الاسم", role:"نوع الحساب", city:"المدينة",
  email:"البريد الإلكتروني", phone_number:"الهاتف", organization_name:"المؤسسة",
  verification_status:"حالة التوثيق", title:"العنوان", status:"الحالة",
  description:"الوصف", employment_type:"نوع العمل", created_at:"تاريخ الإنشاء",
  submitted_at:"تاريخ الإرسال", updated_at:"تاريخ آخر تحديث", amount_yer:"المبلغ (ريال)",
  purpose:"الغرض", provider:"وسيلة الدفع", provider_reference:"مرجع التحويل",
  wallet_name:"المحفظة", wallet_account_number:"رقم حساب التحويل",
  payer_id:"صاحب عملية الدفع", employer_id:"صاحب الوظيفة", job_id:"رقم الوظيفة",
  seeker_request_id:"رقم طلب العمل", contact_unlock_id:"رقم طلب التواصل",
  employer_search_session_id:"رقم جلسة البحث", covers_other_share:"يشمل حصة الطرف الآخر",
  verified_at:"تاريخ تأكيد الدفع", receipt_number:"رقم الإيصال",
  review_note:"ملاحظة المراجعة", cover_message:"رسالة التقديم",
  action:"العملية", entity_type:"نوع السجل", entity_id:"رقم السجل المرتبط",
  actor_id:"منفذ العملية", actor_id_name:"اسم المنفذ", payer_id_name:"اسم صاحب الدفع",
  employer_id_name:"اسم صاحب الوظيفة", applicant_id_name:"اسم المتقدم",
  reporter_id_name:"اسم المبلّغ", target_user_id_name:"اسم الطرف الآخر", requester_id_name:"اسم مقدم طلب التواصل",
  admin_review_status:"قرار الإدارة بشأن التواصل",admin_reviewed_at:"تاريخ قرار الإدارة",admin_reviewed_by_name:"المسؤول الذي راجع الطلب",admin_review_note:"سبب رفض التواصل",contact_request_ref:"مرجع طلب التواصل",
  reviewed_by_name:"اسم المسؤول المراجع", user_id_name:"اسم صاحب الطلب",
  reason:"سبب البلاغ", details:"التفاصيل", name_ar:"اسم التصنيف",
  requester_id:"مقدم الطلب", target_user_id:"المؤسسة أو الطرف الآخر",
  profession_slug:"رمز المهنة", work_shift:"فترة العمل", skills:"المهارات",
  bio:"نبذة مهنية", published_at:"تاريخ النشر", experience_years:"سنوات الخبرة",
  requester_paid:"حصة مقدم الطلب مدفوعة", target_paid:"حصة الطرف الآخر مدفوعة",
  requester_approved:"موافقة مقدم الطلب", target_approved:"موافقة الطرف الآخر",
  applicant_id:"مقدم الطلب", user_id:"صاحب الطلب", is_active:"الحساب نشط",
  registration_paid:"رسوم التسجيل مدفوعة", profession_name:"المهنة",
  record_type:"نوع الطلب", is_promoted:"الوظيفة مروّجة", promoted_until:"انتهاء الترويج",
  parent_id:"التصنيف الرئيسي", slug:"الرابط المختصر", sort_order:"ترتيب التصنيف",
  profession_fields:"متطلبات المهنة", resolved_at:"تاريخ المعالجة"
};
const formatProfessionFields = (value:unknown):string => {
  let parsed = value;
  if (typeof parsed === "string") {
    try { parsed = JSON.parse(parsed); }
    catch { return String(value).trim() || "—"; }
  }
  if (!Array.isArray(parsed)) {
    if (parsed && typeof parsed === "object") parsed = [parsed];
    else return "—";
  }
  return (parsed as unknown[]).map(item => {
    if (Array.isArray(item)) {
      const values = item.filter(v => typeof v === "string" || typeof v === "number").map(String);
      return values.find(v => /[\u0600-\u06FF]/.test(v)) ?? values[values.length - 1] ?? "";
    }
    if (item && typeof item === "object") {
      const field = item as Record<string, unknown>;
      const keys = ["label", "label_ar", "name_ar", "title_ar", "field_label", "arabic_label", "placeholder", "name", "title"];
      const label = keys.map(key => field[key]).find(v => (typeof v === "string" && /[\u0600-\u06FF]/.test(v)) || (typeof v === "number"));
      return label == null ? "حقل إضافي" : String(label);
    }
    return String(item ?? "");
  }).filter(Boolean).join("، ") || "—";
};

const formatValue = (key:string,value:unknown) => {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "نعم" : "لا";
  if (key.endsWith("_at") && typeof value === "string") return new Date(value).toLocaleString("ar-YE");
  if (key === "amount_yer") return Number(value).toLocaleString("ar-YE") + " ريال";
  if (key === "admin_review_status") {
    const states:Record<string,string>={pending:"بانتظار قرار الإدارة",approved:"موافقة الإدارة",rejected:"مرفوض من الإدارة",not_required:"لا يتطلب مراجعة"};
    return states[String(value)]??String(value);
  }
  if (key === "status" || key === "verification_status") {
    const statuses:Record<string,string> = {active:"نشط",inactive:"غير نشط",expired:"منتهي",awaiting_payment:"بانتظار الدفع",pending_payment:"بانتظار الدفع",not_paid:"غير مدفوع",paid:"مدفوع",completed:"مكتمل",cancelled:"ملغي",canceled:"ملغي",processing:"قيد التنفيذ",needs_review:"بحاجة إلى مراجعة",pending:"قيد الانتظار",under_review:"قيد المراجعة",verified:"مؤكد",failed:"فشل",refunded:"مسترد",published:"منشور",draft:"مسودة",paused:"متوقف مؤقتاً",closed:"مغلق",rejected:"مرفوض",submitted:"مرسل",reviewing:"قيد المراجعة",shortlisted:"ضمن القائمة المختصرة",accepted:"مقبول",withdrawn:"مسحوب",not_submitted:"لم يُرسل",available:"مفتوح",locked:"مقفل",resolved:"تم الحل",dismissed:"مغلق دون إجراء",open:"مفتوح"};
    return statuses[String(value)] ?? String(value);
  }
  if (key === "role") { const roles:Record<string,string> = {job_seeker:"باحث عن عمل",employer:"مؤسسة / صاحب عمل",admin:"مسؤول"}; return roles[String(value)] ?? String(value); }
  if (key === "provider") { const providers:Record<string,string> = {manual:"تحويل يدوي عبر المحافظ",esaalat:"إيصالات",jeeb:"جيب",alkuraimi:"الكريمي",jawali:"جوالي",one_cash:"ون كاش",floosak:"فلوسك"}; return providers[String(value)] ?? String(value); }
  if (key === "action") {
    const actions:Record<string,string> = {
      jobs_insert:"إضافة وظيفة",jobs_update:"تعديل وظيفة",jobs_delete:"حذف وظيفة",
      applications_insert:"استلام طلب تقديم",applications_update:"تحديث طلب تقديم",applications_delete:"حذف طلب تقديم",
      payment_transactions_insert:"إنشاء عملية دفع",payment_transactions_update:"تحديث عملية دفع",
      contact_unlocks_insert:"إنشاء طلب تواصل",contact_unlocks_update:"تحديث طلب تواصل",
      reports_insert:"إضافة بلاغ",reports_update:"معالجة بلاغ",job_categories_update:"تعديل تصنيف مهني",
      profiles_update:"تحديث حساب",employer_profiles_insert:"إرسال طلب توثيق مؤسسة",job_seeker_requests_insert:"إضافة طلب باحث عن عمل",job_seeker_requests_update:"تحديث طلب باحث عن عمل",job_seeker_requests_delete:"حذف طلب باحث عن عمل",employer_verification_submitted:"إرسال طلب توثيق",
      employer_verification_verified:"اعتماد مؤسسة",employer_verification_rejected:"رفض توثيق مؤسسة"
    };
    return actions[String(value)] ?? String(value);
  }
  if (key === "entity_type") {
    const entities:Record<string,string> = {jobs:"وظيفة",applications:"طلب تقديم",payment_transactions:"عملية دفع",contact_unlocks:"طلب تواصل",reports:"بلاغ",job_categories:"تصنيف مهني",job_seeker_requests:"طلب باحث عن عمل",profiles:"حساب",employer_profile:"ملف مؤسسة",employer_profiles:"ملف المؤسسة"};
    return entities[String(value)] ?? String(value);
  }
  if (key === "actor_role") return value==="service_role"?"النظام الآلي":value==="admin"?"المسؤول":value==="authenticated"?"مستخدم مسجل":String(value);
  if (key === "purpose") {
    const purposes:Record<string,string> = {contact_unlock:"فتح أو تجديد التواصل",job_publish:"نشر وظيفة",job_promote:"ترويج وظيفة",seeker_request_publish:"نشر طلب عمل",registration:"رسوم التسجيل",employer_search:"نشر بحث عن موظفين"};
    return purposes[String(value)] ?? String(value);
  }
  if (key === "profession_fields") return formatProfessionFields(value);
  if (Array.isArray(value)) return value.map(String).join("، ");
  if (typeof value === "object") return key === "metadata" ? "تفاصيل إضافية محفوظة في سجل التدقيق" : "تفاصيل محفوظة";
  return String(value);
};
export default function AdminDashboard() {
  const [allowed,setAllowed]=useState(false),[checked,setChecked]=useState(false),[,setAdminUserId]=useState("");
  const [active,setActive]=useState<SectionKey|null>(null);
  const [rows,setRows]=useState<DataRow[]>([]),[verification,setVerification]=useState<RequestRow[]>([]);
  const [accountReviews,setAccountReviews]=useState<DataRow[]>([]),[publicationReviews,setPublicationReviews]=useState<DataRow[]>([]);
  const [showUnpaidPayments,setShowUnpaidPayments]=useState(false);
  const [contactReviewNotes,setContactReviewNotes]=useState<Record<string,string>>({});
  const [contactMessages,setContactMessages]=useState<DataRow[]>([]),[revenueTotal,setRevenueTotal]=useState(0);
  const [categoryDrafts,setCategoryDrafts]=useState<Record<string,string>>({});
  const [summary,setSummary]=useState({users:0,pending:0,jobs:0,contacts:0,revenue:0});
  const [selected,setSelected]=useState<RequestRow|null>(null),[note,setNote]=useState("");
  const [links,setLinks]=useState<Record<string,string>>({});
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");

  const checkAdmin=useCallback(async()=>{
    if(!supabase)return false;
    const {data:userData,error:userError}=await supabase.auth.getUser(); if(userError)throw userError;
    if(!userData.user)throw new Error("يرجى تسجيل الدخول بحساب الإدارة.");
    setAdminUserId(userData.user.id);
    const {data:me,error:meError}=await supabase.from("profiles").select("role,is_active").eq("id",userData.user.id).single();
    if(meError)throw meError; const ok=me?.role==="admin"&&me?.is_active===true; setAllowed(ok);setChecked(true);return ok;
  },[]);
  const loadSummary=useCallback(async()=>{
    if(!supabase)return;
    const [u,v,pv,j,c]=await Promise.all([
      supabase.from("profiles").select("id",{count:"exact",head:true}),
      supabase.from("employer_profiles").select("user_id",{count:"exact",head:true}).eq("verification_status","pending"),
      supabase.from("profiles").select("id",{count:"exact",head:true}).eq("role","job_seeker").eq("verification_status","pending"),
      supabase.from("jobs").select("id",{count:"exact",head:true}).eq("status","published"),
      supabase.from("contact_unlocks").select("id",{count:"exact",head:true})
    ]);
    for(const x of [u,v,pv,j,c])if(x.error)throw x.error;
    let revenue=0;
    for(let from=0;;from+=1000){
      const {data,error}=await supabase.from("payment_transactions").select("amount_yer")
        .eq("status","verified").order("created_at",{ascending:true}).range(from,from+999);
      if(error)throw error;
      revenue+=(data??[]).reduce((sum,item)=>sum+Number(item.amount_yer||0),0);
      if((data??[]).length<1000)break;
    }
    setSummary({users:u.count??0,pending:(v.count??0)+(pv.count??0),jobs:j.count??0,contacts:c.count??0,revenue});
  },[]);
  const addProfileNames=useCallback(async(source:DataRow[],fields:string[])=>{
    if(!supabase||source.length===0)return source;
    const ids=Array.from(new Set(source.flatMap(row=>fields.map(field=>row[field])
      .filter((value):value is string=>typeof value==="string"&&value.length>0))));
    let names=new Map<string,string>();
    if(ids.length){
      const {data,error:e}=await supabase.from("profiles").select("id,display_name").in("id",ids);
      if(e)throw e;
      names=new Map((data??[]).map(profile=>[profile.id,profile.display_name]));
    }
    return source.map(row=>{
      const enriched={...row};
      for(const field of fields){
        const value=row[field];
        if(typeof value==="string")enriched[`${field}_name`]=names.get(value)??"غير متوفر";
      }
      return enriched;
    });
  },[]);
  const loadSection=useCallback(async(key:SectionKey)=>{
    if(!supabase)return;
    setBusy(true);setError("");setRows([]);setVerification([]);setAccountReviews([]);setPublicationReviews([]);setContactMessages([]);setRevenueTotal(0);setSelected(null);
    try{
      const ok=await checkAdmin();if(!ok)throw new Error("هذه الصفحة مخصصة للمسؤول فقط.");
      if(key==="referrals"){
        setRows([]);
      }else if(key==="account_verification"){
        const {data,error:e}=await supabase.rpc("admin_list_pending_job_seeker_profiles");
        if(e)throw e;setAccountReviews((data??[]) as DataRow[]);
      }else if(key==="publication_review"){
        const {data,error:e}=await supabase.rpc("admin_list_paid_publication_reviews");
        if(e)throw e;setPublicationReviews(await addProfileNames((data??[]) as DataRow[],["user_id"]));
      }else if(key==="verification"){
        const {data,error:e}=await supabase.from("employer_profiles").select("user_id, organization_name, organization_type, description, identity_document_path, work_card_path, commercial_register_path, submitted_at, profiles!employer_profiles_user_id_fkey(display_name, city, email, phone_number)").eq("verification_status","pending").order("submitted_at",{ascending:true});
        if(e)throw e;setVerification((data??[]) as unknown as RequestRow[]);
      }else if(key==="requests"){
        const [apps,workRequests]=await Promise.all([
          supabase.from("applications").select("id, job_id, applicant_id, status, cover_message, created_at").order("created_at",{ascending:false}).limit(100),
          supabase.rpc("admin_list_job_seeker_requests")
        ]);
        if(apps.error)throw apps.error;if(workRequests.error)throw workRequests.error;
          const seekerRequestRows = (workRequests.data ?? []) as unknown as Record<string, unknown>[];
        const requestRows=[
          ...(apps.data??[]).map(row=>({...row,record_type:"طلب تقديم على وظيفة"})),
          ...seekerRequestRows.map(row=>({...row,title:String(row.profession_name ?? ""),record_type:"طلب باحث عن عمل"}))
        ].sort((a,b)=>Date.parse(String((b as DataRow).created_at ?? ""))-Date.parse(String((a as DataRow).created_at ?? ""))).slice(0,150) as DataRow[];
        setRows(await addProfileNames(requestRows,["applicant_id","user_id"]));
      }else if(key==="revenue"){
        const {data,error:e}=await supabase.from("payment_transactions")
          .select("id,payer_id,purpose,amount_yer,provider,provider_reference,receipt_number,status,verified_at,created_at")
          .eq("status","verified").order("verified_at",{ascending:false}).limit(500);
        if(e)throw e;
        const paidRows=await addProfileNames((data??[]) as unknown as DataRow[],["payer_id"]);
        setRows(paidRows);
        let total=0;
        for(let from=0;;from+=1000){
          const {data:amountRows,error:amountError}=await supabase.from("payment_transactions")
            .select("amount_yer").eq("status","verified").order("created_at",{ascending:true}).range(from,from+999);
          if(amountError)throw amountError;
          total+=(amountRows??[]).reduce((sum,row)=>sum+Number(row.amount_yer||0),0);
          if((amountRows??[]).length<1000)break;
        }
        setRevenueTotal(total);
      }else if(key==="contact"){
        const [pendingUnlocks,otherUnlocks]=await Promise.all([
          supabase.from("contact_unlocks").select("id,requester_id,target_user_id,related_job_id,related_seeker_request_id,requester_paid,target_paid,requester_approved,target_approved,status,admin_review_status,admin_reviewed_at,admin_reviewed_by,admin_review_note,created_at")
            .eq("admin_review_status","pending").order("created_at",{ascending:true}).limit(500),
          supabase.from("contact_unlocks").select("id,requester_id,target_user_id,related_job_id,related_seeker_request_id,requester_paid,target_paid,requester_approved,target_approved,status,admin_review_status,admin_reviewed_at,admin_reviewed_by,admin_review_note,created_at")
            .neq("admin_review_status","pending").order("created_at",{ascending:false}).limit(100)
        ]);
        if(pendingUnlocks.error)throw pendingUnlocks.error;if(otherUnlocks.error)throw otherUnlocks.error;
        const unlockRows=[...(pendingUnlocks.data??[]),...(otherUnlocks.data??[])];
        const enrichedUnlocks=await addProfileNames(unlockRows as DataRow[],["requester_id","target_user_id","admin_reviewed_by"]);
        setRows(enrichedUnlocks.map(row=>({...row,contact_request_ref:String(row.id).slice(0,8)})));
        const unlockIds=unlockRows.map(row=>row.id);
        if(unlockIds.length){
          const {data:conversations,error:conversationError}=await supabase.from("conversations")
            .select("id,contact_unlock_id").in("contact_unlock_id",unlockIds);
          if(conversationError)throw conversationError;
          const conversationIds=(conversations??[]).map(row=>row.id);
          if(conversationIds.length){
            const {data:messages,error:messagesError}=await supabase.from("messages")
              .select("id,conversation_id,sender_id,body,message_type,created_at")
              .in("conversation_id",conversationIds).order("created_at",{ascending:false}).limit(100);
            if(messagesError)throw messagesError;
            setContactMessages(await addProfileNames((messages??[]) as DataRow[],["sender_id"]));
          }
        }
      }else{
        const specs:Record<Exclude<SectionKey,"verification"|"requests"|"revenue"|"contact"|"referrals">,{table:string;select:string;sort:string}> = {
          users:{table:"profiles",select:"id, display_name, role, city, email, phone_number, is_active, created_at",sort:"created_at"},
          jobs:{table:"jobs",select:"id, title, city, status, employment_type, employer_id, created_at",sort:"created_at"},
          payments:{table:"payment_transactions",select:"id, payer_id, purpose, amount_yer, provider, provider_reference, wallet_name, wallet_account_number, receipt_number, review_note, status, verified_at, contact_unlock_id, created_at",sort:"created_at"},
          reports:{table:"reports",select:"id, reporter_id, target_user_id, job_id, reason, details, status, reviewed_by, created_at, resolved_at",sort:"created_at"},
          audit:{table:"audit_logs",select:"id, actor_id, action, entity_type, entity_id, metadata, created_at",sort:"created_at"},
          categories:{table:"job_categories",select:"id, name_ar, slug, parent_id, is_active, sort_order, profession_fields",sort:"sort_order"},
        };
        const spec=specs[key as Exclude<SectionKey,"verification"|"requests"|"revenue"|"contact">];
        let query=supabase.from(spec.table).select(spec.select).order(spec.sort,{ascending:false}).limit(key==="payments"?500:100);
        if(key==="categories")query=supabase.from(spec.table).select(spec.select).order(spec.sort,{ascending:true}).limit(200);
        const {data,error:e}=await query;if(e)throw e;
        const sourceRows=(data??[]) as unknown as DataRow[];
        const nameFields=key==="jobs"?["employer_id"]:key==="payments"?["payer_id"]:
          key==="reports"?["reporter_id","target_user_id","reviewed_by"]:key==="audit"?["actor_id"]:[];
        const orderedRows=key==="categories"?[...sourceRows].sort((a,b)=>{
            const aChild=a.parent_id!==null&&a.parent_id!==undefined;
            const bChild=b.parent_id!==null&&b.parent_id!==undefined;
            if(aChild!==bChild)return aChild?1:-1;
            const parentName=(row:DataRow)=>String(sourceRows.find(parent=>String(parent.id)===String(row.parent_id))?.name_ar??"");
            const parentOrder=parentName(a).localeCompare(parentName(b),"ar");
            return parentOrder||Number(a.sort_order??0)-Number(b.sort_order??0);
          }):sourceRows;
          const namedRows=nameFields.length?await addProfileNames(sourceRows,nameFields):orderedRows;
           setRows(key==="payments"?namedRows.map(row=>({...row,contact_request_ref:row.contact_unlock_id?String(row.contact_unlock_id).slice(0,8):null})):namedRows);
      }
      setActive(key);
    }catch(cause){setError(toArabicError(cause,"تعذر تحميل بيانات هذا القسم."));}
    finally{setBusy(false);}
  },[checkAdmin,addProfileNames]);
  const loadHome=useCallback(async()=>{
    setBusy(true);setError("");
    try{const ok=await checkAdmin();if(!ok)return;await loadSummary();setActive(null);}
    catch(cause){setError(toArabicError(cause,"تعذر تحميل لوحة الإدارة."));}
    finally{setBusy(false);}
  },[checkAdmin,loadSummary]);
  useEffect(()=>{void loadHome();},[loadHome]);
  const visibleRows=active==="payments"&&!showUnpaidPayments
    ?rows.filter(row=>{
      const status=String(row.status??"").toLowerCase();
      const provider=String(row.provider??"").toLowerCase();
      const unpaid=["awaiting_payment","pending_payment","not_paid","unpaid","not_submitted"];
      return !unpaid.includes(status)&&!(status==="pending"&&provider!=="manual");
    })
    :rows;

  const openDocument=async(path:string|null,label:string)=>{
    if(!supabase||!path)return;
    const {data,error:e}=await supabase.storage.from("employer-verification").createSignedUrl(path,300);
    if(e){setError(toArabicError(e,"تعذر الوصول إلى المستند."));return;}
    setLinks(old=>({...old,[label]:data.signedUrl}));
  };
  const updateJobStatus=async(id:string,status:"paused"|"closed")=>{
    if(!supabase)return;setBusy(true);setError("");setNotice("");
    const {error:e}=await supabase.from("jobs").update({status,updated_at:new Date().toISOString()}).eq("id",id);
    if(e)setError(toArabicError(e,"تعذر تحديث حالة الوظيفة."));
    else{setNotice("تم تحديث حالة الوظيفة.");await loadSection("jobs");await loadSummary();}
    setBusy(false);
  };
  const updateApplicationStatus=async(id:string,status:"reviewing"|"shortlisted"|"accepted"|"rejected")=>{
    if(!supabase)return;setBusy(true);setError("");setNotice("");
    const {error:e}=await supabase.from("applications").update({status,updated_at:new Date().toISOString()}).eq("id",id);
    if(e)setError(toArabicError(e,"تعذر تحديث حالة الطلب."));
    else{setNotice("تم تحديث حالة طلب التقديم.");await loadSection("requests");}
    setBusy(false);
  };
  const closeSeekerRequest=async(id:string)=>{
    if(!supabase)return;
    setBusy(true);setError("");setNotice("");
    const {error:e}=await supabase.rpc("admin_close_job_seeker_request",{p_request_id:id});
    if(e)setError(toArabicError(e,"تعذر إغلاق طلب الباحث عن عمل."));
    else{setNotice("تم إغلاق طلب العمل وإشعار صاحبه مع الاحتفاظ بسجل الطلب.");await loadSection("requests");}
    setBusy(false);
  };
  const viewJobPayments=async(jobId:string)=>{
    if(!supabase)return;
    setBusy(true);setError("");setNotice("");
    try{
      const ok=await checkAdmin();if(!ok)throw new Error("هذه الصفحة مخصصة للمسؤول فقط.");
      const {data,error:e}=await supabase.from("payment_transactions")
        .select("id,payer_id,purpose,amount_yer,provider,provider_reference,wallet_name,wallet_account_number,receipt_number,review_note,status,verified_at,created_at,job_id")
        .eq("job_id",jobId).order("created_at",{ascending:false});
      if(e)throw e;
      setRows(await addProfileNames((data??[]) as DataRow[],["payer_id"]));
      setActive("payments");
      if(!(data??[]).length)setNotice("لا توجد عمليات دفع مرتبطة بهذه الوظيفة حتى الآن.");
    }catch(cause){setError(toArabicError(cause,"تعذر تحميل عمليات الدفع المرتبطة بالوظيفة."));}
    finally{setBusy(false);}
  };
  const reviewManualPayment=async(id:string,approve:boolean)=>{
    if(!supabase)return;
    if(!approve&&note.trim().length<3){setError("اكتب سبب رفض التحويل قبل تسجيل القرار.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      const {error:e}=await supabase.rpc("review_manual_wallet_payment",{
        p_payment_id:id,p_approve:approve,p_note:approve?null:note.trim()
      });
      if(e)throw e;
      setNote("");
      setNotice(approve?"تم اعتماد الدفع وتفعيل الخدمة المرتبطة به.":"تم رفض طلب الدفع وإشعار صاحبه.");
      await loadSection("payments");
      await loadSummary();
    }catch(cause){setError(toArabicError(cause,"تعذر مراجعة طلب الدفع اليدوي."));}
    finally{setBusy(false);}
  };
  const reviewContactUnlock=async(id:string,approve:boolean)=>{
    if(!supabase)return;
    const reason=contactReviewNotes[id]??"";
    if(!approve&&reason.trim().length<3){setError("اكتب سبب رفض طلب التواصل المحدد.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      const {error:e}=await supabase.rpc("admin_review_contact_unlock",{p_unlock_id:id,p_approve:approve,p_note:approve?null:reason.trim()});
      if(e)throw e;
      setContactReviewNotes(old=>({...old,[id]:""}));
      setNotice(approve?"تم اعتماد طلب التواصل المحدد فقط. لن تُفتح المحادثة إلا بعد اكتمال الدفع وموافقة الطرفين.":"تم رفض طلب التواصل المحدد فقط، وستبقى محادثته مغلقة.");
      await loadSection("contact");await loadSummary();
    }catch(cause){setError(toArabicError(cause,"تعذرت مراجعة طلب التواصل المحدد."));}
    finally{setBusy(false);}
  };
  const updateReportStatus=async(id:string,status:"reviewing"|"resolved"|"dismissed")=>{
    if(!supabase)return;setBusy(true);setError("");setNotice("");
    const {data:userData,error:userError}=await supabase.auth.getUser();
    if(userError||!userData.user){setError("تعذر التحقق من حساب المسؤول.");setBusy(false);return;}
    const {error:e}=await supabase.from("reports").update({
      status,reviewed_by:userData.user.id,
      resolved_at:status==="resolved"||status==="dismissed"?new Date().toISOString():null
    }).eq("id",id);
    if(e)setError(toArabicError(e,"تعذر تحديث البلاغ."));
    else{setNotice("تم تحديث حالة البلاغ.");await loadSection("reports");}
    setBusy(false);
  };
  const updateCategoryName=async(id:string,currentName:string)=>{
    if(!supabase)return;
    const nextName=(categoryDrafts[id]??currentName).trim();
    if(nextName.length<2||nextName.length>120){setError("اسم التصنيف يجب أن يكون بين حرفين و120 حرفاً.");return;}
    if(nextName===currentName){setNotice("لم يتغير اسم التصنيف.");return;}
    setBusy(true);setError("");setNotice("");
    const {error:e}=await supabase.from("job_categories").update({name_ar:nextName}).eq("id",id);
    if(e)setError(toArabicError(e,"تعذر حفظ اسم التصنيف."));
    else{setNotice("تم حفظ اسم التصنيف.");setCategoryDrafts(old=>({...old,[id]:nextName}));await loadSection("categories");}
    setBusy(false);
  };
  const toggleCategory=async(id:string,isActive:boolean)=>{
    if(!supabase)return;setBusy(true);setError("");setNotice("");
    const {error:e}=await supabase.from("job_categories").update({is_active:!isActive}).eq("id",id);
    if(e)setError(toArabicError(e,"تعذر تحديث التصنيف."));
    else{setNotice("تم تحديث حالة التصنيف.");await loadSection("categories");}
    setBusy(false);
  };
  const reviewAccount=async(userId:string,decision:"verified"|"rejected")=>{
    if(!supabase)return;
    if(decision==="rejected"&&note.trim().length<3){setError("اكتب ملاحظة واضحة عند رفض توثيق الحساب.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      const {error:e}=await supabase.rpc("review_job_seeker_profile",{p_user_id:userId,p_decision:decision,p_note:note.trim()||null});
      if(e)throw e;
      setNote("");setNotice(decision==="verified"?"تم توثيق حساب الشخص وإشعاره.":"تم رفض توثيق الحساب وإشعار صاحبه.");
      await loadSection("account_verification");
    }catch(cause){setError(toArabicError(cause,"تعذر حفظ قرار توثيق الحساب."));}
    finally{setBusy(false);}
  };
  const reviewPublication=async(itemType:string,itemId:string,decision:"approved"|"rejected")=>{
    if(!supabase)return;
    if(decision==="rejected"&&note.trim().length<3){setError("اكتب سبب رفض النشر بوضوح.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      const {error:e}=await supabase.rpc("review_paid_publication",{p_item_type:itemType,p_item_id:itemId,p_decision:decision,p_note:note.trim()||null});
      if(e)throw e;
      setNote("");setNotice(decision==="approved"?"تمت الموافقة على النشر وإشعار صاحبه.":"تم رفض النشر وإشعار صاحبه.");
      await loadSection("publication_review");
    }catch(cause){setError(toArabicError(cause,"تعذر حفظ قرار النشر."));}
    finally{setBusy(false);}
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
        <div><strong>{summary.pending.toLocaleString("ar-YE")}</strong><span>توثيقات بانتظار المراجعة</span></div>
        <div><strong>{summary.jobs.toLocaleString("ar-YE")}</strong><span>وظائف منشورة</span></div>
        <div><strong>{summary.contacts.toLocaleString("ar-YE")}</strong><span>طلبات التواصل</span></div>
      </div>
      <div className="admin-v2-menu">{sections.map(item=>{const Icon=item.icon;return <button key={item.id} onClick={()=>void loadSection(item.id)}><span className="admin-v2-icon"><Icon size={21}/></span><span className="admin-v2-menu-copy"><strong>{item.label}</strong><small>{item.description}</small></span><ArrowRight size={17}/></button>;})}</div>
    </>:<>
      <div className="admin-v2-section-head"><button onClick={()=>{setActive(null);setSelected(null);setError("");setNotice("");}}><ArrowRight size={17}/> رجوع للوحة الإدارة</button><h3>{activeSection?.label}</h3><p>{activeSection?.description}</p></div>
      {active==="contact"&&<div className="empty-state">تم نقل رسائل المستخدمين والزوار إلى تبويب «المحادثات» في القائمة الرئيسية.</div>}
      {active==="referrals"?<AdminReferralCommissions/>:active==="account_verification"?<>
        <div className="admin-count">حسابات أشخاص بانتظار مراجعة بياناتها: <strong>{accountReviews.length}</strong></div>
        {accountReviews.length===0?<div className="empty-state">لا توجد حسابات أشخاص بانتظار التوثيق حالياً.</div>:<div className="admin-v2-records">{accountReviews.map(row=><article className="admin-v2-record" key={String(row.user_id)}>
          <div className="admin-v2-record-title"><strong>{String(row.display_name||"اسم غير متوفر")}</strong><span>بانتظار التوثيق</span></div>
          <dl>{[["phone_number","الهاتف"],["email","البريد الإلكتروني"],["city","المدينة"],["created_at","تاريخ التسجيل"],["profession","المهنة"],["age","العمر"],["experience_years","سنوات الخبرة"],["previous_work","الخبرة السابقة"],["bio","النبذة المهنية"],["skills","المهارات"],["work_shift","فترة العمل"],["employment_type","نوع العمل"]].map(([key,label])=><div key={key}><dt>{label}</dt><dd>{formatValue(key,row[key])}</dd></div>)}</dl>
          <label className="auth-field"><span>ملاحظة المراجعة (إلزامية عند الرفض)</span><textarea rows={2} value={note} onChange={event=>setNote(event.target.value)} placeholder="ملاحظة لصاحب الحساب"/></label>
          <div className="admin-actions"><button className="primary-button" disabled={busy} onClick={()=>void reviewAccount(String(row.user_id),"verified")}><CheckCircle2 size={16}/> توثيق الحساب</button><button className="secondary-button" disabled={busy} onClick={()=>void reviewAccount(String(row.user_id),"rejected")}><XCircle size={16}/> رفض التوثيق</button></div>
        </article>)}</div>}
      </>:active==="publication_review"?<>
        <div className="admin-count">طلبات نشر مدفوعة بانتظار الموافقة: <strong>{publicationReviews.length}</strong></div>
        {publicationReviews.length===0?<div className="empty-state">لا توجد طلبات نشر مدفوعة بانتظار المراجعة.</div>:<div className="admin-v2-records">{publicationReviews.map(row=><article className="admin-v2-record" key={String(row.item_type)+String(row.item_id)}>
          <div className="admin-v2-record-title"><strong>{String(row.title||"طلب نشر")}</strong><span>{row.item_type==="job"?"وظيفة":"طلب باحث عن عمل"}</span></div>
          <dl><div><dt>صاحب الطلب</dt><dd>{String(row.organization_name||row.user_id_name||"—")}</dd></div><div><dt>المدينة</dt><dd>{String(row.city||"—")}</dd></div><div><dt>الوصف</dt><dd>{String(row.description||"—")}</dd></div><div><dt>تاريخ الطلب</dt><dd>{formatValue("created_at",row.created_at)}</dd></div><div><dt>تأكيد الدفع</dt><dd>{formatValue("verified_at",row.payment_verified_at)}</dd></div><div><dt>الحساب موثق</dt><dd>{row.account_verified?"نعم":"لا"}</dd></div></dl>
          <label className="auth-field"><span>ملاحظة (إلزامية عند الرفض)</span><textarea rows={2} value={note} onChange={event=>setNote(event.target.value)} placeholder="سبب الرفض أو ملاحظات المراجعة"/></label>
          <div className="admin-actions"><button className="primary-button" disabled={busy||row.account_verified!==true} onClick={()=>void reviewPublication(String(row.item_type),String(row.item_id),"approved")}><CheckCircle2 size={16}/> الموافقة على النشر</button><button className="secondary-button" disabled={busy} onClick={()=>void reviewPublication(String(row.item_type),String(row.item_id),"rejected")}><XCircle size={16}/> رفض النشر</button></div>
          {row.account_verified!==true&&<p className="profile-hint">لا يمكن الموافقة قبل توثيق حساب صاحب الطلب أو المؤسسة.</p>}
        </article>)}</div>}
      </>:active==="verification"?<>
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
        {active==="revenue"&&<div className="admin-v2-revenue-total"><strong>{revenueTotal.toLocaleString("ar-YE")} ريال</strong><span>إجمالي الإيرادات المؤكدة</span></div>}
        <div className="admin-count">عدد السجلات المعروضة: <strong>{visibleRows.length}</strong>{active==="payments"?" — الحد الأقصى 500 عملية":active==="contact"?" — حتى 500 طلب قيد المراجعة":rows.length===100?" — تم عرض أحدث 100 سجل":""}</div>
        {visibleRows.length===0?<div className="empty-state">لا توجد بيانات في هذا القسم حالياً.</div>:<div className="admin-v2-records">{visibleRows.map((row,index)=><article className="admin-v2-record" key={String(row.id??index)}><div className="admin-v2-record-title"><strong>{String(row.title??row.organization_name??row.display_name??row.profession_name??row.name_ar??(row.action?formatValue("action",row.action):undefined)??(active==="contact"&&row.contact_request_ref?"طلب تواصل "+String(row.contact_request_ref):undefined)??row.reason??(active==="payments"?"عملية دفع":active==="jobs"?"وظيفة": "سجل"))}</strong><span>{formatValue(active==="contact"&&row.admin_review_status!==undefined?"admin_review_status":row.status!==undefined?"status":row.verification_status!==undefined?"verification_status":row.role!==undefined?"role":"",active==="contact"?(row.admin_review_status??row.status):(row.status??row.verification_status??row.role??""))}</span></div>{active==="categories"&&<div className="admin-category-kind"><span>{row.parent_id===null||row.parent_id===undefined?"تصنيف رئيسي":"مهنة فرعية"}</span>{row.parent_id!==null&&row.parent_id!==undefined&&<span>التصنيف الرئيسي: {String(rows.find(parent=>String(parent.id)===String(row.parent_id))?.name_ar??"غير موجود")}</span>}</div>}<dl>{Object.entries(row).filter(([key])=>!["id","title","organization_name","display_name","name_ar","action","reason","slug","parent_id","sort_order","metadata"].includes(key)&&!key.endsWith("_id")).slice(0,16).map(([key,value])=><div key={key}><dt>{labels[key]??key.replace(/_/g," ")}</dt><dd>{formatValue(key,value)}</dd></div>)}</dl>
          {active==="contact"&&row.admin_review_status==="pending"&&row.status==="locked"&&<div className="admin-payment-review">
            <p><strong>طلب تواصل مستقل — {String(row.contact_request_ref??"")}</strong></p>
            <label className="auth-field"><span>سبب الرفض (مطلوب عند الرفض)</span><textarea rows={2} value={contactReviewNotes[String(row.id)]??""} onChange={event=>setContactReviewNotes(old=>({...old,[String(row.id)]:event.target.value}))} placeholder="سبب رفض هذا الطلب فقط"/></label>
            <div className="admin-actions"><button className="primary-button" disabled={busy} onClick={()=>void reviewContactUnlock(String(row.id),true)}><CheckCircle2 size={16}/> قبول طلب التواصل المحدد</button><button className="secondary-button" disabled={busy} onClick={()=>void reviewContactUnlock(String(row.id),false)}><XCircle size={16}/> رفض هذا الطلب فقط</button></div>
          </div>}
          {active==="payments"&&row.provider==="manual"&&(row.status==="pending"||row.status==="under_review")&&<div className="admin-payment-review">
            <label className="auth-field"><span>سبب الرفض (عند الرفض)</span><textarea rows={2} value={note} onChange={event=>setNote(event.target.value)} placeholder="اختياري عند القبول، مطلوب عند الرفض"/></label>
            <div className="admin-actions"><button className="primary-button" disabled={busy} onClick={()=>void reviewManualPayment(String(row.id),true)}><CheckCircle2 size={16}/>{row.purpose==="contact_unlock"?"قبول الحوالة لهذا الطلب فقط":"قبول الدفع وتفعيل الخدمة"}</button><button className="secondary-button" disabled={busy} onClick={()=>void reviewManualPayment(String(row.id),false)}><XCircle size={16}/> رفض عملية الدفع المحددة</button></div>
          </div>}
          {active==="jobs"&&<div className="admin-actions"><button className="text-button" disabled={busy} onClick={()=>void viewJobPayments(String(row.id))}>عرض عمليات الدفع المرتبطة</button></div>}
          {active==="jobs"&&row.status==="published"&&<div className="admin-actions"><button className="secondary-button" disabled={busy} onClick={()=>void updateJobStatus(String(row.id),"paused")}>إيقاف مؤقت</button><button className="secondary-button" disabled={busy} onClick={()=>void updateJobStatus(String(row.id),"closed")}>إغلاق الوظيفة</button></div>}
          {active==="requests"&&row.record_type==="طلب باحث عن عمل"&&row.status==="published"&&<div className="admin-actions"><button className="secondary-button" disabled={busy} onClick={()=>void closeSeekerRequest(String(row.id))}>إغلاق طلب العمل</button></div>}
          {active==="requests"&&row.record_type==="طلب تقديم على وظيفة"&&row.status!=="rejected"&&row.status!=="withdrawn"&&row.status!=="accepted"&&<div className="admin-actions"><button className="text-button" disabled={busy} onClick={()=>void updateApplicationStatus(String(row.id),"reviewing")}>قيد المراجعة</button><button className="text-button" disabled={busy} onClick={()=>void updateApplicationStatus(String(row.id),"shortlisted")}>ترشيح</button><button className="text-button" disabled={busy} onClick={()=>void updateApplicationStatus(String(row.id),"accepted")}>قبول</button><button className="text-button danger-text" disabled={busy} onClick={()=>void updateApplicationStatus(String(row.id),"rejected")}>رفض</button></div>}
          {active==="reports"&&row.status!=="resolved"&&row.status!=="dismissed"&&<div className="admin-actions"><button className="text-button" disabled={busy} onClick={()=>void updateReportStatus(String(row.id),"reviewing")}>بدء المراجعة</button><button className="text-button" disabled={busy} onClick={()=>void updateReportStatus(String(row.id),"resolved")}>حل البلاغ</button><button className="text-button danger-text" disabled={busy} onClick={()=>void updateReportStatus(String(row.id),"dismissed")}>إغلاق دون إجراء</button></div>}
          {active==="categories"&&row.profession_fields!=null&&formatProfessionFields(row.profession_fields)!=="—"&&<p><strong>البيانات المطلوبة:</strong> {formatProfessionFields(row.profession_fields)}</p>}
          {active==="categories"&&<div className="admin-category-actions"><input className="admin-category-name-input" aria-label="اسم التصنيف" value={categoryDrafts[String(row.id)]??String(row.name_ar??"")} onChange={event=>setCategoryDrafts(old=>({...old,[String(row.id)]:event.target.value}))}/><div className="admin-actions"><button className="text-button" disabled={busy} onClick={()=>void updateCategoryName(String(row.id),String(row.name_ar??""))}>حفظ الاسم</button><button className="text-button" disabled={busy} onClick={()=>void toggleCategory(String(row.id),Boolean(row.is_active))}>{row.is_active?"إيقاف التصنيف":"تفعيل التصنيف"}</button></div></div>}
        </article>)}</div>}
        {active==="payments"&&<div className="admin-actions" style={{marginTop:16}}><button className="secondary-button" disabled={busy} onClick={()=>setShowUnpaidPayments(value=>!value)}>{showUnpaidPayments?"إخفاء العمليات غير المدفوعة":"إظهار العمليات غير المدفوعة"}</button></div>}
        {active==="contact"&&contactMessages.length>0&&<section className="admin-v2-contact-messages"><h4>أحدث رسائل المحادثات</h4>{contactMessages.map(message=><article key={String(message.id)}><strong>المرسل: {String(message.sender_id_name??message.sender_id)}</strong><p>{String(message.body??(message.message_type==="image"?"مرفق صورة":"مرفق صوتي"))}</p><small>{formatValue("created_at",message.created_at)}</small></article>)}</section>}
      </>}
    </>}
    {busy&&<p className="admin-v2-loading">جارٍ تحميل البيانات…</p>}
  </section>;
}
