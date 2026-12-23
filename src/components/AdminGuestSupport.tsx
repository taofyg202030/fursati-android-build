import { useCallback, useEffect, useState } from "react";
import { MessageCircle, RefreshCw, Send } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type Thread={id:string;guest_name:string;updated_at:string};
type Message={id:string;sender_role:"guest"|"admin";body:string;created_at:string};
export default function AdminGuestSupport(){
 const [threads,setThreads]=useState<Thread[]>([]);
 const [selected,setSelected]=useState("");
 const [messages,setMessages]=useState<Message[]>([]);
 const [draft,setDraft]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const loadThreads=useCallback(async()=>{
  if(!supabase)return;
  const {data,error:e}=await supabase.rpc("admin_list_founder_guest_support");
  if(e){setError(toArabicError(e,"تعذر تحميل محادثات الزوار."));return;}
  const rows=(data??[]) as Thread[];setThreads(rows);
  setSelected(current=>rows.some(t=>t.id===current)?current:"");
 },[]);
 const loadMessages=useCallback(async()=>{
  if(!supabase||!selected){setMessages([]);return;}
  const {data,error:e}=await supabase.rpc("admin_get_founder_guest_support_messages",{p_thread_id:selected});
  if(e){setError(toArabicError(e,"تعذر تحميل الرسائل."));return;}
  setMessages((data??[]) as Message[]);
 },[selected]);
 useEffect(()=>{void loadThreads();},[loadThreads]);
 useEffect(()=>{void loadMessages();},[loadMessages]);
 const send=async()=>{
  if(!supabase||!selected||!draft.trim())return;
  setBusy(true);setError("");
  try{
   const {error:e}=await supabase.rpc("admin_send_founder_guest_support_message",{p_thread_id:selected,p_message:draft.trim()});
   if(e)throw e;setDraft("");await loadMessages();await loadThreads();
  }catch(cause){setError(toArabicError(cause,"تعذر إرسال الرد."));}
  finally{setBusy(false);}
 };
 const active=threads.find(t=>t.id===selected);
 return <section className="founder-admin-inbox">
  <div className="admin-count"><MessageCircle size={16}/> رسائل الزوار إلى منشئ التطبيق — مجانية بالكامل</div>
  {error&&<p className="auth-error" role="alert">{error}</p>}
  <div className="admin-support-layout">
   {!selected ? <div className="admin-support-thread-list">
    <div className="admin-support-list-head"><strong>الزوار</strong><button className="text-button" onClick={()=>void loadThreads()} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
    {threads.length===0?<div className="empty-state">لا توجد رسائل من الزوار حتى الآن.</div>:threads.map(thread=><button key={thread.id} className="verification-row" onClick={()=>setSelected(thread.id)}><strong>{thread.guest_name}</strong><small>{new Date(thread.updated_at).toLocaleString("ar-YE")}</small></button>)}
   </div> : <div className="admin-support-thread">
    <button type="button" className="text-button admin-support-back" onClick={()=>setSelected("")}>← العودة إلى قائمة الزوار</button>
    {active?<><div className="admin-count">محادثة مجانية مع: {active.guest_name}</div><div className="founder-support-history">{messages.map(message=><article key={message.id} className={message.sender_role==="admin"?"mine":"theirs"}><p>{message.body}</p><small>{new Date(message.created_at).toLocaleString("ar-YE")}</small></article>)}</div><div className="admin-support-reply"><textarea rows={2} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="اكتب ردك للزائر..."/><button className="primary-button" disabled={busy||!draft.trim()} onClick={()=>void send()}><Send size={16}/> إرسال الرد</button></div></>:<div className="empty-state">اختر رسالة زائر لعرضها والرد عليها.</div>}
   </div>}
  </div>
 </section>;
}
