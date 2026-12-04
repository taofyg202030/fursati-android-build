import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { Bell, CheckCheck, RefreshCw } from "lucide-react";

type Notice = { id: string; title: string; body: string; kind: string; related_id: string | null; read_at: string | null; created_at: string };

export default function NotificationsPanel({ session }: { session: Session | null }) {
  const [items, setItems] = useState<Notice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !session) { setItems([]); return; }
    setBusy(true); setError("");
    try {
      const { data, error } = await supabase.from("notifications")
        .select("id,title,body,kind,related_id,read_at,created_at")
        .eq("user_id", session.user.id).order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      setItems(data ?? []);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "تعذر تحميل الإشعارات."); }
    finally { setBusy(false); }
  }, [session]);

  useEffect(() => { void load(); }, [load]);

  const markRead = async (id: string) => {
    if (!supabase) return;
    const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() })
      .eq("id", id).is("read_at", null);
    if (error) setError(error.message);
    else setItems(current => current.map(item => item.id === id ? { ...item, read_at: new Date().toISOString() } : item));
  };

  const markAllRead = async () => {
    if (!supabase || !session) return;
    setBusy(true); setError("");
    const { error } = await supabase.from("notifications").update({ read_at: new Date().toISOString() })
      .eq("user_id", session.user.id).is("read_at", null);
    if (error) setError(error.message);
    else await load();
    setBusy(false);
  };

  if (!session) return <div className="empty-panel"><Bell size={34}/><h2>الإشعارات</h2><p>سجّل الدخول لمتابعة إشعاراتك.</p></div>;

  const unread = items.filter(item => !item.read_at).length;
  return <section className="notifications-panel">
    <div className="jobs-board-heading"><div><span className="section-kicker">آخر المستجدات</span><h2>الإشعارات {unread > 0 && <small>({unread} جديد)</small>}</h2></div>
      <button className="text-button" onClick={() => void load()} disabled={busy}><RefreshCw size={15}/> تحديث</button></div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {unread > 0 && <button className="text-button" disabled={busy} onClick={() => void markAllRead()}><CheckCheck size={16}/> تعليم الكل كمقروء</button>}
    {!items.length ? <div className="empty-state">{busy ? "جارٍ التحميل..." : "لا توجد إشعارات حتى الآن."}</div> :
      items.map(item => <article key={item.id} className={item.read_at ? "notification-card" : "notification-card unread"}>
        <div><strong>{item.title}</strong><p>{item.body}</p><small>{new Date(item.created_at).toLocaleString("ar-YE")}</small></div>
        {!item.read_at && <button className="text-button" onClick={() => void markRead(item.id)}>تعليم كمقروء</button>}
      </article>)}
  </section>;
}
