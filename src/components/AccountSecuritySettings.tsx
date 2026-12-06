import { useState } from "react";
import { KeyRound, ShieldCheck, LogOut } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

export default function AccountSecuritySettings({ onSignOut }: { onSignOut: () => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const changePassword = async () => {
    if (!supabase) return;
    setError(""); setNotice("");
    if (password.length < 8) { setError("يجب أن تتكون كلمة المرور الجديدة من 8 أحرف على الأقل."); return; }
    if (password !== confirm) { setError("كلمتا المرور غير متطابقتين."); return; }
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword(""); setConfirm("");
      setNotice("تم تحديث كلمة المرور بنجاح.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر تغيير كلمة المرور."));
    } finally { setBusy(false); }
  };

  const signOutOtherSessions = async () => {
    if (!supabase) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: signOutError } = await supabase.auth.signOut({ scope: "others" });
      if (signOutError) throw signOutError;
      setNotice("تم إنهاء جلسات الدخول الأخرى. بقيت هذه الجلسة نشطة.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إنهاء الجلسات الأخرى."));
    } finally { setBusy(false); }
  };

  return <section className="profile-form-section account-security-settings">
    <h4><ShieldCheck size={18}/> أمان الحساب والخصوصية</h4>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    <div className="settings-security-block">
      <strong><KeyRound size={16}/> تغيير كلمة المرور</strong>
      <label className="auth-field"><span>كلمة المرور الجديدة</span><input type="password" autoComplete="new-password" minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder="8 أحرف على الأقل"/></label>
      <label className="auth-field"><span>تأكيد كلمة المرور</span><input type="password" autoComplete="new-password" minLength={8} value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="أعد كتابة كلمة المرور"/></label>
      <button className="primary-button" disabled={busy || !password || !confirm} onClick={() => void changePassword()}>{busy ? "جارٍ الحفظ..." : "حفظ كلمة المرور الجديدة"}</button>
    </div>
    <div className="settings-security-block">
      <strong><LogOut size={16}/> جلسات الدخول</strong>
      <p className="profile-hint">يمكنك إنهاء جلسات الدخول الأخرى على أجهزتك مع إبقاء هذا الجهاز متصلاً. لا تعرض هذه الصفحة قائمة الأجهزة أو عناوينها.</p>
      <button className="secondary-button" disabled={busy} onClick={() => void signOutOtherSessions()}>إنهاء جلسات الدخول الأخرى</button>
    </div>
    <button className="text-button danger-text" disabled={busy} onClick={onSignOut}>تسجيل الخروج من هذا الجهاز</button>
  </section>;
}
