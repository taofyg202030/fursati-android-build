import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Bell, Save, ShieldCheck } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type Preferences = {
  privacy: {
    hide_profile_from_directory: boolean;
    show_online_status: boolean;
    read_receipts: boolean;
    allow_contact_requests: boolean;
    share_name: boolean;
    share_phone: boolean;
    share_email: boolean;
  };
  notifications: {
    applications: boolean;
    application_updates: boolean;
    messages: boolean;
    contact_requests: boolean;
    payments: boolean;
    verification: boolean;
    marketing: boolean;
    email: boolean;
  };
};

const defaults: Preferences = {
  privacy: {
    hide_profile_from_directory: false,
    show_online_status: false,
    read_receipts: true,
    allow_contact_requests: true,
    share_name: false,
    share_phone: false,
    share_email: false
  },
  notifications: {
    applications: true,
    application_updates: true,
    messages: true,
    contact_requests: true,
    payments: true,
    verification: true,
    marketing: false,
    email: false
  }
};

const privacyItems: { key: keyof Preferences["privacy"]; title: string; detail: string }[] = [
  { key: "hide_profile_from_directory", title: "إخفاء ملفي من دليل الباحثين", detail: "يمنع ظهور ملفك في نتائج دليل الباحثين عند تفعيل هذا الخيار بعد ربطه بواجهة الدليل." },
  { key: "show_online_status", title: "إظهار حالة النشاط", detail: "السماح بإظهار أنك نشط داخل التطبيق." },
  { key: "read_receipts", title: "إظهار تأكيد قراءة الرسائل", detail: "السماح للطرف الآخر بمعرفة أن رسالته قُرئت." },
  { key: "allow_contact_requests", title: "استقبال طلبات التواصل", detail: "السماح باستقبال طلبات التواصل المتعلقة بالوظائف." },
  { key: "share_name", title: "السماح بمشاركة اسمي", detail: "لا يظهر اسمك للطرف الآخر إلا بعد الدفع والموافقة المتبادلة وتفعيل هذا الخيار." },
  { key: "share_phone", title: "السماح بمشاركة رقم هاتفي", detail: "يبقى رقم هاتفك مخفياً حتى تفعّل هذا الخيار صراحةً، وحتى بعد اكتمال رسوم التواصل." },
  { key: "share_email", title: "السماح بمشاركة بريدي الإلكتروني", detail: "يبقى بريدك الإلكتروني مخفياً حتى تفعّل هذا الخيار صراحةً، وحتى بعد اكتمال رسوم التواصل." }
];

const notificationItems: { key: keyof Preferences["notifications"]; title: string; detail: string }[] = [
  { key: "applications", title: "طلبات التقديم الجديدة", detail: "عند وصول متقدم جديد إلى إحدى وظائفك." },
  { key: "application_updates", title: "تحديثات حالة الطلبات", detail: "عند تغيير حالة طلب تقديمك." },
  { key: "messages", title: "الرسائل والمحادثات", detail: "عند وصول رسالة جديدة." },
  { key: "contact_requests", title: "طلبات ودعوات التواصل", detail: "عند وصول طلب مقابلة أو تواصل." },
  { key: "payments", title: "المدفوعات والإيصالات", detail: "عند تأكيد دفعة أو تحديث حالة إيصال." },
  { key: "verification", title: "توثيق الحساب والمؤسسة", detail: "عند قبول التوثيق أو طلب تعديل المستندات." },
  { key: "marketing", title: "التنبيهات والعروض العامة", detail: "أخبار المنصة والتنبيهات غير المرتبطة بحسابك." },
  { key: "email", title: "إشعارات البريد الإلكتروني", detail: "تفضيل استقبال الإشعارات عبر البريد عند تفعيل خدمة الإرسال." }
];

