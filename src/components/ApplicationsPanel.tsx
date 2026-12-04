import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { ClipboardList, RefreshCw, CheckCircle2, XCircle, RotateCcw } from "lucide-react";

type Row = {
  id: string;
  job_id: string;
  applicant_id: string;
  status: string;
  created_at: string;
  job_title: string;
  city: string;
  employment_type: string;
};

const statusLabels: Record<string,string> = {
  submitted: "تم استلام الطلب",
  reviewing: "قيد المراجعة",
  shortlisted: "ضمن القائمة المختصرة",
  accepted: "مقبول",
  rejected: "غير مقبول",
  withdrawn: "منسحب"
};

export default function ApplicationsPanel({session}:{session:Session|null}) {
  const [role,setRole]=useState("");
  const [rows,setRows]=useState<Row[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");

  const load=useCallback(async()=>{
    if(!supabase||!session){setRows([]);return;}
    setBusy(true);setError("");
    try{
      const {data:profile,error:profileError}=await supabase.from("profiles").select("role").eq("id",session.user.id).single();
      if(profileError) throw profileError;
      setRole(profile.role);
      let jobRows:{id:string;title:string;city:string;employment_type:string}[]=[];
      if(profile.role==="employer"){
        const {data,error}=await supabase.from("jobs").select("id,title,city,employment_type").eq("employer_id",session.user.id);
        if(error) throw error;
        jobRows=data??[];
        if(jobRows.length===0){setRows([]);return;}
        const {data:apps,error:appsError}=await supabase.from("applications")
          .select("id,job_id,applicant_id,status,created_at").in("job_id",jobRows.map(job=>job.id)).order("created_at",{ascending:false});
        if(appsError) throw appsError;
        const byId=new Map(jobRows.map(job=>[job.id,job]));
        setRows((apps??[]).map(app=>({...app,job_title:byId.get(app.job_id)?.title??"وظيفة",city:byId.get(app.job_id)?.city??"",employment_type:byId.get(app.job_id)?.employment_type??""})));
      } else if(profile.role==="job_seeker"){
        const {data:apps,error:appsError}=await supabase.from("applications")
          .select("id,job_id,applicant_id,status,created_at").eq("applicant_id",session.user.id).order("created_at",{ascending:false});
        if(appsError) throw appsError;
        if(!apps?.length){setRows([]);return;}
        const {data:jobs,error:jobsError}=await supabase.from("jobs").select("id,title,city,employment_type").in("id",apps.map(app=>app.job_id));
        if(jobsError) throw jobsError;
        const byId=new Map((jobs??[]).map(job=>[job.id,job]));
        setRows(apps.map(app=>({...app,job_title:byId.get(app.job_id)?.title??"وظيفة غير متاحة",city:byId.get(app.job_id)?.city??"",employment_type:byId.get(app.job_id)?.employment_type??""})));
      }else{setRows([]);}
    }catch(cause){setError(cause instanceof Error?cause.message:"تعذر تحميل الطلبات.");}
    finally{setBusy(false);}
  },[session]);

  useEffect(()=>{void load();},[load]);

  const updateStatus=async(id:string,status:"reviewing"|"shortlisted"|"accepted"|"rejected"|"withdrawn")=>{
    if(!supabase)return;
    setBusy(true);setError("");setNotice("");
    const {error}=await supabase.from("applications").update({status,updated_at:new Date().toISOString()}).eq("id",id);
    if(error)setError(error.message);
    else{setNotice("تم تحديث حالة الطلب.");await load();}
    setBusy(false);
  };

  if(!session)return <div className="empty-panel"><ClipboardList size={34}/><h2>طلبات التقديم</h2><p>سجّل الدخول لمتابعة طلباتك أو مراجعة الطلبات الواردة لمؤسستك.</p></div>;

  return <section className="applications-panel">
    <div className="jobs-board-heading"><div><span className="section-kicker">متابعة الفرص</span><h2>{role==="employer"?"طلبات التقديم الواردة":"طلبات التقديم الخاصة بي"}</h2></div>
      <button className="text-button" onClick={()=>void load()} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
    <p className="profile-hint">{role==="employer"?"تظهر طلبات الوظائف التابعة لمؤسستك. لا تُعرض بيانات الاتصال الخاصة بالمتقدمين في هذه المرحلة.":"تابع حالة كل طلب أرسلته إلى جهة العمل."}</p>
    {error&&<p className="auth-error" role="alert">{error}</p>}
    {notice&&<p className="auth-success" role="status">{notice}</p>}
    {busy&&rows.length===0?<div className="empty-state">جارٍ تحميل الطلبات...</div>:rows.length===0?<div className="empty-state">لا توجد طلبات حالياً.</div>:rows.map(row=><article className="application-card" key={row.id}>
      <div><strong>{row.job_title}</strong><span>{row.city} · {row.employment_type}</span><small>{new Date(row.created_at).toLocaleDateString("ar-YE")}</small></div>
      <span className={"application-status status-"+row.status}>{statusLabels[row.status]??row.status}</span>
      {role==="employer"&&row.status!=="accepted"&&row.status!=="rejected"&&<div className="application-actions">
        {row.status==="submitted"&&<button className="text-button" disabled={busy} onClick={()=>void updateStatus(row.id,"reviewing")}>بدء المراجعة</button>}
        {(row.status==="submitted"||row.status==="reviewing")&&<button className="text-button" disabled={busy} onClick={()=>void updateStatus(row.id,"shortlisted")}>ترشيح</button>}
        <button className="text-button" disabled={busy} onClick={()=>void updateStatus(row.id,"accepted")}><CheckCircle2 size={15}/> قبول</button>
        <button className="text-button danger-text" disabled={busy} onClick={()=>void updateStatus(row.id,"rejected")}><XCircle size={15}/> رفض</button>
      </div>}
      {role==="job_seeker"&&(row.status==="submitted"||row.status==="reviewing")&&<button className="text-button" disabled={busy} onClick={()=>void updateStatus(row.id,"withdrawn")}><RotateCcw size={15}/> سحب الطلب</button>}
    </article>)}
  </section>;
}
