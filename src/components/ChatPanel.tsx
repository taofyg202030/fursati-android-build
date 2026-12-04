import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { MessageCircle, RefreshCw, Send, LockKeyhole } from "lucide-react";

type Conversation = {
  id: string;
  contact_unlock_id: string;
  word_limit: number;
  is_open: boolean;
  created_at: string;
  contact_unlock: {
    requester_id: string;
    target_user_id: string;
    related_job_id: string;
    requester_paid: boolean;
    target_paid: boolean;
    requester_approved: boolean;
    target_approved: boolean;
    status: string;
  } | null;
  job_title: string;
  other_name: string;
};
type Message = { id: string; conversation_id: string; sender_id: string; body: string; created_at: string };

export default function ChatPanel({ session }: { session: Session | null }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadConversations = useCallback(async () => {
    if (!supabase || !session) { setConversations([]); return; }
    setBusy(true); setError("");
    try {
      const { data: memberships, error: membershipError } = await supabase
        .from("conversation_members").select("conversation_id").eq("user_id", session.user.id);
      if (membershipError) throw membershipError;
      const ids = (memberships ?? []).map(item => item.conversation_id);
      if (!ids.length) { setConversations([]); setSelected(""); return; }
      const { data: rows, error: conversationError } = await supabase
        .from("conversations").select("id,contact_unlock_id,word_limit,is_open,created_at")
        .in("id", ids).order("created_at", { ascending: false });
      if (conversationError) throw conversationError;
      const unlockIds = (rows ?? []).map(row => row.contact_unlock_id);
      const { data: unlocks, error: unlockError } = await supabase.from("contact_unlocks")
        .select("id,requester_id,target_user_id,related_job_id,requester_paid,target_paid,requester_approved,target_approved,status")
        .in("id", unlockIds);
      if (unlockError) throw unlockError;
      const userIds = [...new Set((unlocks ?? []).flatMap(u => [u.requester_id, u.target_user_id]).filter(id => id !== session.user.id))];
      const jobIds = [...new Set((unlocks ?? []).map(u => u.related_job_id).filter(Boolean))];
      const [{ data: profiles, error: profilesError }, { data: jobs, error: jobsError }] = await Promise.all([
        userIds.length ? supabase.from("profiles").select("id,display_name").in("id", userIds) : Promise.resolve({ data: [], error: null }),
        jobIds.length ? supabase.from("jobs").select("id,title").in("id", jobIds) : Promise.resolve({ data: [], error: null })
      ]);
      if (profilesError) throw profilesError;
      if (jobsError) throw jobsError;
      const unlockMap = new Map((unlocks ?? []).map(u => [u.id, u]));
      const profileMap = new Map((profiles ?? []).map(p => [p.id, p.display_name]));
      const jobMap = new Map((jobs ?? []).map(j => [j.id, j.title]));
      const mapped = (rows ?? []).map(row => {
        const unlock = unlockMap.get(row.contact_unlock_id) ?? null;
        const otherId = unlock ? (unlock.requester_id === session.user.id ? unlock.target_user_id : unlock.requester_id) : "";
        return { ...row, contact_unlock: unlock, other_name: profileMap.get(otherId) || "مستخدم", job_title: unlock ? jobMap.get(unlock.related_job_id) || "طلب عمل" : "محادثة" };
      });
      setConversations(mapped);
      setSelected(current => mapped.some(row => row.id === current) ? current : mapped[0]?.id ?? "");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحميل المحادثات."); }
    finally { setBusy(false); }
  }, [session]);

  const loadMessages = useCallback(async () => {
    if (!supabase || !selected) { setMessages([]); return; }
    const { data, error } = await supabase.from("messages")
      .select("id,conversation_id,sender_id,body,created_at")
      .eq("conversation_id", selected).order("created_at", { ascending: true }).limit(300);
    if (error) setError(error.message);
    else setMessages(data ?? []);
  }, [selected]);

  useEffect(() => { void loadConversations(); }, [loadConversations]);
  useEffect(() => { void loadMessages(); }, [loadMessages]);

  const sendMessage = async () => {
    if (!supabase || !session || !selected || !draft.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error } = await supabase.from("messages").insert({
        conversation_id: selected, sender_id: session.user.id, body: draft.trim()
      });
      if (error) throw error;
      setDraft("");
      await loadMessages();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إرسال الرسالة."); }
    finally { setBusy(false); }
  };

  if (!session) return <div className="empty-panel"><MessageCircle size={34}/><h2>المحادثات</h2><p>سجّل الدخول لعرض محادثاتك.</p></div>;

  const active = conversations.find(item => item.id === selected);
  const canSend = !!active?.is_open && !!active.contact_unlock?.requester_paid &&
    !!active.contact_unlock?.target_paid && !!active.contact_unlock?.requester_approved &&
    !!active.contact_unlock?.target_approved;

  return <section className="chat-panel">
    <div className="jobs-board-heading"><div><span className="section-kicker">التواصل الآمن</span><h2>محادثاتي</h2></div>
      <button className="text-button" onClick={() => { void loadConversations(); void loadMessages(); }} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {!conversations.length ? <div className="empty-state">{busy ? "جارٍ تحميل المحادثات..." : "لا توجد محادثات مفتوحة حتى الآن. تظهر المحادثة بعد اكتمال الدفع وموافقة الطرفين."}</div> :
      <div className="chat-layout">
        <div className="chat-list">{conversations.map(item => <button key={item.id}
          className={selected === item.id ? "chat-list-item selected" : "chat-list-item"} onClick={() => setSelected(item.id)}>
          <strong>{item.other_name}</strong><span>{item.job_title}</span>
          <small>{item.is_open ? "محادثة مفتوحة" : "بانتظار اكتمال الشروط"}</small>
        </button>)}</div>
        {active && <div className="chat-window">
          <div className="chat-window-heading"><div><strong>{active.other_name}</strong><span>{active.job_title}</span></div>
            <small>{active.word_limit} كلمة لكل رسالة</small></div>
          {!canSend && <div className="chat-locked"><LockKeyhole size={18}/> المحادثة مقفلة حتى تأكيد دفع الطرفين وموافقتهما.</div>}
          <div className="chat-messages">{messages.length ? messages.map(message => <div key={message.id} className={message.sender_id === session.user.id ? "chat-bubble mine" : "chat-bubble"}>
            <p>{message.body}</p><small>{new Date(message.created_at).toLocaleString("ar-YE")}</small>
          </div>) : <p className="empty-state">ابدأ المحادثة برسالة واضحة ومحترمة.</p>}</div>
          <div className="chat-compose"><textarea value={draft} onChange={event => setDraft(event.target.value)} disabled={!canSend || busy}
            placeholder={canSend ? "اكتب رسالتك..." : "التواصل غير متاح بعد"} rows={2}/>
            <button className="primary-button" disabled={!canSend || busy || !draft.trim()} onClick={() => void sendMessage()}><Send size={16}/> إرسال</button></div>
        </div>}
      </div>}
  </section>;
}
