import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Bell, Eye, EyeOff, LockKeyhole, ShieldCheck, Save } from "lucide-react";
import { supabase } from "../lib/supabase";

type Props = { session: Session };
type Preferences = {
  privacy: { hide_name: boolean; show_read_status: boolean };
  notifications: { messages: boolean; applications: boolean; payments: boolean; email: boolean };
};

const defaults: Preferences = {
  privacy: { hide_name: false, show_read_status: true },
  notifications: { messages: true, applications: true, payments: true, email: false }
};

export default function SettingsPanel({ session }: Props) {
  const [preferences, setPreferences] = useState<Preferences>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) { setError("اتصال Supabase غير متاح حالياً."); setLoading(false); return; }
      const { data, error: loadError } = await supabase
        .from("user_preferences")
        .select("privacy_settings, notification_settings")
        .eq("user_id", session.user.id)
        .maybeSingle();
      if (!active) return;
      if (loadError) {
        setError("تعذر تحميل الإعدادات. تحقق من تطبيق Migration وصلاحيات جدول user_preferences.");
      } else if (data) {
        setPreferences({
          privacy: { ...defaults.privacy, ...(data.privacy_settings || {}) },
          notifications: { ...defaults.notifications, ...(data.notification_settings || {}) }
        });
      }
      setLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [session.user.id]);

  const setPrivacy = (key: keyof Preferences["privacy"], value: boolean) =>
    setPreferences(current => ({ ...current, privacy: { ...current.privacy, [key]: value } }));
  const setNotification = (key: keyof Preferences["notifications"], value: boolean) =>
    setPreferences(current => ({ ...current, notifications: { ...current.notifications, [key]: value } }));

  const savePreferences = async () => {
    if (!supabase) return;
    setSaving(true); setError(""); setMessage("");
    const { error: saveError } = await supabase.from("user_preferences").upsert({
      user_id: session.user.id,
      privacy_settings: preferences.privacy,
      notification_settings: preferences.notifications,
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (saveError) setError("لم تُحفظ الإعدادات: " + saveError.message);
    else setMessage("تم حفظ إعدادات الخصوصية والإشعارات.");
    setSaving(false);
  };

  const updatePassword = async () => {
    if (!supabase) return;
    setError(""); setMessage("");
    if (password.length < 8) { setError("كلمة المرور يجب ألا تقل عن 8 أحرف."); return; }
    if (password !== confirmPassword) { setError("كلمتا المرور غير متطابقتين."); return; }
    setPasswordBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) setError("تعذر تغيير كلمة المرور: " + updateError.message);
    else { setMessage("تم تحديث كلمة المرور بنجاح."); setPassword(""); setConfirmPassword(""); }
    setPasswordBusy(false);
  };

  const Toggle = ({ checked, onChange, title, description }: { checked: boolean; onChange: (value: boolean) => void; title: string; description: string }) => (
    <label className="settings-toggle">
      <span><strong>{title}</strong><small>{description}</small></span>
      <input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
    </label>
  );

  return <section className="account-settings" aria-labelledby="account-settings-title">
    <div className="settings-heading"><div><span className="section-kicker">التحكم بحسابك</span><h3 id="account-settings-title">الإعدادات والخصوصية</h3></div><ShieldCheck size={22}/></div>
    {loading ? <p className="settings-note">جارٍ تحميل إعداداتك...</p> : <>
      <section className="settings-section">
        <h4><Eye size={17}/> الخصوصية</h4>
        <Toggle checked={preferences.privacy.hide_name} onChange={v => setPrivacy("hide_name", v)} title="إخفاء الاسم في الملف العام" description="يُخفى الاسم من العرض العام حيثما تسمح صلاحيات الملف."/>
        <Toggle checked={preferences.privacy.show_read_status} onChange={v => setPrivacy("show_read_status", v)} title="إظهار حالة قراءة الرسائل" description="السماح بإظهار أن الرسالة تمت قراءتها."/>
      </section>
      <section className="settings-section">
        <h4><Bell size={17}/> الإشعارات</h4>
        <Toggle checked={preferences.notifications.messages} onChange={v => setNotification("messages", v)} title="الرسائل الجديدة" description="تنبيهات عند وصول رسالة جديدة."/>
        <Toggle checked={preferences.notifications.applications} onChange={v => setNotification("applications", v)} title="الطلبات والتقديمات" description="تنبيهات عند التقديم أو تحديث حالة الطلب."/>
        <Toggle checked={preferences.notifications.payments} onChange={v => setNotification("payments", v)} title="المدفوعات" description="تنبيهات تأكيد الدفع أو تغيّر حالته."/>
        <Toggle checked={preferences.notifications.email} onChange={v => setNotification("email", v)} title="إشعارات البريد الإلكتروني" description="السماح بإرسال تنبيهات إلى بريدك المسجل."/>
      </section>
      <button className="primary-button settings-save" onClick={savePreferences} disabled={saving}><Save size={16}/>{saving ? "جارٍ الحفظ..." : "حفظ الإعدادات"}</button>
    </>}
    <section className="settings-section password-section">
      <h4><LockKeyhole size={17}/> تغيير كلمة المرور</h4>
      <p className="settings-note">سيتم تحديث كلمة مرور حسابك عبر خدمة المصادقة في Supabase.</p>
      <label className="settings-field"><span>كلمة المرور الجديدة</span><div className="password-input-wrap"><input type={showPassword ? "text" : "password"} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" placeholder="8 أحرف على الأقل"/><button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}>{showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}</button></div></label>
      <label className="settings-field"><span>تأكيد كلمة المرور</span><input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" placeholder="أعد كتابة كلمة المرور"/></label>
      <button className="secondary-button" onClick={updatePassword} disabled={passwordBusy}>{passwordBusy ? "جارٍ التحديث..." : "تحديث كلمة المرور"}</button>
    </section>
    {error && <p className="settings-error" role="alert">{error}</p>}
    {message && <p className="settings-success" role="status">{message}</p>}
  </section>;
}
