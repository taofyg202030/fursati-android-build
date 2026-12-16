import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import AdminSupportMessages from "./AdminSupportMessages";
import ManualWalletPaymentDialog, { type ManualWalletPaymentRequest } from "./ManualWalletPaymentDialog";
import { MessageCircle, RefreshCw, Send, LockKeyhole, ImagePlus, Mic, Square } from "lucide-react";

type Conversation = {
  id: string;
  contact_unlock_id: string;
  word_limit: number;
  word_count_used: number;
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
    contact_mode: string;
  } | null;
  job_title: string;
  other_name: string;
  other_avatar: string;
  payment_unlock_id?: string | null;
  renewal_status?: string | null;
  renewal_requester_paid?: boolean;
  renewal_target_paid?: boolean;
  last_message?: string;
  last_message_at?: string;
  unread_count?: number;
};
type Message = {
  id: string; conversation_id: string; sender_id: string; body: string; created_at: string;
  message_type?: "text" | "image" | "audio";
  media_path?: string | null;
  media_mime_type?: string | null;
  read_at?: string | null;
};
type RenewalCheckout = {
  id: string;
  amount_yer: number;
  payment_code?: string | null;
  pay_url?: string | null;
  expires_at?: string | null;
  receipt_status: string;
  wallet_name?: string | null;
  wallet_account_number?: string | null;
  wallet_provider_name?: string | null;
};
type ConversationParticipantProfile = {
  conversation_id: string;
  user_id: string;
  display_name: string | null;
  avatar_url: string | null;
};
type UnlockedSeekerDetails = {
  available?: boolean;
  display_name?: string | null;
  age?: number | null;
  profession?: string | null;
  previous_work?: string | null;
  experience_years?: number | null;
  bio?: string | null;
  skills?: string[];
  work_shift?: string[];
  employment_type?: string[];
  profession_fields?: Record<string, unknown>;
};

