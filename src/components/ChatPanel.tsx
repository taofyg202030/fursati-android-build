import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { MessageCircle, RefreshCw, Send, LockKeyhole, ImagePlus, Mic, Square } from "lucide-react";

type Conversation = {
  id: string;
  contact_unlock_id: string;
  word_limit: number;
  words_used: number;
  renewal_cycle: number;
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
  other_avatar: string;
};
type Message = {
  id: string; conversation_id: string; sender_id: string; body: string; created_at: string;
  message_type?: "text" | "image" | "audio";
  media_path?: string | null;
  media_mime_type?: string | null;
};
type Renewal = { id: string; cycle_no: number; requester_id: string; target_user_id: string; requester_paid: boolean; target_paid: boolean; status: string };
type RenewalPayment = { id: string; payer_id: string; amount_yer: number; status: string; payment_code: string | null };
type RenewalCheckout = { payment_code?: string | null; pay_url?: string | null; amount_yer?: number };
type ConversationParticipantProfile = {
  conversation_id: string;
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
};

export default function ChatPanel({ session }: { session: Session | null }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const [renewal, setRenewal] = useState<Renewal | null>(null);
  const [renewalPayments, setRenewalPayments] = useState<RenewalPayment[]>([]);
  const [renewalCheckout, setRenewalCheckout] = useState<RenewalCheckout | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const audioChunks = useRef<Blob[]>([]);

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
        .from("conversations").select("id,contact_unlock_id,word_limit,words_used,renewal_cycle,is_open,created_at")
        .in("id", ids).order("created_at", { ascending: false });
      if (conversationError) throw conversationError;
      const unlockIds = (rows ?? []).map(row => row.contact_unlock_id);
      const { data: unlocks, error: unlockError } = await supabase.from("contact_unlocks")
        .select("id,requester_id,target_user_id,related_job_id,requester_paid,target_paid,requester_approved,target_approved,status")
        .in("id", unlockIds);
      if (unlockError) throw unlockError;
      const jobIds = [...new Set((unlocks ?? []).map(u => u.related_job_id).filter(Boolean))];
      const [{ data: participants, error: participantsError }, { data: jobs, error: jobsError }] = await Promise.all([
        supabase.rpc("get_conversation_participant_profiles", { p_conversation_ids: ids }),
        jobIds.length ? supabase.from("jobs").select("id,title").in("id", jobIds) : Promise.resolve({ data: [], error: null })
      ]);
      if (participantsError) throw participantsError;
      if (jobsError) throw jobsError;
      const unlockMap = new Map((unlocks ?? []).map(u => [u.id, u]));
      const participantProfiles = (participants ?? []) as ConversationParticipantProfile[];
      const participantMap = new Map<string, ConversationParticipantProfile>(
        participantProfiles.map((person): [string, ConversationParticipantProfile] => [person.conversation_id, person])
      );
      const jobMap = new Map((jobs ?? []).map(j => [j.id, j.title]));
      const mapped = (rows ?? []).map(row => {
        const unlock = unlockMap.get(row.contact_unlock_id) ?? null;
        const profile = participantMap.get(row.id);
        return { ...row, contact_unlock: unlock, other_name: profile?.display_name || "مستخدم",
          other_avatar: profile?.avatar_url || "", job_title: unlock ? jobMap.get(unlock.related_job_id) || "طلب عمل" : "محادثة" };
      });
      setConversations(mapped);
      setSelected(current => mapped.some(row => row.id === current) ? current : mapped[0]?.id ?? "");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحميل المحادثات."); }
    finally { setBusy(false); }
  }, [session]);

  const loadMessages = useCallback(async () => {
    if (!supabase || !selected) { setMessages([]); setMediaUrls({}); return; }
    const { data, error } = await supabase.from("messages")
      .select("id,conversation_id,sender_id,body,created_at,message_type,media_path,media_mime_type")
      .eq("conversation_id", selected).order("created_at", { ascending: true }).limit(300);
    if (error) { setError(error.message); return; }
    const rows = (data ?? []) as Message[];
    setMessages(rows);
    const mediaRows = rows.filter(item => item.media_path);
    const signed = await Promise.all(mediaRows.map(async item => {
      const { data: result, error: signError } = await supabase!.storage.from("chat-media").createSignedUrl(item.media_path!, 3600);
      if (signError || !result?.signedUrl) return null;
      return [item.id, result.signedUrl] as const;
    }));
    setMediaUrls(Object.fromEntries(signed.filter((item): item is readonly [string, string] => !!item)));
  }, [selected]);

  const loadRenewal = useCallback(async () => {
    if (!supabase || !selected) { setRenewal(null); setRenewalPayments([]); return; }
    const { data, error: renewalError } = await supabase.from("conversation_renewals")
      .select("id,cycle_no,requester_id,target_user_id,requester_paid,target_paid,status")
      .eq("conversation_id", selected).eq("status", "pending").maybeSingle();
    if (renewalError) { setError(renewalError.message); return; }
    setRenewal(data as Renewal | null);
    if (data) {
      const { data: payments, error: paymentsError } = await supabase.from("conversation_renewal_payments")
        .select("id,payer_id,amount_yer,status,payment_code").eq("renewal_id", data.id)
        .order("created_at", { ascending: false });
      if (paymentsError) { setError(paymentsError.message); return; }
      setRenewalPayments((payments ?? []) as RenewalPayment[]);
    } else setRenewalPayments([]);
  }, [selected]);

  const startRenewal = async (payForBoth: boolean) => {
    if (!supabase || !selected) return;
    setBusy(true); setError(""); setRenewalCheckout(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("esaalat-create-renewal-intent", {
        body: { conversation_id: selected, pay_for_both: payForBoth },
      });
      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);
      setRenewalCheckout(data?.payment ?? null);
      await loadRenewal();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر إنشاء طلب تجديد المحادثة.");
    } finally { setBusy(false); }
  };

  useEffect(() => { void loadConversations(); }, [loadConversations]);
  useEffect(() => { void loadMessages(); }, [loadMessages]);
  useEffect(() => { void loadRenewal(); setRenewalCheckout(null); }, [loadRenewal]);
  useEffect(() => () => { if (recorder.current?.state === "recording") recorder.current.stop(); }, []);

  const sendText = async () => {
    if (!supabase || !session || !selected || !draft.trim()) return;
    setBusy(true); setError("");
    try {
      const { error } = await supabase.from("messages").insert({
        conversation_id: selected, sender_id: session.user.id, body: draft.trim(), message_type: "text"
      });
      if (error) throw error;
      setDraft("");
      await loadMessages();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إرسال الرسالة."); }
    finally { setBusy(false); }
  };

  const uploadMedia = async (file: File | Blob, kind: "image" | "audio") => {
    if (!supabase || !session || !selected) return;
    const maxBytes = kind === "image" ? 8 * 1024 * 1024 : 15 * 1024 * 1024;
    if (file.size > maxBytes) throw new Error(kind === "image" ? "حجم الصورة يتجاوز 8 ميجابايت." : "حجم التسجيل الصوتي يتجاوز 15 ميجابايت.");
    const mime = (file.type || (kind === "audio" ? "audio/webm" : "image/jpeg")).split(";")[0].trim();
    const allowedImageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    const allowedAudioTypes = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac", "audio/wav"];
    if (kind === "image" && !allowedImageTypes.includes(mime)) {
      throw new Error("صيغة الصورة غير مدعومة. استخدم JPG أو PNG أو WEBP أو GIF.");
    }
    if (kind === "audio" && !allowedAudioTypes.includes(mime)) {
      throw new Error("صيغة التسجيل الصوتي غير مدعومة على الخادم.");
    }
    const extension = mime.split("/")[1]?.split(";")[0]?.replace(/[^a-z0-9]/gi, "") || (kind === "audio" ? "webm" : "jpg");
    const path = `${selected}/${session.user.id}/${crypto.randomUUID()}.${extension}`;
    setBusy(true); setError("");
    try {
      const { error: uploadError } = await supabase.storage.from("chat-media").upload(path, file, {
        contentType: mime, upsert: false, cacheControl: "3600"
      });
      if (uploadError) throw uploadError;
      const { error: messageError } = await supabase.from("messages").insert({
        conversation_id: selected, sender_id: session.user.id,
        body: kind === "image" ? "أرسل صورة" : "أرسل رسالة صوتية",
        message_type: kind, media_path: path, media_mime_type: mime, media_size_bytes: file.size
      });
      if (messageError) {
        await supabase.storage.from("chat-media").remove([path]);
        throw messageError;
      }
      await loadMessages();
    } finally { setBusy(false); }
  };

  const chooseImage = async (file?: File) => {
    if (!file) return;
    try { await uploadMedia(file, "image"); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إرسال الصورة."); }
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("التسجيل الصوتي غير مدعوم في هذا الجهاز أو المتصفح."); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find(type => MediaRecorder.isTypeSupported(type));
      const mediaRecorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      audioChunks.current = [];
      mediaRecorder.ondataavailable = event => { if (event.data.size) audioChunks.current.push(event.data); };
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop());
        const blob = new Blob(audioChunks.current, { type: mediaRecorder.mimeType || "audio/webm" });
        if (blob.size) {
          try { await uploadMedia(blob, "audio"); }
          catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر إرسال التسجيل الصوتي."); }
        }
      };
      recorder.current = mediaRecorder;
      mediaRecorder.start();
      setRecording(true); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر الوصول إلى الميكروفون. تحقق من الإذن."); }
  };

  const stopRecording = () => {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      setRecording(false);
    }
  };

  if (!session) return <div className="empty-panel"><MessageCircle size={34}/><h2>المحادثات</h2><p>سجّل الدخول لعرض محادثاتك.</p></div>;

  const active = conversations.find(item => item.id === selected);
  const wordsRemaining = active ? Math.max(0, active.word_limit - active.words_used) : 0;
  const exhausted = !!active && wordsRemaining <= 0;
  const canSend = !!active?.is_open && !exhausted && !!active.contact_unlock?.requester_paid &&
    !!active.contact_unlock?.target_paid && !!active.contact_unlock?.requester_approved &&
    !!active.contact_unlock?.target_approved;

  return <section className="chat-panel">
    <div className="jobs-board-heading"><div><span className="section-kicker">التواصل الآمن</span><h2>محادثاتي</h2></div>
      <button className="text-button" onClick={() => { void loadConversations(); void loadMessages(); void loadRenewal(); }} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {!conversations.length ? <div className="empty-state">{busy ? "جارٍ تحميل المحادثات..." : "لا توجد محادثات مفتوحة حتى الآن. تظهر المحادثة بعد اكتمال الدفع وموافقة الطرفين."}</div> :
      <div className="chat-layout">
        <div className="chat-list">{conversations.map(item => <button key={item.id}
          className={selected === item.id ? "chat-list-item selected" : "chat-list-item"} onClick={() => setSelected(item.id)}>
          <span className="chat-contact"><span className="chat-avatar">{item.other_avatar ? <img src={item.other_avatar} alt=""/> : item.other_name.slice(0,1)}</span>
            <span><strong>{item.other_name}</strong><small>{item.job_title}</small></span></span>
          <small>{item.is_open ? "محادثة مفتوحة" : "بانتظار اكتمال الشروط"}</small>
        </button>)}</div>
        {active && <div className="chat-window">
          <div className="chat-window-heading"><div className="chat-contact">
            <span className="chat-avatar">{active.other_avatar ? <img src={active.other_avatar} alt=""/> : active.other_name.slice(0,1)}</span>
            <span><strong>{active.other_name}</strong><small>{active.job_title}</small></span>
          </div><small>{active.word_limit} كلمة للمحادثة كاملة</small></div>
          <div className="chat-quota" aria-live="polite">
            <strong>الرصيد المشترك: {active.words_used} من {active.word_limit} كلمة</strong>
            <span>المتبقي: {wordsRemaining} كلمة</span>
          </div>
          {!canSend && <div className="chat-locked"><LockKeyhole size={18}/> {exhausted ? "انتهى رصيد المحادثة. يلزم تجديد الرسوم لبدء 1000 كلمة جديدة." : "المحادثة مقفلة حتى تأكيد دفع الطرفين وموافقتهما."}</div>}
          {exhausted && <div className="chat-renewal">
            <h3>تجديد رصيد المحادثة</h3>
            <p>يظهر التجديد للطرفين. لا تُفتح المحادثة إلا بعد تأكيد سداد الطرفين، أو دفع أحدهما 400 ريال عنهما.</p>
            {renewal && <div className="renewal-progress">
              <span>حصة الطرف الأول: {renewal.requester_paid ? "تم التأكيد" : "بانتظار 200 ريال"}</span>
              <span>حصة الطرف الثاني: {renewal.target_paid ? "تم التأكيد" : "بانتظار 200 ريال"}</span>
              {renewalPayments.map(payment => <small key={payment.id}>دفع {payment.payer_id === session.user.id ? "أنت" : "الطرف الآخر"}: {payment.amount_yer} ريال — {payment.status === "verified" ? "مؤكد" : payment.status === "under_review" ? "قيد المراجعة" : payment.status === "failed" ? "فشل" : "بانتظار تأكيد إيصالات"}</small>)}
            </div>}
            <div className="chat-renewal-actions">
              <button className="secondary-button" disabled={busy || (!!renewal && (renewal.requester_id === session.user.id ? renewal.requester_paid : renewal.target_paid))} onClick={() => void startRenewal(false)}>200 ريال — تجديد حصتي</button>
              <button className="primary-button" disabled={busy || (!!renewal && (renewal.requester_paid || renewal.target_paid))} onClick={() => void startRenewal(true)}>400 ريال — التجديد للطرفين</button>
              <button className="text-button" disabled={busy} onClick={() => void loadRenewal()}><RefreshCw size={14}/> تحديث حالة الدفع</button>
            </div>
            {renewalCheckout && <div className="renewal-checkout">
              <strong>طلب الدفع: {renewalCheckout.amount_yer} ريال</strong>
              {renewalCheckout.payment_code && <p>رمز الدفع: <b dir="ltr">{renewalCheckout.payment_code}</b></p>}
              {renewalCheckout.pay_url && <a href={renewalCheckout.pay_url} target="_blank" rel="noreferrer">فتح صفحة الدفع</a>}
              <small>ستُفتح المحادثة تلقائياً بعد وصول تأكيد الدفع الموثق من إيصالات واكتمال حصة الطرف الآخر.</small>
            </div>}
          </div>}
          <div className="chat-messages">{messages.length ? messages.map(message => <div key={message.id} className={message.sender_id === session.user.id ? "chat-bubble mine" : "chat-bubble"}>
            {message.message_type === "image" && mediaUrls[message.id] ? <a href={mediaUrls[message.id]} target="_blank" rel="noreferrer"><img className="chat-image" src={mediaUrls[message.id]} alt="صورة مرسلة"/></a> :
              message.message_type === "audio" && mediaUrls[message.id] ? <audio className="chat-audio" controls preload="metadata" src={mediaUrls[message.id]}/> :
              <p>{message.body}</p>}
            <small>{new Date(message.created_at).toLocaleString("ar-YE")}</small>
          </div>) : <p className="empty-state">ابدأ المحادثة برسالة واضحة ومحترمة.</p>}</div>
          <div className="chat-compose">
            <textarea value={draft} onChange={event => setDraft(event.target.value)} disabled={!canSend || busy || recording}
              placeholder={canSend ? "اكتب رسالتك..." : "التواصل غير متاح بعد"} rows={2}/>
            <div className="chat-tools">
              <button type="button" className="chat-tool-button" title="إرسال صورة" disabled={!canSend || busy || recording} onClick={() => imageInput.current?.click()}><ImagePlus size={18}/></button>
              <input ref={imageInput} className="visually-hidden" type="file" accept="image/*" disabled={!canSend || busy} onChange={event => { void chooseImage(event.target.files?.[0]); event.currentTarget.value = ""; }}/>
              {recording ?
                <button type="button" className="chat-tool-button recording" title="إيقاف وإرسال التسجيل" onClick={stopRecording}><Square size={17}/></button> :
                <button type="button" className="chat-tool-button" title="تسجيل رسالة صوتية" disabled={!canSend || busy} onClick={() => void startRecording()}><Mic size={18}/></button>}
              <button className="primary-button" disabled={!canSend || busy || !draft.trim() || recording} onClick={() => void sendText()}><Send size={16}/> إرسال</button>
            </div>
            {recording && <small className="recording-hint">جارٍ التسجيل… اضغط زر الإيقاف لإرسال الصوت.</small>}
          </div>
        </div>}
      </div>}
  </section>;
}
