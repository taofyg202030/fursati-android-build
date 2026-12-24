import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import ManualWalletPaymentDialog, { type ManualWalletPaymentRequest } from "./ManualWalletPaymentDialog";
import { MessageCircle, RefreshCw, Send, LockKeyhole } from "lucide-react";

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
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [paymentNotice, setPaymentNotice] = useState("");
  const [seekerDetails, setSeekerDetails] = useState<UnlockedSeekerDetails | null>(null);
  const [seekerDetailsBusy, setSeekerDetailsBusy] = useState(false);
  const [renewalCheckout, setRenewalCheckout] = useState<RenewalCheckout | null>(null);
  const [renewalReference, setRenewalReference] = useState("");
  const [manualRequest, setManualRequest] = useState<ManualWalletPaymentRequest | null>(null);
  const selectedRef = useRef(selected);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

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
        supabase.from("messages").select("conversation_id,body,created_at")
          .in("conversation_id", ids).order("created_at", { ascending: false }).limit(300),
        supabase.rpc("get_conversation_unread_counts", { p_conversation_ids: ids })
      ]);
      if (recentMessagesError) throw recentMessagesError;
      if (unreadError) throw unreadError;
        const unreadCountRows = (unreadRows ?? []) as unknown as { conversation_id: string; unread_count: number }[];
        const unreadMap = new Map<string, number>(unreadCountRows.map(item => [item.conversation_id, Number(item.unread_count) || 0]));
      const latestMessageMap = new Map<string, { body: string; created_at: string }>();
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
          other_avatar: profile?.avatar_url || "", job_title: unlock?.contact_mode === "directory_paid" ? "تواصل من دليل المؤسسات" : unlock?.contact_mode === "free_direct" ? "تواصل مباشر مع المؤسسة" : unlock ? jobMap.get(unlock.related_job_id) || "طلب عمل" : "محادثة",
          last_message: latestMessage?.body ?? "",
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
    if (!supabase || !selected) { setMessages([]); setHasMoreMessages(false); return; }
    const { error: readError } = await supabase.rpc("mark_conversation_messages_read", {
      p_conversation_id: selected
    });
    if (readError) { setError(toArabicError(readError, "تعذر تحديث حالة قراءة الرسائل.")); return; }
    setConversations(current => current.map(item => item.id === selected ? { ...item, unread_count: 0 } : item));
    const { data, error } = await supabase.from("messages")
      .select("id,conversation_id,sender_id,body,created_at,read_at")
      .eq("conversation_id", selected)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(50);
    if (error) { setError(toArabicError(error, "تعذر تنفيذ العملية.")); return; }
    const rows = (data ?? []) as Message[];
    setHasMoreMessages(rows.length === 50);
    setMessages(rows.reverse());
  }, [selected]);

  const loadOlderMessages = useCallback(async () => {
    if (!supabase || !selected || !messages.length || !hasMoreMessages || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const oldest = messages[0];
      const { data, error } = await supabase.from("messages")
        .select("id,conversation_id,sender_id,body,created_at,read_at")
        .eq("conversation_id", selected)
        .or(`created_at.lt.${oldest.created_at},and(created_at.eq.${oldest.created_at},id.lt.${oldest.id})`)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(50);
      if (error) throw error;
      const older = ((data ?? []) as Message[]).reverse();
      setMessages(current => [...older, ...current]);
      setHasMoreMessages((data ?? []).length === 50);
    } catch (cause) {
      setError(toArabicError(cause, "تعذر تحميل الرسائل الأقدم."));
    } finally {
      setLoadingOlder(false);
    }
  }, [selected, messages, hasMoreMessages, loadingOlder]);

  useEffect(() => { void loadConversations(); }, [loadConversations]);
  useEffect(() => { void loadMessages(); }, [loadMessages]);
  useEffect(() => { selectedRef.current = selected; }, [selected]);

  useEffect(() => {
    const client = supabase;
    if (!client || !session) return;
    let disposed = false;
    let channel: ReturnType<typeof client.channel> | null = null;
    void (async () => {
      await client.realtime.setAuth();
      if (disposed) return;
      channel = client.channel(`user:${session.user.id}:chat`, { config: { private: true } })
        .on("broadcast", { event: "conversation_added" }, () => {
          void loadConversations();
        })
        .on("broadcast", { event: "message_created" }, ({ payload }) => {
          const message = payload as Message;
          if (!message?.id || !message.conversation_id) return;
          if (selectedRef.current === message.conversation_id) {
            setMessages(current => current.some(item => item.id === message.id) ? current : [
              ...current,
              { ...message, read_at: message.sender_id === session.user.id ? null : new Date().toISOString() }
            ]);
            if (message.sender_id !== session.user.id) {
              void client.rpc("mark_conversation_messages_read", { p_conversation_id: message.conversation_id });
            }
          }
          setConversations(current => current.map(item => item.id === message.conversation_id ? {
            ...item,
            last_message: message.body,
            last_message_at: message.created_at,
            unread_count: selectedRef.current === message.conversation_id || message.sender_id === session.user.id
              ? item.unread_count ?? 0 : (item.unread_count ?? 0) + 1
          } : item));
        })
        .subscribe();
    })();
    return () => {
      disposed = true;
      if (channel) void client.removeChannel(channel);
    };
  }, [session, loadConversations]);

  const sendText = async () => {
    if (!supabase || !session || !selected || !draft.trim()) return;
    setBusy(true); setError("");
    try {
      const { data: inserted, error } = await supabase.from("messages").insert({
        conversation_id: selected, sender_id: session.user.id, body: draft.trim(), message_type: "text"
      }).select("id,conversation_id,sender_id,body,created_at,read_at").maybeSingle();
      if (error) throw error;
      if (!inserted) {
        await loadConversations();
        await loadMessages();
        setError("اكتمل رصيد المحادثة. لم تُرسل هذه الرسالة؛ استخدم خيارات التجديد الظاهرة للطرفين.");
        return;
      }
      const message = inserted as Message;
      setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message]);
      setConversations(current => current.map(item => item.id === selected ? {
        ...item, last_message: message.body, last_message_at: message.created_at
      } : item));
      setDraft("");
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

  if (!session) return <div className="empty-panel"><MessageCircle size={34}/><h2>المحادثات</h2><p>سجّل الدخول لعرض محادثاتك.</p></div>;

  return <><section className="chat-panel">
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
                {!renewalCheckout.pay_url && renewalCheckout.receipt_status === "pending" && <>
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
          <div className="chat-messages">
            {hasMoreMessages && <button type="button" className="text-button" disabled={loadingOlder} onClick={() => void loadOlderMessages()}>{loadingOlder ? "جارٍ تحميل الرسائل..." : "تحميل الرسائل الأقدم"}</button>}{messages.length ? messages.map(message => <div key={message.id} className={message.sender_id === session.user.id ? "chat-bubble mine" : "chat-bubble"}>
            <p>{message.body}</p>
            <small>{new Date(message.created_at).toLocaleTimeString("ar-YE", { hour: "2-digit", minute: "2-digit" })}{message.sender_id === session.user.id ? (message.read_at ? " · تمت القراءة" : " · تم الإرسال") : ""}</small>
          </div>) : <p className="empty-state">ابدأ المحادثة برسالة واضحة ومحترمة.</p>}</div>
          <div className="chat-compose">
            <textarea value={draft} onChange={event => setDraft(event.target.value)} disabled={!canSend || busy}
              placeholder={canSend ? "اكتب رسالتك..." : "التواصل غير متاح بعد"} rows={2}/>
            <div className="chat-tools">
              <button className="primary-button" disabled={!canSend || busy || !draft.trim()} onClick={() => void sendText()}><Send size={16}/> إرسال</button>
            </div>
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
