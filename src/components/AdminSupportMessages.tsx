import { useCallback, useEffect, useState } from "react";
import { MessageCircle, RefreshCw, Send } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type Thread = { id:string; admin_id:string; participant_id:string; participant_role:string; subject:string; updated_at:string; participant_name?:string };
type Person = { id:string; display_name:string; role:string; city:string|null };

export default function AdminSupportMessages({ isAdmin, userId }: { isAdmin:boolean; userId:string }) {
  const [threads,setThreads]=useState<Thread[]>([]);
  const [people,setPeople]=useState<Person[]>([]);
  const [selected,setSelected]=useState("");
  const [messages,setMessages]=useState<{id:string;sender_id:string;body:string;created_at:string}[]>([]);
  const [search,setSearch]=useState("");
  const [target,setTarget]=useState("");
  const [targetPerson,setTargetPerson]=useState<Person|null>(null);
  const [draft,setDraft]=useState("");
  const [newMessage,setNewMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");

  const loadThreads=useCallback(async()=>{
    if(!supabase)return;
    setBusy(true);setError("");
    try{
      const column=isAdmin?"admin_id":"participant_id";
      const {data,error:e}=await supabase.from("admin_support_conversations")
        .select("id,admin_id,participant_id,participant_role,subject,updated_at")
        .eq(column,userId).order("updated_at",{ascending:false});
      if(e)throw e;
      let next=(data??[]) as Thread[];
      if(isAdmin&&next.length){
        const participantIds=[...new Set(next.map(thread=>thread.participant_id))];
        const {data:profiles,error:profilesError}=await supabase.from("profiles")
          .select("id,display_name").in("id",participantIds);
        if(profilesError)throw profilesError;
        const names=new Map((profiles??[]).map(profile=>[profile.id,profile.display_name]));
        next=next.map(thread=>({...thread,participant_name:names.get(thread.participant_id)||"مستخدم"}));
      }
      setThreads(next);
      setSelected(current=>next.some(t=>t.id===current)?current:"");
    }catch(cause){setError(toArabicError(cause,"تعذر تحميل رسائل الإدارة."));}
    finally{setBusy(false);}
  },[isAdmin,userId]);

  const loadMessages=useCallback(async()=>{
    if(!supabase||!selected){setMessages([]);return;}
    const {data,error:e}=await supabase.from("admin_support_messages")
      .select("id,sender_id,body,created_at").eq("conversation_id",selected)
      .order("created_at",{ascending:true}).limit(200);
    if(e){setError(toArabicError(e,"تعذر تحميل الرسائل."));return;}
    setMessages(data??[]);
  },[selected]);

  useEffect(()=>{void loadThreads();},[loadThreads]);
  useEffect(()=>{void loadMessages();},[loadMessages]);

  useEffect(()=>{
    if(!supabase||!isAdmin||search.trim().length<2){setPeople([]);return;}
      const client = supabase;
    let alive=true;
    const timer=window.setTimeout(async()=>{
      const term=search.trim();
      const {data,error:e}=await client.from("profiles")
        .select("id,display_name,role,city").neq("id",userId)
        .in("role",["job_seeker","employer"]).eq("is_active",true)
        .ilike("display_name",`%${term}%`).limit(15);
      if(alive){if(e)setError(toArabicError(e,"تعذر البحث عن المستخدمين."));else setPeople((data??[]) as Person[]);}
    },250);
    return()=>{alive=false;window.clearTimeout(timer);};
  },[isAdmin,search,userId]);

  const startThread=async(person:Person)=>{
    if(!supabase)return;
    const text=newMessage.trim();
    if(!text){setError("اكتب الرسالة التي تريد إرسالها أولاً.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      const {data,error:e}=await supabase.rpc("admin_start_support_conversation",{
        p_target_user_id:person.id,p_message:text
      });
      if(e)throw e;
      setNewMessage("");setSearch("");setTarget("");setTargetPerson(null);
      setNotice("تم إرسال الرسالة وفتح محادثة إدارية مجانية.");
      await loadThreads();
      if(data)setSelected(String(data));
    }catch(cause){setError(toArabicError(cause,"تعذر بدء المحادثة الإدارية."));}
    finally{setBusy(false);}
  };

  const send=async()=>{
    if(!supabase||!selected||!draft.trim())return;
    setBusy(true);setError("");setNotice("");
    try{
      const {error:e}=await supabase.from("admin_support_messages").insert({
        conversation_id:selected,sender_id:userId,body:draft.trim()
      });
      if(e)throw e;
      setDraft("");await loadMessages();await loadThreads();
    }catch(cause){setError(toArabicError(cause,"تعذر إرسال الرسالة."));}
    finally{setBusy(false);}
  };

  const active=threads.find(t=>t.id===selected);
  return <section className="admin-support-messages">
    <div className="admin-count">محادثات إدارية مجانية — لا تُخصم منها رسوم فتح التواصل أو حد الكلمات.</div>
    {error&&<p className="auth-error" role="alert">{error}</p>}
    {notice&&<p className="auth-success" role="status">{notice}</p>}
    {isAdmin&&<div className="admin-support-compose">
      <label className="auth-field"><span>البحث عن مؤسسة أو باحث عن عمل</span>
        <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="اكتب اسم المستخدم للبحث"/>
      </label>
      {people.map(person=><button type="button" className="verification-row" key={person.id}
        onClick={()=>{setTarget(person.id);setTargetPerson(person);setNotice("");}}>
        <strong>{person.display_name||"مستخدم"}</strong>
        <span>{person.role==="employer"?"مؤسسة":"باحث عن عمل"} · {person.city||"المدينة غير محددة"}</span>
      </button>)}
      {target&&<div className="verification-detail">
        <p>رسالة جديدة إلى: {targetPerson?.display_name||"المستخدم المحدد"}</p>
        <label className="auth-field"><span>نص الرسالة</span><textarea rows={3} value={newMessage} onChange={e=>setNewMessage(e.target.value)} placeholder="مثال: يرجى إكمال بيانات ملفك الشخصي أو تصحيح المعلومات الناقصة."/></label>
        <button className="primary-button" disabled={busy||!newMessage.trim()} onClick={()=>{if(targetPerson)void startThread(targetPerson);}}><Send size={16}/> إرسال وفتح المحادثة</button>
      </div>}
    </div>}
    <div className="admin-support-layout">
      {!selected ? <div className="admin-support-thread-list">
        <div className="admin-support-list-head"><strong>المحادثات</strong><button className="text-button" onClick={()=>void loadThreads()} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
        {threads.length===0?<div className="empty-state">لا توجد محادثات إدارية بعد.</div>:threads.map(thread=><button key={thread.id} className="verification-row" onClick={()=>setSelected(thread.id)}>
          <strong>{isAdmin?(thread.participant_name||"محادثة مع مستخدم"):"رسالة من إدارة المنصة"}</strong>
          <small>{new Date(thread.updated_at).toLocaleString("ar-YE")}</small>
        </button>)}
      </div> : <div className="admin-support-thread">
        <button type="button" className="text-button admin-support-back" onClick={()=>setSelected("")}>← العودة إلى قائمة المحادثات</button>
        {active?<><div className="admin-count"><MessageCircle size={16}/> {isAdmin?(active.participant_name||"مراسلة المستخدم"):"التواصل مع إدارة المنصة"} · مجانية</div>
          <div className="admin-support-history">{messages.map(message=><article key={message.id} className={message.sender_id===userId?"mine":"theirs"}>
            <p>{message.body}</p><small>{new Date(message.created_at).toLocaleString("ar-YE")}</small>
          </article>)}</div>
          <div className="admin-support-reply"><textarea rows={2} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="اكتب ردك هنا..."/><button className="primary-button" disabled={busy||!draft.trim()} onClick={()=>void send()}><Send size={16}/> إرسال</button></div>
        </>:<div className="empty-state">اختر محادثة لعرض الرسائل والرد عليها.</div>}
      </div>}
    </div>
  </section>;
}
