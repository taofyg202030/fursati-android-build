import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import {
  ArrowRight, BriefcaseBusiness, CheckCircle2, ClipboardList, FileText,
  Flag, FolderTree, Mail, RefreshCw, ScrollText, ShieldCheck, Users,
  Wallet, XCircle
} from "lucide-react";

type SectionKey = "users" | "verification" | "jobs" | "requests" | "payments" | "revenue" | "reports" | "audit" | "categories" | "contact";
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
  {id:"jobs",label:"الوظائف",icon:BriefcaseBusiness,description:"الوظائف المنشورة وحالاتها"},
  {id:"requests",label:"الطلبات",icon:ClipboardList,description:"طلبات التقديم وطلبات الباحثين عن عمل"},
  {id:"payments",label:"المدفوعات",icon:Wallet,description:"طلبات الدفع والإيصالات وحالات التحقق"},
  {id:"revenue",label:"الإيرادات",icon:Wallet,description:"الإيرادات المؤكدة من عمليات الدفع الفعلية"},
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
  wallet_name:"المحفظة", wallet_account_number:"رقم حساب التحويل", wallet_beneficiary_name:"اسم المستفيد",
  payer_id:"صاحب عملية الدفع", employer_id:"صاحب الوظيفة", job_id:"رقم الوظيفة",
  seeker_request_id:"رقم طلب العمل", contact_unlock_id:"رقم طلب التواصل",
  employer_search_session_id:"رقم جلسة البحث", covers_other_share:"يشمل حصة الطرف الآخر",
  verified_at:"تاريخ تأكيد الدفع", receipt_number:"رقم الإيصال",
  review_note:"ملاحظة المراجعة", cover_message:"رسالة التقديم",
  action:"العملية", entity_type:"نوع السجل", entity_id:"رقم السجل المرتبط",
  actor_id:"منفذ العملية", actor_id_name:"اسم المنفذ", payer_id_name:"اسم صاحب الدفع",
  employer_id_name:"اسم صاحب الوظيفة", applicant_id_name:"اسم المتقدم",
  reporter_id_name:"اسم المبلّغ", target_user_id_name:"اسم الطرف الآخر",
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
  const [publicationReviews,setPublicationReviews]=useState<DataRow[]>([]);
  const [showUnpaidPayments,setShowUnpaidPayments]=useState(false);
  const [paymentPage,setPaymentPage]=useState(0),[paymentTotal,setPaymentTotal]=useState(0);
  const [paymentSearch,setPaymentSearch]=useState(""),[paymentStatus,setPaymentStatus]=useState("all");
  const [paymentFrom,setPaymentFrom]=useState(""),[paymentTo,setPaymentTo]=useState("");
  const [contactMessages,setContactMessages]=useState<DataRow[]>([]),[revenueTotal,setRevenueTotal]=useState(0);
  const [categoryDrafts,setCategoryDrafts]=useState<Record<string,string>>({});
  const [categoryParentDrafts,setCategoryParentDrafts]=useState<Record<string,string>>({});
  const [categorySearch,setCategorySearch]=useState("");
  const [categoryParentFilter,setCategoryParentFilter]=useState("all");
  const [categoryStatusFilter,setCategoryStatusFilter]=useState("all");
  const [categoryPage,setCategoryPage]=useState(0);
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
    const [u,v,j,c]=await Promise.all([
      supabase.from("profiles").select("id",{count:"exact",head:true}),
      supabase.from("employer_profiles").select("user_id",{count:"exact",head:true}).eq("verification_status","pending"),
      supabase.from("jobs").select("id",{count:"exact",head:true}).eq("status","published"),
      supabase.from("contact_unlocks").select("id",{count:"exact",head:true})
    ]);
    for(const x of [u,v,j,c])if(x.error)throw x.error;
    let revenue=0;
    for(let from=0;;from+=1000){
      const {data,error}=await supabase.from("payment_transactions").select("amount_yer")
        .eq("status","verified").order("created_at",{ascending:true}).range(from,from+999);
      if(error)throw error;
      revenue+=(data??[]).reduce((sum,item)=>sum+Number(item.amount_yer||0),0);
      if((data??[]).length<1000)break;
    }
    setSummary({users:u.count??0,pending:v.count??0,jobs:j.count??0,contacts:c.count??0,revenue});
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
    setBusy(true);setError("");setRows([]);setVerification([]);setContactMessages([]);setRevenueTotal(0);setSelected(null);
    try{
      const ok=await checkAdmin();if(!ok)throw new Error("هذه الصفحة مخصصة للمسؤول فقط.");
      if(key==="verification"){
        const {data,error:e}=await supabase.from("employer_profiles").select("user_id, organization_name, organization_type, description, identity_document_path, work_card_path, commercial_register_path, submitted_at, profiles!employer_profiles_user_id_fkey(display_name, city, email, phone_number)").eq("verification_status","pending").order("submitted_at",{ascending:true});
        if(e)throw e;setVerification((data??[]) as unknown as RequestRow[]);
      }else if(key==="requests"){
        const [apps,workRequests,paidReviews]=await Promise.all([
          supabase.from("applications").select("id, job_id, applicant_id, status, cover_message, created_at").order("created_at",{ascending:false}).limit(100),
          supabase.rpc("admin_list_job_seeker_requests"),
          supabase.rpc("admin_list_paid_publication_reviews")
        ]);
        if(apps.error)throw apps.error;if(workRequests.error)throw workRequests.error;if(paidReviews.error)throw paidReviews.error;
        setPublicationReviews((paidReviews.data??[]) as unknown as DataRow[]);
          const seekerRequestRows = (workRequests.data ?? []) as unknown as Record<string, unknown>[];
        const requestRows=[
          ...(apps.data??[]).map(row=>({...row,record_type:"طلب تقديم على وظيفة"})),
          ...seekerRequestRows.map(row=>({...row,title:String(row.profession_name ?? ""),record_type:"طلب باحث عن عمل"}))
        ].sort((a,b)=>Date.parse(String((b as DataRow).created_at ?? ""))-Date.parse(String((a as DataRow).created_at ?? ""))).slice(0,150) as DataRow[];
        setRows(await addProfileNames(requestRows,["applicant_id","user_id"]));
      }else if(key==="payments"){
        const pageSize=50;
        let query=supabase.from("payment_transactions")
          .select("id,payer_id,purpose,amount_yer,provider,provider_reference,wallet_name,wallet_account_number,wallet_beneficiary_name,receipt_number,review_note,status,verified_at,created_at",{count:"exact"})
          .order("created_at",{ascending:false})
          .range(paymentPage*pageSize,(paymentPage+1)*pageSize-1);
        if(paymentStatus!=="all")query=query.eq("status",paymentStatus);
        if(paymentFrom)query=query.gte("created_at",new Date(paymentFrom+"T00:00:00").toISOString());
        if(paymentTo){const end=new Date(paymentTo+"T00:00:00");end.setDate(end.getDate()+1);query=query.lt("created_at",end.toISOString());}
        const term=paymentSearch.trim().replace(/[,%()]/g," ");
        if(term){
          const {data:matchedProfiles,error:profileSearchError}=await supabase.from("profiles").select("id").ilike("display_name",`%${term}%`).limit(100);
          if(profileSearchError)throw profileSearchError;
          const clauses=[`purpose.ilike.%${term}%`,`provider_reference.ilike.%${term}%`,`wallet_name.ilike.%${term}%`,`wallet_account_number.ilike.%${term}%`,`wallet_beneficiary_name.ilike.%${term}%`];
          const matchedIds=(matchedProfiles??[]).map(profile=>profile.id);
          if(matchedIds.length)clauses.push(`payer_id.in.(${matchedIds.join(",")})`);
          query=query.or(clauses.join(","));
        }
        const {data,error:e,count}=await query;
        if(e)throw e;
        setPaymentTotal(count??0);
        setRows(await addProfileNames((data??[]) as unknown as DataRow[],["payer_id"]));
      }else if(key==="revenue"){
        const {data,error:e}=await supabase.from("payment_transactions")
          .select("id,payer_id,purpose,amount_yer,provider,provider_reference,wallet_name,wallet_account_number,wallet_beneficiary_name,receipt_number,status,verified_at,created_at")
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
        const {data:unlockRows,error:e}=await supabase.from("contact_unlocks")
          .select("id,requester_id,target_user_id,related_job_id,related_seeker_request_id,requester_paid,target_paid,requester_approved,target_approved,status,created_at")
          .order("created_at",{ascending:false}).limit(100);
        if(e)throw e;
        setRows(await addProfileNames((unlockRows??[]) as DataRow[],["requester_id","target_user_id"]));
        const unlockIds=(unlockRows??[]).map(row=>row.id);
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
        const specs:Record<Exclude<SectionKey,"verification"|"requests"|"revenue"|"contact">,{table:string;select:string;sort:string}> = {
          users:{table:"profiles",select:"id, display_name, role, city, email, phone_number, is_active, created_at",sort:"created_at"},
          jobs:{table:"jobs",select:"id, title, city, status, employment_type, employer_id, created_at",sort:"created_at"},
          payments:{table:"payment_transactions",select:"id, payer_id, purpose, amount_yer, provider, provider_reference, wallet_name, wallet_account_number, wallet_beneficiary_name, receipt_number, review_note, status, verified_at, created_at",sort:"created_at"},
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
          setRows(nameFields.length?await addProfileNames(sourceRows,nameFields):orderedRows);
      }
      setActive(key);
    }catch(cause){setError(toArabicError(cause,"تعذر تحميل بيانات هذا القسم."));}
    finally{setBusy(false);}
  },[checkAdmin,addProfileNames,paymentPage,paymentSearch,paymentStatus,paymentFrom,paymentTo]);
  const loadHome=useCallback(async()=>{
    setBusy(true);setError("");
    try{const ok=await checkAdmin();if(!ok)return;await loadSummary();setActive(null);}
    catch(cause){setError(toArabicError(cause,"تعذر تحميل لوحة الإدارة."));}
    finally{setBusy(false);}
  },[checkAdmin,loadSummary]);
  useEffect(()=>{void loadHome();},[loadHome]);
  useEffect(()=>{if(active==="payments")void loadSection("payments");},[active,paymentPage]);
  const categoryParents=rows.filter(row=>row.parent_id===null||row.parent_id===undefined);
  const categoryMatches=active==="categories"?rows.filter(row=>{
    const name=String(row.name_ar??"").toLocaleLowerCase("ar");
    const parentId=row.parent_id===null||row.parent_id===undefined?"root":String(row.parent_id);
    const parentName=String(rows.find(parent=>String(parent.id)===String(row.parent_id))?.name_ar??"");
    const term=categorySearch.trim().toLocaleLowerCase("ar");
    const searchMatch=!term||name.includes(term)||parentName.toLocaleLowerCase("ar").includes(term);
    const parentMatch=categoryParentFilter==="all"||(categoryParentFilter==="root"?parentId==="root":parentId===categoryParentFilter);
    const statusMatch=categoryStatusFilter==="all"||(categoryStatusFilter==="active"?row.is_active===true:row.is_active===false);
    return searchMatch&&parentMatch&&statusMatch;
  }):[];
  const categoryPageSize=20;
  const categoryPageCount=Math.max(1,Math.ceil(categoryMatches.length/categoryPageSize));
  const categoryNameCounts=rows.reduce<Record<string,number>>((counts,row)=>{
    const key=String(row.name_ar??"").trim().toLocaleLowerCase("ar");
    if(key)counts[key]=(counts[key]??0)+1;
    return counts;
  },{});
  const visibleRows=active==="categories"
    ?categoryMatches.slice(categoryPage*categoryPageSize,(categoryPage+1)*categoryPageSize)
    :active==="payments"&&!showUnpaidPayments
      ?rows.filter(row=>{
        const status=String(row.status??"").toLowerCase();
        const provider=String(row.provider??"").toLowerCase();
        const unpaid=["awaiting_payment","pending_payment","not_paid","unpaid","not_submitted"];
        return !unpaid.includes(status)&&!(status==="pending"&&provider!=="manual");
      })
      :rows;
  const paymentPageCount=Math.max(1,Math.ceil(paymentTotal/50));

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
  const reviewPaidPublication=async(itemType:string,itemId:string,decision:"approved"|"rejected")=>{
    if(!supabase)return;
    const reviewNote=decision==="rejected"?window.prompt("اكتب سبب رفض طلب النشر:")?.trim()??"":null;
    if(decision==="rejected"&&reviewNote!.length<3){setError("يجب كتابة سبب واضح لا يقل عن 3 أحرف.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      const {error:e}=await supabase.rpc("review_paid_publication",{p_item_type:itemType,p_item_id:itemId,p_decision:decision,p_note:reviewNote});
      if(e)throw e;
      setNotice(decision==="approved"?"تم اعتماد طلب النشر وإظهاره في المنصة.":"تم رفض طلب النشر.");
      await loadSection("requests");await loadSummary();
    }catch(cause){setError(toArabicError(cause,"تعذرت مراجعة طلب النشر المدفوع."));}
    finally{setBusy(false);}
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
        .select("id,payer_id,purpose,amount_yer,provider,provider_reference,wallet_name,wallet_account_number,wallet_beneficiary_name,receipt_number,review_note,status,verified_at,created_at,job_id")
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
  const updateCategoryParent=async(id:string,currentParentId:string)=>{
    if(!supabase)return;
    const nextParentId=categoryParentDrafts[id];
    if(!nextParentId||nextParentId===currentParentId){setNotice("لم يتغير التصنيف الرئيسي.");return;}
    if(nextParentId===id){setError("لا يمكن جعل المهنة تصنيفاً رئيسياً لنفسها.");return;}
    setBusy(true);setError("");setNotice("");
    const {error:e}=await supabase.from("job_categories").update({parent_id:nextParentId}).eq("id",id);
    if(e)setError(toArabicError(e,"تعذر نقل المهنة إلى التصنيف الرئيسي الجديد."));
    else{setNotice("تم تحديث التصنيف الرئيسي مع الاحتفاظ بالمهنة وبياناتها.");setCategoryParentDrafts(old=>({...old,[id]:nextParentId}));await loadSection("categories");}
    setBusy(false);
  };
  const toggleCategory=async(id:string,isActive:boolean)=>{
    if(!supabase)return;setBusy(true);setError("");setNotice("");
    const {error:e}=await supabase.from("job_categories").update({is_active:!isActive}).eq("id",id);
    if(e)setError(toArabicError(e,"تعذر تحديث التصنيف."));
    else{setNotice("تم تحديث حالة التصنيف.");await loadSection("categories");}
    setBusy(false);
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
        <div><strong>{summary.jobs.toLocaleString("ar-YE")}</strong><span>وظائف منشورة</span></div>
        <div><strong>{summary.contacts.toLocaleString("ar-YE")}</strong><span>طلبات التواصل</span></div>
      </div>
      <div className="admin-v2-menu">{sections.map(item=>{const Icon=item.icon;return <button key={item.id} onClick={()=>void loadSection(item.id)}><span className="admin-v2-icon"><Icon size={21}/></span><span className="admin-v2-menu-copy"><strong>{item.label}</strong><small>{item.description}</small></span><ArrowRight size={17}/></button>;})}</div>
    </>:<>
      <div className="admin-v2-section-head"><button onClick={()=>{setActive(null);setSelected(null);setError("");setNotice("");}}><ArrowRight size={17}/> رجوع للوحة الإدارة</button><h3>{activeSection?.label}</h3><p>{activeSection?.description}</p></div>
      {active==="contact"&&<div className="empty-state">تم نقل رسائل المستخدمين والزوار إلى تبويب «المحادثات» في القائمة الرئيسية.</div>}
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
        {active==="requests"&&<section className="admin-v2-publication-reviews">
          <h4>مراجعة طلبات النشر المدفوعة</h4>
          <p>تظهر هنا الطلبات التي تم تأكيد رسومها وتنتظر قرار الإدارة. توثيق المؤسسة شرط لنشر وظائفها، ولا يُشترط توثيق الباحث عن عمل لنشر طلبه.</p>
          {publicationReviews.length===0?<div className="empty-state">لا توجد طلبات نشر مدفوعة معلّقة.</div>:publicationReviews.map(item=><article className="admin-v2-record" key={String(item.item_id)}>
            <div className="admin-v2-record-title"><strong>{String(item.title??"طلب نشر")}</strong><span>{item.item_type==="job"?"وظيفة":"طلب باحث عن عمل"}</span></div>
            <dl><div><dt>المدينة</dt><dd>{String(item.city??"—")}</dd></div><div><dt>تاريخ الدفع</dt><dd>{formatValue("payment_verified_at",item.payment_verified_at)}</dd></div><div><dt>حالة توثيق المؤسسة</dt><dd>{item.item_type==="job"?(item.account_verified?"موثقة":"غير موثقة — لا يمكن نشر الوظيفة"):"غير مطلوب للباحث عن عمل"}</dd></div></dl>
            <div className="admin-actions"><button className="primary-button" disabled={busy||(item.item_type==="job"&&!item.account_verified)} onClick={()=>void reviewPaidPublication(String(item.item_type),String(item.item_id),"approved")}><CheckCircle2 size={16}/> اعتماد النشر</button><button className="secondary-button" disabled={busy} onClick={()=>void reviewPaidPublication(String(item.item_type),String(item.item_id),"rejected")}><XCircle size={16}/> رفض النشر</button></div>
          </article>)}
        </section>}
        {active==="revenue"&&<div className="admin-v2-revenue-total"><strong>{revenueTotal.toLocaleString("ar-YE")} ريال</strong><span>إجمالي الإيرادات المؤكدة</span></div>}
        {active==="payments"&&<section className="admin-payment-tools">
          <div className="admin-payment-filters">
            <label className="auth-field"><span>بحث بالاسم أو المرجع أو المحفظة</span><input value={paymentSearch} onChange={event=>{setPaymentSearch(event.target.value);setPaymentPage(0);}} placeholder="اسم صاحب الدفع أو مرجع التحويل"/></label>
            <label className="auth-field"><span>حالة الدفع</span><select value={paymentStatus} onChange={event=>{setPaymentStatus(event.target.value);setPaymentPage(0);}}><option value="all">كل الحالات</option><option value="verified">مؤكد</option><option value="pending">قيد الانتظار</option><option value="under_review">قيد المراجعة</option><option value="failed">فشل</option><option value="refunded">مسترد</option></select></label>
            <label className="auth-field"><span>من تاريخ</span><input type="date" value={paymentFrom} onChange={event=>{setPaymentFrom(event.target.value);setPaymentPage(0);}}/></label>
            <label className="auth-field"><span>إلى تاريخ</span><input type="date" value={paymentTo} onChange={event=>{setPaymentTo(event.target.value);setPaymentPage(0);}}/></label>
          </div>
          <div className="admin-actions"><button className="secondary-button" disabled={busy} onClick={()=>{setPaymentSearch("");setPaymentStatus("all");setPaymentFrom("");setPaymentTo("");setPaymentPage(0);}}>مسح عوامل التصفية</button><button className="primary-button" disabled={busy} onClick={()=>void loadSection("payments")}>تطبيق البحث والتصفية</button></div>
        </section>}
        {active==="categories"&&<section className="admin-payment-tools admin-category-tools">
          <div className="admin-payment-filters">
            <label className="auth-field"><span>بحث باسم المهنة أو التصنيف</span><input value={categorySearch} onChange={event=>{setCategorySearch(event.target.value);setCategoryPage(0);}} placeholder="اكتب اسم المهنة أو التصنيف"/></label>
            <label className="auth-field"><span>التصنيف الرئيسي</span><select value={categoryParentFilter} onChange={event=>{setCategoryParentFilter(event.target.value);setCategoryPage(0);}}><option value="all">كل التصنيفات</option><option value="root">التصنيفات الرئيسية فقط</option>{categoryParents.map(parent=><option key={String(parent.id)} value={String(parent.id)}>{String(parent.name_ar??"")}</option>)}</select></label>
            <label className="auth-field"><span>حالة النشاط</span><select value={categoryStatusFilter} onChange={event=>{setCategoryStatusFilter(event.target.value);setCategoryPage(0);}}><option value="all">كل الحالات</option><option value="active">نشط</option><option value="inactive">متوقف</option></select></label>
          </div>
          <div className="admin-actions"><button className="secondary-button" disabled={busy} onClick={()=>{setCategorySearch("");setCategoryParentFilter("all");setCategoryStatusFilter("all");setCategoryPage(0);}}>مسح البحث والتصفية</button><span className="admin-count">إجمالي المهن والتصنيفات: {rows.length.toLocaleString("ar-YE")} — نتائج مطابقة: {categoryMatches.length.toLocaleString("ar-YE")}</span></div>
        </section>}
        <div className="admin-count">عدد السجلات المعروضة: <strong>{visibleRows.length}</strong>{active==="categories"?` — إجمالي النتائج المطابقة: ${categoryMatches.length.toLocaleString("ar-YE")}`:active==="payments"?` — إجمالي النتائج المطابقة: ${paymentTotal.toLocaleString("ar-YE")} عملية`:rows.length===100?" — تم عرض أحدث 100 سجل":""}</div>
        {visibleRows.length===0?<div className="empty-state">لا توجد بيانات في هذا القسم حالياً.</div>:<div className="admin-v2-records">{visibleRows.map((row,index)=><article className="admin-v2-record" key={String(row.id??index)}><div className="admin-v2-record-title"><strong>{String(row.title??row.organization_name??row.display_name??row.profession_name??row.name_ar??(row.action?formatValue("action",row.action):undefined)??row.reason??(active==="payments"?"عملية دفع":active==="jobs"?"وظيفة": "سجل"))}</strong><span>{formatValue(row.status!==undefined?"status":row.verification_status!==undefined?"verification_status":row.role!==undefined?"role":"",row.status??row.verification_status??row.role??"")}</span></div>{active==="categories"&&<div className="admin-category-kind"><span>{row.parent_id===null||row.parent_id===undefined?"تصنيف رئيسي":"مهنة فرعية"}</span>{categoryNameCounts[String(row.name_ar??"").trim().toLocaleLowerCase("ar")]>1&&<span>اسم مكرر — يُراجع قبل الدمج</span>}{row.parent_id!==null&&row.parent_id!==undefined&&<span>التصنيف الرئيسي: {String(rows.find(parent=>String(parent.id)===String(row.parent_id))?.name_ar??"غير موجود")}</span>}</div>}<dl>{Object.entries(row).filter(([key])=>!["id","title","organization_name","display_name","name_ar","action","reason","slug","parent_id","sort_order","metadata","profession_fields"].includes(key)&&!key.endsWith("_id")).slice(0,16).map(([key,value])=><div key={key}><dt>{labels[key]??key.replace(/_/g," ")}</dt><dd>{formatValue(key,value)}</dd></div>)}</dl>
          {active==="payments"&&row.provider==="manual"&&(row.status==="pending"||row.status==="under_review")&&<div className="admin-payment-review">
            <label className="auth-field"><span>سبب الرفض (عند الرفض)</span><textarea rows={2} value={note} onChange={event=>setNote(event.target.value)} placeholder="اختياري عند القبول، مطلوب عند الرفض"/></label>
            <div className="admin-actions"><button className="primary-button" disabled={busy} onClick={()=>void reviewManualPayment(String(row.id),true)}><CheckCircle2 size={16}/> قبول الدفع وتفعيل الخدمة</button><button className="secondary-button" disabled={busy} onClick={()=>void reviewManualPayment(String(row.id),false)}><XCircle size={16}/> رفض الطلب</button></div>
          </div>}
          {active==="jobs"&&<div className="admin-actions"><button className="text-button" disabled={busy} onClick={()=>void viewJobPayments(String(row.id))}>عرض عمليات الدفع المرتبطة</button></div>}
          {active==="jobs"&&row.status==="published"&&<div className="admin-actions"><button className="secondary-button" disabled={busy} onClick={()=>void updateJobStatus(String(row.id),"paused")}>إيقاف مؤقت</button><button className="secondary-button" disabled={busy} onClick={()=>void updateJobStatus(String(row.id),"closed")}>إغلاق الوظيفة</button></div>}
          {active==="requests"&&row.record_type==="طلب باحث عن عمل"&&row.status==="published"&&<div className="admin-actions"><button className="secondary-button" disabled={busy} onClick={()=>void closeSeekerRequest(String(row.id))}>إغلاق طلب العمل</button></div>}
          {active==="requests"&&row.record_type==="طلب تقديم على وظيفة"&&row.status!=="rejected"&&row.status!=="withdrawn"&&row.status!=="accepted"&&<div className="admin-actions"><button className="text-button" disabled={busy} onClick={()=>void updateApplicationStatus(String(row.id),"reviewing")}>قيد المراجعة</button><button className="text-button" disabled={busy} onClick={()=>void updateApplicationStatus(String(row.id),"shortlisted")}>ترشيح</button><button className="text-button" disabled={busy} onClick={()=>void updateApplicationStatus(String(row.id),"accepted")}>قبول</button><button className="text-button danger-text" disabled={busy} onClick={()=>void updateApplicationStatus(String(row.id),"rejected")}>رفض</button></div>}
          {active==="reports"&&row.status!=="resolved"&&row.status!=="dismissed"&&<div className="admin-actions"><button className="text-button" disabled={busy} onClick={()=>void updateReportStatus(String(row.id),"reviewing")}>بدء المراجعة</button><button className="text-button" disabled={busy} onClick={()=>void updateReportStatus(String(row.id),"resolved")}>حل البلاغ</button><button className="text-button danger-text" disabled={busy} onClick={()=>void updateReportStatus(String(row.id),"dismissed")}>إغلاق دون إجراء</button></div>}
          {active==="categories"&&row.profession_fields!=null&&formatProfessionFields(row.profession_fields)!=="—"&&<p><strong>البيانات المطلوبة:</strong> {formatProfessionFields(row.profession_fields)}</p>}
          {active==="categories"&&row.parent_id!==null&&row.parent_id!==undefined&&<div className="admin-category-actions"><label className="auth-field"><span>نقل المهنة إلى تصنيف رئيسي</span><select value={categoryParentDrafts[String(row.id)]??String(row.parent_id)} onChange={event=>setCategoryParentDrafts(old=>({...old,[String(row.id)]:event.target.value}))}><option value="">اختر التصنيف الرئيسي</option>{categoryParents.map(parent=><option key={String(parent.id)} value={String(parent.id)}>{String(parent.name_ar??"")}</option>)}</select></label><button className="text-button" disabled={busy} onClick={()=>void updateCategoryParent(String(row.id),String(row.parent_id))}>حفظ التصنيف الرئيسي</button></div>}
          {active==="categories"&&<div className="admin-category-actions"><input className="admin-category-name-input" aria-label="اسم التصنيف" value={categoryDrafts[String(row.id)]??String(row.name_ar??"")} onChange={event=>setCategoryDrafts(old=>({...old,[String(row.id)]:event.target.value}))}/><div className="admin-actions"><button className="text-button" disabled={busy} onClick={()=>void updateCategoryName(String(row.id),String(row.name_ar??""))}>حفظ الاسم</button><button className="text-button" disabled={busy} onClick={()=>void toggleCategory(String(row.id),Boolean(row.is_active))}>{row.is_active?"إيقاف التصنيف":"تفعيل التصنيف"}</button></div></div>}
        </article>)}</div>}
        {active==="categories"&&categoryMatches.length>0&&<div className="admin-payment-pagination">
          <button className="secondary-button" disabled={busy||categoryPage===0} onClick={()=>setCategoryPage(value=>Math.max(0,value-1))}>السابق</button>
          <span>صفحة {(categoryPage+1).toLocaleString("ar-YE")} من {categoryPageCount.toLocaleString("ar-YE")}</span>
          <button className="secondary-button" disabled={busy||categoryPage+1>=categoryPageCount} onClick={()=>setCategoryPage(value=>Math.min(categoryPageCount-1,value+1))}>التالي</button>
        </div>}
        {active==="payments"&&<div className="admin-payment-pagination">
          <button className="secondary-button" disabled={busy||paymentPage===0} onClick={()=>setPaymentPage(value=>Math.max(0,value-1))}>السابق</button>
          <span>صفحة {(paymentPage+1).toLocaleString("ar-YE")} من {paymentPageCount.toLocaleString("ar-YE")}</span>
          <button className="secondary-button" disabled={busy||(paymentPage+1)>=paymentPageCount} onClick={()=>setPaymentPage(value=>Math.min(paymentPageCount-1,value+1))}>التالي</button>
          <button className="text-button" disabled={busy} onClick={()=>void loadSection("payments")}>تحميل الصفحة</button>
        </div>}
        {active==="payments"&&<div className="admin-actions" style={{marginTop:16}}><button className="secondary-button" disabled={busy} onClick={()=>setShowUnpaidPayments(value=>!value)}>{showUnpaidPayments?"إخفاء العمليات غير المدفوعة":"إظهار العمليات غير المدفوعة"}</button></div>}
        {active==="contact"&&contactMessages.length>0&&<section className="admin-v2-contact-messages"><h4>أحدث رسائل المحادثات</h4>{contactMessages.map(message=><article key={String(message.id)}><strong>المرسل: {String(message.sender_id_name??message.sender_id)}</strong><p>{String(message.body??(message.message_type==="image"?"مرفق صورة":"مرفق صوتي"))}</p><small>{formatValue("created_at",message.created_at)}</small></article>)}</section>}
      </>}
    </>}
    {busy&&<p className="admin-v2-loading">جارٍ تحميل البيانات…</p>}
  </section>;
}
