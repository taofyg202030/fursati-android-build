import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { MessageCircle, RefreshCw, Send } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type Message = { id:string; sender_role:"guest"|"admin"; body:string; created_at:string };
const tokenFor = (key:string) => {
  const storageKey = `fursati-founder-token-${key}`;
  let token = localStorage.getItem(storageKey);
  if (!token) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    token = Array.from(bytes, value => value.toString(16).padStart(2,"0")).join("");
    localStorage.setItem(storageKey, token);
  }
  return token;
};

export default function FounderSupport({ session }: { session:Session|null }) {
  const identity = session?.user.id ?? "visitor";
  const [token] = useState(() => tokenFor(identity));
  const [threadId,setThreadId] = useState(() => localStorage.getItem(`fursati-founder-thread-${identity}`) ?? "");
  const [name,setName] = useState("");
  const [draft,setDraft] = useState("");
  const [messages,setMessages] = useState<Message[]>([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");

  useEffect(() => {
    if (!session || !supabase) return;
    let alive = true;
    void supabase.from("profiles").select("display_name").eq("id",session.user.id).maybeSingle()
      .then(({data}) => { if(alive && data?.display_name) setName(data.display_name); });
    return () => { alive=false; };
  },[session]);

  const load = useCallback(async () => {
    if (!supabase || !threadId) return;
    const {data,error:e} = await supabase.rpc("guest_get_founder_support_messages",{
      p_thread_id:threadId,p_guest_token:token
    });
    if(e){setError(toArabicError(e,"تعذر تحميل محادثة الدعم."));return;}
    setMessages((data??[]) as Message[]);
  },[threadId,token]);

  useEffect(() => { void load(); },[load]);

  const send = async () => {
    if(!supabase) return;
    if(name.trim().length<2){setError("أدخل اسمك أولاً.");return;}
    if(!draft.trim()){setError("اكتب رسالتك أولاً.");return;}
    setBusy(true);setError("");setNotice("");
    try{
      if(!threadId){
        const {data,error:e}=await supabase.rpc("guest_start_founder_support",{
          p_guest_name:name.trim(),p_guest_token:token,p_message:draft.trim()
        });
        if(e)throw e;
        const id=String(data);
        setThreadId(id);
        localStorage.setItem(`fursati-founder-thread-${identity}`,id);
        setDraft("");
        setNotice("وصلت رسالتك إلى منشئ التطبيق. هذه المحادثة مجانية.");
        const {data:rows,error:loadError}=await supabase.rpc("guest_get_founder_support_messages",{p_thread_id:id,p_guest_token:token});
        if(loadError)throw loadError;
        setMessages((rows??[]) as Message[]);
      }else{
        const {error:e}=await supabase.rpc("guest_send_founder_support_message",{
          p_thread_id:threadId,p_guest_token:token,p_message:draft.trim()
        });
        if(e)throw e;
        setDraft("");await load();
      }
    }catch(cause){setError(toArabicError(cause,"تعذر إرسال الرسالة. حاول مرة أخرى."));}
    finally{setBusy(false);}
  };

  return <section className="founder-support">
    <div className="founder-support-heading"><MessageCircle size={19}/><div><strong>تواصل مع منشئ التطبيق مجانًا</strong><p>متاح للمسجلين والزوار دون رسوم أو حد للكلمات.</p></div></div>
    {!session&&<label className="auth-field"><span>اسمك</span><input value={name} onChange={e=>setName(e.target.value)} placeholder="اكتب اسمك للتعريف بك" maxLength={120}/></label>}
    {error&&<p className="auth-error" role="alert">{error}</p>}
    {notice&&<p className="auth-success" role="status">{notice}</p>}
    {threadId&&<><div className="founder-support-tools"><span>محادثتك مع منشئ التطبيق</span><button className="text-button" onClick={()=>void load()}><RefreshCw size={14}/> تحديث الردود</button></div><div className="founder-support-history">
      {messages.map(message=><article key={message.id} className={message.sender_role==="guest"?"mine":"theirs"}><p>{message.body}</p><small>{new Date(message.created_at).toLocaleString("ar-YE")}</small></article>)}
      {messages.length===0&&<div className="empty-state">اكتب رسالتك لبدء التواصل.</div>}
    </div></>}
    <label className="auth-field"><span>{threadId?"اكتب ردك":"رسالتك إلى منشئ التطبيق"}</span><textarea rows={3} value={draft} onChange={e=>setDraft(e.target.value)} placeholder="اكتب رسالتك هنا..."/></label>
    <button className="primary-button" disabled={busy||!draft.trim()||(!session&&name.trim().length<2)} onClick={()=>void send()}><Send size={16}/>{busy?"جارٍ الإرسال...":"إرسال الرسالة مجانًا"}</button>
  </section>;
}