export default function PreferencesSettings({ session }: { session: Session }) {
  const [value, setValue] = useState<Preferences>(defaults);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) { setError("إعداد الاتصال بقاعدة البيانات غير مكتمل."); setLoading(false); return; }
      try {
        const { data, error: loadError } = await supabase
          .from("account_preferences")
          .select("privacy_settings,notification_settings")
          .eq("user_id", session.user.id)
          .maybeSingle();
        if (loadError) throw loadError;
        if (active && data) {
          setValue({
            privacy: { ...defaults.privacy, ...(data.privacy_settings ?? {}) },
            notifications: { ...defaults.notifications, ...(data.notification_settings ?? {}) }
          });
        }
      } catch (cause) {
        if (active) setError(toArabicError(cause, "تعذر تحميل إعدادات الخصوصية والإشعارات. قد تحتاج قاعدة البيانات إلى تحديث."));
      } finally { if (active) setLoading(false); }
    };
    void load();
    return () => { active = false; };
  }, [session.user.id]);

  const save = async () => {
    if (!supabase) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const { error: saveError } = await supabase.from("account_preferences").upsert({
        user_id: session.user.id,
        privacy_settings: value.privacy,
        notification_settings: value.notifications,
        updated_at: new Date().toISOString()
      }, { onConflict: "user_id" });
      if (saveError) throw saveError;
      setNotice("تم حفظ تفضيلاتك في حسابك بنجاح.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر حفظ الإعدادات. تأكد من تطبيق تحديث قاعدة البيانات ثم أعد المحاولة."));
    } finally { setSaving(false); }
  };

  const togglePrivacy = (key: keyof Preferences["privacy"]) =>
    setValue(current => ({ ...current, privacy: { ...current.privacy, [key]: !current.privacy[key] } }));
  const toggleNotification = (key: keyof Preferences["notifications"]) =>
    setValue(current => ({ ...current, notifications: { ...current.notifications, [key]: !current.notifications[key] } }));

  if (loading) return <section className="profile-form-section"><p>جارٍ تحميل إعدادات الحساب...</p></section>;

  return <section className="preferences-settings">
    <div className="profile-form-section">
      <h4><ShieldCheck size={18}/> إعدادات الخصوصية</h4>
      <p className="profile-hint">تحكم في ظهور ملفك وطلبات التواصل. لا يكشف الدفع وحده اسمك أو هاتفك أو بريدك؛ يجب أن تسمح صراحةً بمشاركة كل بيان من الخيارات أدناه.</p>
      <div className="preference-list">
        {privacyItems.map(item => <label className="preference-row" key={item.key}>
          <span className="preference-copy"><strong>{item.title}</strong><small>{item.detail}</small></span>
          <input type="checkbox" checked={value.privacy[item.key]} onChange={() => togglePrivacy(item.key)} aria-label={item.title}/>
        </label>)}
      </div>
    </div>
    <div className="profile-form-section">
      <h4><Bell size={18}/> إعدادات الإشعارات</h4>
      <p className="profile-hint">اختر أنواع التنبيهات التي تفضّلها. إعداد البريد الإلكتروني يسجل تفضيلك، ويحتاج إلى تفعيل خدمة الإرسال من الخادم حتى تصل رسائل البريد فعلياً.</p>
      <div className="preference-list">
        {notificationItems.map(item => <label className="preference-row" key={item.key}>
          <span className="preference-copy"><strong>{item.title}</strong><small>{item.detail}</small></span>
          <input type="checkbox" checked={value.notifications[item.key]} onChange={() => toggleNotification(item.key)} aria-label={item.title}/>
        </label>)}
      </div>
    </div>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {notice && <p className="auth-success" role="status">{notice}</p>}
    <button className="primary-button profile-save" disabled={saving} onClick={() => void save()}><Save size={17}/>{saving ? "جارٍ حفظ الإعدادات..." : "حفظ إعدادات الخصوصية والإشعارات"}</button>
    <p className="profile-hint">يتم حفظ الإعدادات في حسابك على قاعدة البيانات، ولا تُخزّن على هذا الجهاز فقط.</p>
  </section>;
}
