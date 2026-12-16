import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Bell, CheckCheck, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

const notificationKindLabels: Record<string, string> = {
  payment_verified: "إيصال دفع",
  job_published: "نشر إعلان",
  contact_payment_verified: "رسوم فتح التواصل",
  contact_payment_progress: "حالة رسوم فتح التواصل",
  contact_request_received: "طلب مقابلة جديد",
  free_contact_started: "محادثة مباشرة مجانية",
  chat_renewal_required: "تجديد رصيد المحادثة",
  chat_renewal_completed: "تم تجديد المحادثة",
  application_received: "طلب تقديم جديد",
  application_status: "تحديث طلب تقديم",
  employer_verification: "توثيق مؤسسة",
  admin_support_message: "رسالة إدارية مجانية",
  seeker_request_closed: "تم إغلاق طلب العمل"
};

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  kind: string;
  related_id: string | null;
  read_at: string | null;
  created_at: string;
};

export default function NotificationsPanel({ session }: { session: Session | null }) {
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !session) {
      setRows([]);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data, error: loadError } = await supabase
        .from("notifications")
        .select("id,title,body,kind,related_id,read_at,created_at")
        .eq("user_id", session.user.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (loadError) throw loadError;
      setRows((data ?? []) as NotificationRow[]);
    } catch (cause) {
      setError(toArabicError(cause, "تعذر تحميل الإشعارات."));
    } finally {
      setBusy(false);
    }
  }, [session]);

  useEffect(() => { void load(); }, [load]);

  const markRead = async (id: string) => {
    if (!supabase || !session) return;
    setBusy(true);
    setError("");
    setNotice("");
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", session.user.id)
      .is("read_at", null);
    if (updateError) {
      setError(toArabicError(updateError, "تعذر تحديث الإشعار."));
    } else {
      setRows(current => current.map(row => row.id === id ? { ...row, read_at: new Date().toISOString() } : row));
      setNotice("تم تعليم الإشعار كمقروء.");
      window.dispatchEvent(new Event("fursati-notifications-read"));
    }
    setBusy(false);
  };

  const markAllRead = async () => {
    if (!supabase || !session) return;
    const unreadIds = rows.filter(row => !row.read_at).map(row => row.id);
    if (unreadIds.length === 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from("notifications")
      .update({ read_at: now })
      .eq("user_id", session.user.id)
      .is("read_at", null);
    if (updateError) {
      setError(updateError.message);
    } else {
      setRows(current => current.map(row => ({ ...row, read_at: row.read_at ?? now })));
      setNotice("تم تعليم جميع الإشعارات كمقروءة.");
      window.dispatchEvent(new Event("fursati-notifications-read"));
    }
    setBusy(false);
  };

  if (!session) {
    return <div className="empty-panel"><Bell size={34}/><h2>الإشعارات</h2><p>سجّل الدخول لعرض إشعارات طلبات التقديم والتوثيق والتحديثات الخاصة بحسابك.</p></div>;
  }

  const unreadCount = rows.filter(row => !row.read_at).length;
  return <section className="notifications-panel">
    <div className="jobs-board-heading">
      <div><span className="section-kicker">تحديثات حسابك</span><h2>الإشعارات {unreadCount > 0 ? `(${unreadCount})` : ""}</h2></div>
      <div className="notification-toolbar">
        <button className="text-button" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> تحديث</button>
        <button className="text-button" onClick={() => void markAllRead()} disabled={busy || unreadCount === 0}><CheckCheck size={15}/> قراءة الكل</button>
      </div>
    </div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    {busy && rows.length === 0 ? <div className="empty-state">جارٍ تحميل الإشعارات...</div> :
      rows.length === 0 ? <div className="empty-state">لا توجد إشعارات مسجلة لحسابك حتى الآن.</div> :
      rows.map(row => <article className={row.read_at ? "notification-card is-read" : "notification-card is-unread"} key={row.id}>
        <div className="notification-card-top"><strong>{row.title}</strong><small>{new Date(row.created_at).toLocaleString("ar-YE")}</small></div>
        <p>{row.body}</p>
        <div className="notification-card-bottom"><span>{notificationKindLabels[row.kind] ?? "إشعار"}</span>{!row.read_at && <button className="text-button" disabled={busy} onClick={() => void markRead(row.id)}>تعليم كمقروء</button>}</div>
      </article>)
    }
  </section>;
}