export default function ChatPanel({ session, initialConversationId = "" }: { session: Session | null; initialConversationId?: string }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const [paymentNotice, setPaymentNotice] = useState("");
  const [seekerDetails, setSeekerDetails] = useState<UnlockedSeekerDetails | null>(null);
  const [seekerDetailsBusy, setSeekerDetailsBusy] = useState(false);
  const [renewalCheckout, setRenewalCheckout] = useState<RenewalCheckout | null>(null);
  const [renewalReference, setRenewalReference] = useState("");
  const [manualRequest, setManualRequest] = useState<ManualWalletPaymentRequest | null>(null);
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
        .from("conversations").select("id,contact_unlock_id,word_limit,word_count_used,is_open,created_at")
        .in("id", ids).order("created_at", { ascending: false });
      if (conversationError) throw conversationError;
      const unlockIds = (rows ?? []).map(row => row.contact_unlock_id);
      const { data: unlocks, error: unlockError } = await supabase.from("contact_unlocks")
        .select("id,requester_id,target_user_id,related_job_id,requester_paid,target_paid,requester_approved,target_approved,status,contact_mode")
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
      const { data: renewals, error: renewalError } = await supabase.from("conversation_renewals")
        .select("conversation_id,payment_unlock_id,status").in("conversation_id", ids).order("created_at", { ascending: true });
      if (renewalError) throw renewalError;
      const renewalRows = renewals ?? [];
      const paymentUnlockIds = renewalRows.map(item => item.payment_unlock_id);
      const { data: paymentUnlocks, error: paymentUnlockError } = paymentUnlockIds.length
        ? await supabase.from("contact_unlocks")
            .select("id,requester_paid,target_paid").in("id", paymentUnlockIds)
        : { data: [], error: null };
      if (paymentUnlockError) throw paymentUnlockError;
      const [{ data: recentMessages, error: recentMessagesError }, { data: unreadRows, error: unreadError }] = await Promise.all([
        supabase.from("messages").select("conversation_id,body,created_at,message_type")
          .in("conversation_id", ids).order("created_at", { ascending: false }).limit(300),
        supabase.rpc("get_conversation_unread_counts", { p_conversation_ids: ids })
      ]);
      if (recentMessagesError) throw recentMessagesError;
      if (unreadError) throw unreadError;
        const unreadCountRows = (unreadRows ?? []) as unknown as { conversation_id: string; unread_count: number }[];
        const unreadMap = new Map<string, number>(unreadCountRows.map(item => [item.conversation_id, Number(item.unread_count) || 0]));
      const latestMessageMap = new Map<string, { body: string; created_at: string; message_type: string }>();
      for (const message of recentMessages ?? []) {
        if (!latestMessageMap.has(message.conversation_id)) latestMessageMap.set(message.conversation_id, message);
      }
      const renewalMap = new Map(renewalRows.map(item => [item.conversation_id, item]));
      const paymentUnlockMap = new Map((paymentUnlocks ?? []).map(item => [item.id, item]));
      const mapped = (rows ?? []).map(row => {
        const unlock = unlockMap.get(row.contact_unlock_id) ?? null;
        const profile = participantMap.get(row.id);
        const renewal = renewalMap.get(row.id);
        const renewalPayment = renewal ? paymentUnlockMap.get(renewal.payment_unlock_id) : null;
        const latestMessage = latestMessageMap.get(row.id);
        return { ...row, contact_unlock: unlock, other_name: profile?.display_name || "مستخدم",
          other_avatar: profile?.avatar_url || "", job_title: unlock?.contact_mode === "free_direct" ? "تواصل مباشر مع المؤسسة" : unlock ? jobMap.get(unlock.related_job_id) || "طلب عمل" : "محادثة",
          last_message: latestMessage ? (latestMessage.message_type === "image" ? "صورة" : latestMessage.message_type === "audio" ? "رسالة صوتية" : latestMessage.body) : "",
          last_message_at: latestMessage?.created_at ?? "", unread_count: unreadMap.get(row.id) ?? 0,
          payment_unlock_id: renewal?.payment_unlock_id ?? null, renewal_status: renewal?.status ?? null,
          renewal_requester_paid: renewalPayment?.requester_paid ?? false,
          renewal_target_paid: renewalPayment?.target_paid ?? false };
      });
      mapped.sort((left, right) => new Date(right.last_message_at || right.created_at).getTime() - new Date(left.last_message_at || left.created_at).getTime());
      setConversations(mapped);
      setSelected(current => mapped.some(row => row.id === current) ? current : mapped.find(row => row.id === initialConversationId)?.id ?? mapped[0]?.id ?? "");
    } catch (cause) { setError(toArabicError(cause, "تعذر تحميل المحادثات.")); }
    finally { setBusy(false); }
  }, [session, initialConversationId]);

  const loadMessages = useCallback(async () => {
    if (!supabase || !selected) { setMessages([]); setMediaUrls({}); return; }
    const { error: readError } = await supabase.rpc("mark_conversation_messages_read", {
      p_conversation_id: selected
    });
    if (readError) { setError(toArabicError(readError, "تعذر تحديث حالة قراءة الرسائل.")); return; }
    setConversations(current => current.map(item => item.id === selected ? { ...item, unread_count: 0 } : item));
    const { data, error } = await supabase.from("messages")
      .select("id,conversation_id,sender_id,body,created_at,message_type,media_path,media_mime_type,read_at")
      .eq("conversation_id", selected).order("created_at", { ascending: true }).limit(300);
    if (error) { setError(toArabicError(error, "تعذر تنفيذ العملية.")); return; }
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

  useEffect(() => { void loadConversations(); }, [loadConversations]);
  useEffect(() => { void loadMessages(); }, [loadMessages]);

  useEffect(() => {
    const client = supabase;
    if (!client || !session) return;
    const channel = client.channel(`conversation-members-${session.user.id}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "conversation_members",
        filter: `user_id=eq.${session.user.id}`
      }, () => { void loadConversations(); })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [session, loadConversations]);

  useEffect(() => {
    const client = supabase;
    if (!client || !selected) return;
    const channel = client.channel(`chat-messages-${selected}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public", table: "messages",
        filter: `conversation_id=eq.${selected}`
      }, () => { void loadMessages(); void loadConversations(); })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [selected, loadMessages, loadConversations]);
  useEffect(() => () => { if (recorder.current?.state === "recording") recorder.current.stop(); }, []);

  const sendText = async () => {
    if (!supabase || !session || !selected || !draft.trim()) return;
    setBusy(true); setError("");
    try {
      const { data: inserted, error } = await supabase.from("messages").insert({
        conversation_id: selected, sender_id: session.user.id, body: draft.trim(), message_type: "text"
      }).select("id").maybeSingle();
      if (error) throw error;
      if (!inserted) {
        await loadConversations();
        await loadMessages();
        setError("اكتمل رصيد المحادثة. لم تُرسل هذه الرسالة؛ استخدم خيارات التجديد الظاهرة للطرفين.");
        return;
      }
      setDraft("");
      await loadMessages();
      await loadConversations();
    } catch (cause) { setError(toArabicError(cause, "تعذر إرسال الرسالة.")); }
    finally { setBusy(false); }
  };

  const startRenewalPayment = async (payForBoth: boolean) => {
    if (!supabase || !active?.payment_unlock_id) return;
    const requesterPaid = !!active.renewal_requester_paid;
    const targetPaid = !!active.renewal_target_paid;
    const mySharePaid = active.contact_unlock?.requester_id === session?.user.id ? requesterPaid : targetPaid;
    if (mySharePaid) { setError("حصتك مسددة بالفعل. لا يلزمك دفع رسوم التجديد مرة أخرى."); return; }
    if (payForBoth && (requesterPaid || targetPaid)) {
      setError("سدد أحد الطرفين حصته بالفعل؛ المتبقي 200 ريال فقط. لا يمكن دفع 400 ريال بعد سداد أحد الطرفين.");
      return;
    }
    setManualRequest({ purpose: "contact_unlock", contactUnlockId: active.payment_unlock_id, payForBoth });
  };

  const startEsaalatRenewal = async (payForBoth: boolean) => {
    if (!supabase || !active?.payment_unlock_id) return;
    const requesterPaid = !!active.renewal_requester_paid;
    const targetPaid = !!active.renewal_target_paid;
    const mySharePaid = active.contact_unlock?.requester_id === session?.user.id
      ? requesterPaid : targetPaid;
    if (mySharePaid) { setError("حصتك مسددة بالفعل. لا يلزمك دفع رسوم التجديد مرة أخرى."); return; }
    if (payForBoth && (requesterPaid || targetPaid)) {
      setError("سدد أحد الطرفين حصته بالفعل؛ المتبقي 200 ريال فقط. لا يمكن دفع 400 ريال بعد سداد أحد الطرفين.");
      return;
    }
    setBusy(true); setError(""); setPaymentNotice(""); setRenewalCheckout(null); setRenewalReference("");
    try {
      const expectedAmount = payForBoth ? 400 : 200;
      const { data, error: paymentError } = await supabase.functions.invoke("esaalat-create-intent", {
        body: { purpose: "contact_unlock", contact_unlock_id: active.payment_unlock_id, pay_for_both: payForBoth }
      });
      if (paymentError) {
        let detail:Record<string,unknown>|null=null;
        try{detail=await (paymentError as {context?:Response}).context?.json() as Record<string,unknown>;}catch{}
        if(detail?.active_provider_status==="RESERVATION_PENDING"){
          throw new Error("يوجد حجز دفع سابق بقيمة 200 ريال لم يكتمل ربطه بإيصالات. لا تحوّل أي مبلغ الآن؛ أعد محاولة إكمال طلب 200 الحالي أو اطلب مراجعة الإدارة قبل إنشاء طلب جديد.");
        }
        if(Number(detail?.active_amount_yer)===200&&Number(detail?.requested_amount_yer)===400){
          const owner=detail?.active_payment_payer==="other_participant"?"الطرف الآخر لديه":"لديك";
          const expiry=typeof detail?.active_expires_at==="string"?` وينتهي الطلب في ${new Date(detail.active_expires_at).toLocaleString("ar-YE")}.`:" وينتهي طلب إيصالات تلقائياً بعد ساعة من إنشائه إذا لم يُستكمل.";
          throw new Error(`${owner} طلب دفع قائم بقيمة 200 ريال. لا يمكن إنشاء طلب 400 ريال قبل انتهاء الطلب القائم أو إلغائه من لوحة إيصالات لتجنب الخصم المزدوج.${expiry}`);
        }
        throw paymentError;
      }
      const payment = data?.payment;
      if (!payment) throw new Error(data?.error || "تعذر إنشاء طلب الدفع.");
      if (Number(payment.amount_yer) !== expectedAmount) {
        throw new Error(`أعاد خادم الدفع طلباً بقيمة ${payment.amount_yer} ريال بدلاً من ${expectedAmount} ريال. لم يتم اعتماد الطلب؛ لا تدفع قبل مراجعة سجل الدفع.`);
      }
      setRenewalCheckout({ ...payment, receipt_status: payment.receipt_status ?? "pending" } as RenewalCheckout);
      setPaymentNotice(expectedAmount === 400
        ? "تم إنشاء طلب تجديد بقيمة 400 ريال عن الطرفين. لن تعود المحادثة إلا بعد تأكيد إيصالات."
        : "تم إنشاء طلب تجديد حصتك بقيمة 200 ريال. ينتظر النظام سداد الطرف الآخر 200 ريال أو تغطيتهما بدفعة واحدة موثقة.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إنشاء طلب تجديد المحادثة."));
    } finally { setBusy(false); }
  };

  const submitRenewalReference = async () => {
    if (!supabase || !renewalCheckout || !renewalReference.trim()) return;
    setBusy(true); setError(""); setPaymentNotice("");
    try {
      const { data, error: referenceError } = await supabase.functions.invoke("esaalat-submit-reference", {
        body: { payment_id: renewalCheckout.id, reference: renewalReference.trim() }
      });
      if (referenceError) throw referenceError;
      if (!data?.received) throw new Error(data?.error || "تعذر إرسال مرجع التحويل.");
      setRenewalCheckout(current => current ? {
        ...current, receipt_status: data.verified ? "verified" : "under_review"
      } : current);
      setPaymentNotice(data.verified
        ? "تم تأكيد الدفع. حدّث المحادثة لمتابعة التجديد."
        : "وصل مرجع التحويل إلى إيصالات، وننتظر تأكيد الدفع الموثق. لن تُفتح المحادثة قبل التأكيد.");
      await loadConversations();
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إرسال مرجع التحويل."));
    } finally { setBusy(false); }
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
    catch (cause) { setError(toArabicError(cause, "تعذر إرسال الصورة.")); }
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
          catch (cause) { setError(toArabicError(cause, "تعذر إرسال التسجيل الصوتي.")); }
        }
      };
      recorder.current = mediaRecorder;
      mediaRecorder.start();
      setRecording(true); setError("");
    } catch (cause) { setError(toArabicError(cause, "تعذر الوصول إلى الميكروفون. تحقق من الإذن.")); }
  };

  const stopRecording = () => {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      setRecording(false);
    }
  };

  if (!session) return <div className="empty-panel"><MessageCircle size={34}/><h2>المحادثات</h2><p>سجّل الدخول لعرض محادثاتك.</p></div>;

  const active = conversations.find(item => item.id === selected);
  const isFreeDirect = active?.contact_unlock?.contact_mode === "free_direct";
  const canSend = !!active?.is_open && (isFreeDirect || (!!active.contact_unlock?.requester_paid &&
    !!active.contact_unlock?.target_paid && !!active.contact_unlock?.requester_approved &&
    !!active.contact_unlock?.target_approved));

  useEffect(() => {
    let cancelled = false;
    setSeekerDetails(null);
    if (!supabase || !session || !active || !canSend || isFreeDirect) {
      setSeekerDetailsBusy(false);
      return () => { cancelled = true; };
    }
    setSeekerDetailsBusy(true);
    void (async () => {
      try {
        const { data, error: detailsError } = await supabase.rpc("get_unlocked_seeker_profile_details", {
          p_unlock_id: active.contact_unlock_id
        });
        if (cancelled) return;
        if (detailsError) {
          setError(toArabicError(detailsError, "تعذر تحميل التفاصيل الإضافية للباحث."));
          setSeekerDetails(null);
        } else {
          setSeekerDetails((data ?? null) as UnlockedSeekerDetails | null);
        }
      } catch (cause) {
        if (!cancelled) {
          setError(toArabicError(cause, "تعذر تحميل التفاصيل الإضافية للباحث."));
          setSeekerDetails(null);
        }
      } finally {
        if (!cancelled) setSeekerDetailsBusy(false);
      }
    })();
    return () => { cancelled = true; };
  }, [active?.contact_unlock_id, canSend, isFreeDirect, session]);

  return <><AdminSupportMessages isAdmin={false} userId={session.user.id}/><section className="chat-panel">
    <div className="jobs-board-heading"><div><span className="section-kicker">التواصل الآمن</span><h2>محادثاتي</h2></div>
      <button className="text-button" onClick={() => { void loadConversations(); void loadMessages(); }} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {!conversations.length ? <div className="empty-state">{busy ? "جارٍ تحميل المحادثات..." : "لا توجد محادثات مفتوحة حتى الآن. تظهر المحادثة بعد اكتمال الدفع وموافقة الطرفين."}</div> :
      <div className="chat-layout">
        <div className="chat-list">{conversations.map(item => <button key={item.id}
          className={selected === item.id ? "chat-list-item selected" : "chat-list-item"} onClick={() => setSelected(item.id)}>
          <span className="chat-contact"><span className="chat-avatar">{item.other_avatar ? <img src={item.other_avatar} alt=""/> : item.other_name.slice(0,1)}</span>
            <span><strong>{item.other_name}</strong><small>{item.last_message || item.job_title}</small></span></span>
          <span className="chat-list-meta"><small>{item.last_message_at ? new Date(item.last_message_at).toLocaleTimeString("ar-YE", { hour: "2-digit", minute: "2-digit" }) : item.is_open ? "ابدأ المحادثة" : "محادثة مقفلة"}</small>{(item.unread_count ?? 0) > 0 && <b className="chat-unread-badge">{item.unread_count}</b>}</span>
        </button>)}</div>
        {active && <div className="chat-window">
          <div className="chat-window-heading"><div className="chat-contact">
            <span className="chat-avatar">{active.other_avatar ? <img src={active.other_avatar} alt=""/> : active.other_name.slice(0,1)}</span>
            <span><strong>{active.other_name}</strong><small>{active.job_title}</small></span>
          </div><small>{Math.max(0, active.word_limit - active.word_count_used)} كلمة متبقية من {active.word_limit}</small></div>
          {!canSend && (active.renewal_status === "pending" && active.payment_unlock_id ? <div className="chat-locked chat-renewal-panel">
            <LockKeyhole size={18}/>
            <div><strong>انتهى رصيد المحادثة البالغ 1000 كلمة.</strong>
              <p>لتجديد الدردشة: يدفع كل طرف 200 ريال، أو يدفع أحدكما 400 ريال عن الطرفين. لا تُفتح المحادثة إلا بعد تأكيد الدفع.</p>
              <div className="chat-tools">
                {!active.renewal_requester_paid && active.contact_unlock?.requester_id === session.user.id ||
                 !active.renewal_target_paid && active.contact_unlock?.target_user_id === session.user.id
                  ? <button className="primary-button" disabled={busy} onClick={() => void startRenewalPayment(false)}>أدفع حصتي للتجديد — 200 ريال</button> : null}
                {!active.renewal_requester_paid && !active.renewal_target_paid
                  ? <button className="primary-button contact-pay-both" disabled={busy} aria-label="دفع 400 ريال عن الطرفين لتجديد المحادثة" onClick={() => void startRenewalPayment(true)}>أدفع عن نفسي وعن الطرف الآخر — 400 ريال</button> : null}
                <button className="text-button" disabled={busy} onClick={() => { void loadConversations(); void loadMessages(); }}>تحديث حالة الدفع</button>
              </div>
              {paymentNotice && <p role="status">{paymentNotice}</p>}
              {renewalCheckout && <div className="checkout-card chat-renewal-checkout">
                <strong>طلب دفع عبر إيصالات</strong>
                <p>المبلغ المطلوب: <b>{renewalCheckout.amount_yer} ريال يمني</b></p>
                {renewalCheckout.wallet_name && <p>محفظة التحصيل: <b>{renewalCheckout.wallet_name}</b></p>}
                {renewalCheckout.wallet_provider_name && <p>مقدم المحفظة: <b>{renewalCheckout.wallet_provider_name}</b></p>}
                {renewalCheckout.wallet_account_number && <p>رقم حساب التحويل: <b dir="ltr">{renewalCheckout.wallet_account_number}</b></p>}
                {renewalCheckout.payment_code && <div className="payment-code-row">
                  <p>كود الدفع: <strong dir="ltr">{renewalCheckout.payment_code}</strong></p>
                  <button type="button" className="text-button" onClick={() => {
                    void navigator.clipboard.writeText(renewalCheckout.payment_code || "")
                      .then(() => setPaymentNotice("تم نسخ كود الدفع."), () => setError("تعذر نسخ الكود؛ انسخه يدوياً."));
                  }}>نسخ الكود</button>
                </div>}
                {renewalCheckout.pay_url && <p><a className="payment-link" href={renewalCheckout.pay_url} target="_self">فتح صفحة الدفع الآمنة في إيصالات</a></p>}
                {renewalCheckout.expires_at && <small>ينتهي الطلب: {new Date(renewalCheckout.expires_at).toLocaleString("ar-YE")}</small>}
                {renewalCheckout.receipt_status === "pending" && <>
                  <label htmlFor="chat-renewal-reference">مرجع عملية جيب بعد التحويل</label>
                  <input id="chat-renewal-reference" value={renewalReference} onChange={event => setRenewalReference(event.target.value)} dir="ltr" maxLength={128} placeholder="أدخل مرجع العملية"/>
                  <button className="primary-button" disabled={busy || !renewalReference.trim()} onClick={() => void submitRenewalReference()}>{busy ? "جارٍ الإرسال..." : "إرسال المرجع للتحقق"}</button>
                </>}
                {renewalCheckout.receipt_status === "under_review" && <p>المرجع قيد التحقق. تبقى المحادثة مقفلة حتى تأكيد إيصالات.</p>}
                {renewalCheckout.receipt_status === "verified" && <p>تم تأكيد الدفع. حدّث المحادثة لتفعيل الرصيد الجديد.</p>}
              </div>}
            </div>
          </div> : <div className="chat-locked"><LockKeyhole size={18}/> {isFreeDirect ? "انتهى رصيد المحادثة. يلزم تجديدها لمتابعة الرسائل." : "المحادثة مقفلة حتى تأكيد دفع الطرفين وموافقتهما."}</div>)}
          {canSend && !isFreeDirect && <section className="chat-seeker-details">
            <div className="chat-seeker-details-heading"><strong>التفاصيل الإضافية للباحث</strong><small>تظهر داخل المحادثة بعد اكتمال الدفع وموافقة الطرفين فقط</small></div>
            {seekerDetailsBusy ? <p className="profile-hint">جارٍ تحميل التفاصيل...</p> :
              seekerDetails?.available ? <>
                {seekerDetails.display_name && <p><b>الاسم:</b> {seekerDetails.display_name}</p>}
                {seekerDetails.age != null && <p><b>العمر:</b> {seekerDetails.age} سنة</p>}
                {seekerDetails.profession && <p><b>المهنة:</b> {seekerDetails.profession}</p>}
                {seekerDetails.experience_years != null && <p><b>سنوات الخبرة:</b> {seekerDetails.experience_years} سنة</p>}
                {seekerDetails.previous_work && <p><b>العمل السابق:</b> {seekerDetails.previous_work}</p>}
                {seekerDetails.bio && <p><b>نبذة:</b> {seekerDetails.bio}</p>}
                {!!seekerDetails.skills?.length && <p><b>المهارات:</b> {seekerDetails.skills.join("، ")}</p>}
                {!!seekerDetails.work_shift?.length && <p><b>فترة العمل:</b> {seekerDetails.work_shift.join("، ")}</p>}
                {!!seekerDetails.employment_type?.length && <p><b>نوع الدوام:</b> {seekerDetails.employment_type.join("، ")}</p>}
                {seekerDetails.profession_fields && Object.entries(seekerDetails.profession_fields)
                  .filter(([key, value]) => !/(phone|mobile|email|address|identity|document|password|secret)/i.test(key) &&
                    (typeof value === "string" || typeof value === "number" || typeof value === "boolean") && String(value).trim())
                  .map(([key, value]) => <p key={key}><b>{({
                    work_capabilities: "الأعمال التي يستطيع أداءها",
                    education: "المؤهل الدراسي",
                    qualification: "المؤهل الدراسي",
                    experience_summary: "الخبرة",
                    experience: "الخبرة"
                  } as Record<string,string>)[key] || key.replace(/_/g," ")}:</b> {String(value)}</p>)}
                <p className="chat-private-phone-note">رقم الهاتف لا يُعرض تلقائياً؛ يرسله صاحبه داخل المحادثة إذا أراد.</p>
              </> : <p className="profile-hint">لا توجد تفاصيل إضافية متاحة لهذا الحساب.</p>}
          </section>}
          <div className="chat-messages">{messages.length ? messages.map(message => <div key={message.id} className={message.sender_id === session.user.id ? "chat-bubble mine" : "chat-bubble"}>
            {message.message_type === "image" && mediaUrls[message.id] ? <a href={mediaUrls[message.id]} target="_blank" rel="noreferrer"><img className="chat-image" src={mediaUrls[message.id]} alt="صورة مرسلة"/></a> :
              message.message_type === "audio" && mediaUrls[message.id] ? <audio className="chat-audio" controls preload="metadata" src={mediaUrls[message.id]}/> :
              <p>{message.body}</p>}
            <small>{new Date(message.created_at).toLocaleTimeString("ar-YE", { hour: "2-digit", minute: "2-digit" })}{message.sender_id === session.user.id ? (message.read_at ? " · تمت القراءة" : " · تم الإرسال") : ""}</small>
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
      {manualRequest && <ManualWalletPaymentDialog
        request={manualRequest}
        amount={manualRequest.payForBoth ? 400 : 200}
        onClose={() => setManualRequest(null)}
        onEsaalat={() => {
          const payForBoth = !!manualRequest.payForBoth;
          setManualRequest(null);
          void startEsaalatRenewal(payForBoth);
        }}
        onSubmitted={() => {
          setManualRequest(null);
          setPaymentNotice("تم تسجيل مرجع التحويل. سيُجدد رصيد المحادثة بعد مطابقة المسؤول وقبول الدفع.");
          void loadConversations();
        }}
      />}
  </section></>;
}
