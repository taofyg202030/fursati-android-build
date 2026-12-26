import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import { LogOut, Save, UserRound, BriefcaseBusiness, Camera } from "lucide-react";
import EmployerVerificationForm from "./EmployerVerificationForm";
import { professionCategories } from "../data/professions";

type Role = "job_seeker" | "employer" | "admin";
type SeekerProfile = {
  profession: string;
  other_profession: string;
  age: string;
  experience_years: string;
  previous_work: string;
  work_shift: string[];
  employment_type: string[];
  skills: string;
  bio: string;
  hide_name: boolean;
  profession_fields: Record<string, string>;
};
type EmployerProfile = {
  organization_name: string;
  organization_type: string;
  description: string;
  verification_status: string;
};

const emptySeeker: SeekerProfile = {
  profession: "", other_profession: "", age: "", experience_years: "", previous_work: "",
  work_shift: [], employment_type: [], skills: "", bio: "", hide_name: false, profession_fields: {}
};
const emptyEmployer: EmployerProfile = {
  organization_name: "", organization_type: "", description: "", verification_status: "not_submitted"
};

function ToggleGroup({ title, options, value, onChange }: {
  title: string; options: string[]; value: string[]; onChange: (next: string[]) => void;
}) {
  return <fieldset className="profile-choice-group">
    <legend>{title}</legend>
    <div className="profile-choice-options">
      {options.map(option => <label key={option} className="profile-check">
        <input type="checkbox" checked={value.includes(option)} onChange={event => onChange(
          event.target.checked ? [...value, option] : value.filter(item => item !== option)
        )} />
        <span>{option}</span>
      </label>)}
    </div>
  </fieldset>;
}

export default function ProfileEditor({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const user = session.user;
  const [role, setRole] = useState<Role>("job_seeker");
  const [displayName, setDisplayName] = useState(String(user.user_metadata?.display_name ?? ""));
  const [city, setCity] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [seeker, setSeeker] = useState<SeekerProfile>(emptySeeker);
  const [employer, setEmployer] = useState<EmployerProfile>(emptyEmployer);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!supabase) {
        if (active) { setError("إعداد الاتصال بقاعدة البيانات غير مكتمل."); setLoading(false); }
        return;
      }
      try {
        const { data: base, error: baseError } = await supabase
          .from("profiles").select("role, display_name, city, avatar_url").eq("id", user.id).single();
        if (baseError) throw baseError;
        if (!active) return;
        const accountRole: Role = base.role === "admin" ? "admin" : base.role === "employer" ? "employer" : "job_seeker";
        setRole(accountRole);
        setDisplayName(base.display_name ?? "");
        setCity(base.city ?? "");
        setAvatarUrl(base.avatar_url ?? "");

        if (accountRole === "job_seeker") {
          const { data, error: profileError } = await supabase
            .from("job_seeker_profiles").select("*").eq("user_id", user.id).maybeSingle();
          if (profileError) throw profileError;
          if (active && data) setSeeker({
            profession: professionCategories.some(item => item.nameAr === data.profession) ? data.profession : (data.profession ? "__other__" : ""),
            other_profession: professionCategories.some(item => item.nameAr === data.profession) || !data.profession ? "" : data.profession,
            age: data.age == null ? "" : String(data.age),
            experience_years: data.experience_years == null ? "" : String(data.experience_years),
            previous_work: data.previous_work ?? "",
            work_shift: data.work_shift ?? [],
            employment_type: data.employment_type ?? [],
            skills: (data.skills ?? []).join("، "),
            bio: data.bio ?? "",
            hide_name: Boolean(data.hide_name),
            profession_fields: (data.profession_fields ?? {}) as Record<string, string>
          });
        } else if (accountRole === "employer") {
          const { data, error: profileError } = await supabase
            .from("employer_profiles").select("organization_name, organization_type, description, verification_status")
            .eq("user_id", user.id).maybeSingle();
          if (profileError) throw profileError;
          if (active && data) setEmployer({
            organization_name: data.organization_name ?? "",
            organization_type: data.organization_type ?? "",
            description: data.description ?? "",
            verification_status: data.verification_status ?? "not_submitted"
          });
        }
      } catch (cause) {
        if (active) setError(toArabicError(cause, "تعذر تحميل الملف الشخصي."));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [user.id]);

  const copyResume = async () => {
    const professionName = seeker.profession === "__other__" ? seeker.other_profession : seeker.profession;
    const lines = [
      "السيرة الذاتية",
      "الاسم: " + (displayName.trim() || "غير متوفر"),
      "المهنة: " + (professionName || "غير متوفر"),
      "المدينة: " + (city.trim() || "غير متوفر"),
      "العمر: " + (seeker.age || "غير متوفر"),
      "المؤهل الدراسي: " + (seeker.profession_fields.education || "غير متوفر"),
      "سنوات الخبرة: " + (seeker.experience_years || "غير متوفر"),
      "الخبرة العملية: " + (seeker.profession_fields.experience_summary || seeker.previous_work || "غير متوفر"),
      "الأعمال التي أستطيع أداءها: " + (seeker.profession_fields.work_capabilities || "غير متوفر"),
      "المهارات: " + (seeker.skills || "غير متوفر"),
      "فترة العمل: " + (seeker.work_shift.join("، ") || "غير متوفر"),
      "نوع الدوام: " + (seeker.employment_type.join("، ") || "غير متوفر"),
      "النبذة المهنية: " + (seeker.bio || "غير متوفر"),
      ...Object.entries(seeker.profession_fields)
        .filter(([key, value]) => !["education", "experience_summary", "work_capabilities"].includes(key) && value.trim())
        .map(([key, value]) => {
          const label = professionCategories.find(item => item.nameAr === professionName)?.fields.find(field => field.key === key)?.label ?? key;
          return label + ": " + value;
        })
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setMessage("تم نسخ السيرة الذاتية. الحقول غير المدخلة تظهر كغير متوفر.");
      setError("");
    } catch {
      setError("تعذر النسخ تلقائياً. تحقق من إذن الحافظة في المتصفح.");
    }
  };

  const uploadAvatar = async (file?: File) => {
    if (!supabase || !file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) { setError("اختر صورة بصيغة JPG أو PNG أو WEBP أو GIF."); return; }
    if (file.size > 5 * 1024 * 1024) { setError("حجم صورة الملف الشخصي يجب ألا يتجاوز 5 ميجابايت."); return; }
    setAvatarUploading(true); setError(""); setMessage("");
    try {
      const extension = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const path = `${user.id}/avatar-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from("profile-avatars").upload(path, file, {
        contentType: file.type, upsert: true, cacheControl: "3600"
      });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("profile-avatars").getPublicUrl(path);
      const { error: profileError } = await supabase.from("profiles")
        .update({ avatar_url: data.publicUrl, updated_at: new Date().toISOString() }).eq("id", user.id);
      if (profileError) throw profileError;
      setAvatarUrl(data.publicUrl);
      setMessage("تم تحديث صورة الملف الشخصي.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر رفع الصورة."));
    } finally { setAvatarUploading(false); }
  };

  const save = async () => {
    if (!supabase) return;
    setSaving(true); setError(""); setMessage("");
    try {
      if (displayName.trim().length < 2) throw new Error("اكتب اسماً لا يقل عن حرفين.");
      if (role === "job_seeker" && seeker.profession === "__other__" && seeker.other_profession.trim().length < 2) throw new Error("اكتب اسم المهنة الأخرى قبل حفظ الملف.");
      const { data: savedBase, error: baseError } = await supabase.from("profiles")
        .update({ display_name: displayName.trim(), city: city.trim() || null, updated_at: new Date().toISOString() })
        .eq("id", user.id).select("id").single();
      if (baseError) throw baseError;
      if (!savedBase) throw new Error("لم يتم تأكيد حفظ البيانات الأساسية. أعد المحاولة.");

      if (role === "job_seeker") {
        const age = seeker.age.trim() ? Number(seeker.age) : null;
        const experience = seeker.experience_years.trim() ? Number(seeker.experience_years) : null;
        if (age !== null && (!Number.isInteger(age) || age < 15 || age > 100)) throw new Error("العمر يجب أن يكون بين 15 و100 سنة.");
        if (experience !== null && (!Number.isFinite(experience) || experience < 0 || experience > 80)) throw new Error("سنوات الخبرة يجب أن تكون بين 0 و80.");
        const { error: seekerError } = await supabase.from("job_seeker_profiles").upsert({
          user_id: user.id,
          profession: (seeker.profession === "__other__" ? seeker.other_profession : seeker.profession).trim() || null,
          profession_fields: seeker.profession_fields,
          age,
          experience_years: experience,
          previous_work: seeker.previous_work.trim() || null,
          work_shift: seeker.work_shift,
          employment_type: seeker.employment_type,
          skills: seeker.skills.split(/[،,]/).map(item => item.trim()).filter(Boolean),
          bio: seeker.bio.trim() || null,
          hide_name: seeker.hide_name,
          updated_at: new Date().toISOString()
        }, { onConflict: "user_id" });
        if (seekerError) throw seekerError;
        const { data: savedSeeker, error: verifySeekerError } = await supabase
          .from("job_seeker_profiles").select("*").eq("user_id", user.id).single();
        if (verifySeekerError) throw verifySeekerError;
        if (!savedSeeker) throw new Error("تعذر التأكد من تثبيت بيانات الباحث عن عمل.");
        setSeeker({
          profession: professionCategories.some(item => item.nameAr === savedSeeker.profession) ? savedSeeker.profession : "__other__",
          other_profession: professionCategories.some(item => item.nameAr === savedSeeker.profession) || !savedSeeker.profession ? "" : savedSeeker.profession,
          age: savedSeeker.age == null ? "" : String(savedSeeker.age),
          experience_years: savedSeeker.experience_years == null ? "" : String(savedSeeker.experience_years),
          previous_work: savedSeeker.previous_work ?? "",
          work_shift: savedSeeker.work_shift ?? [],
          employment_type: savedSeeker.employment_type ?? [],
          skills: (savedSeeker.skills ?? []).join("، "),
          bio: savedSeeker.bio ?? "",
          hide_name: Boolean(savedSeeker.hide_name),
          profession_fields: (savedSeeker.profession_fields ?? {}) as Record<string, string>
        });
      } else if (role === "employer") {
        if (!employer.organization_name.trim()) throw new Error("أدخل اسم المؤسسة أو جهة العمل.");
        const { error: employerError } = await supabase.from("employer_profiles").upsert({
          user_id: user.id,
          organization_name: employer.organization_name.trim(),
          organization_type: employer.organization_type.trim() || null,
          description: employer.description.trim() || null,
          updated_at: new Date().toISOString()
        }, { onConflict: "user_id" });
        if (employerError) throw employerError;
        const { data: savedEmployer, error: verifyEmployerError } = await supabase
          .from("employer_profiles").select("organization_name, organization_type, description, verification_status")
          .eq("user_id", user.id).single();
        if (verifyEmployerError) throw verifyEmployerError;
        if (!savedEmployer) throw new Error("تعذر التأكد من تثبيت بيانات المؤسسة.");
        setEmployer({
          organization_name: savedEmployer.organization_name ?? "",
          organization_type: savedEmployer.organization_type ?? "",
          description: savedEmployer.description ?? "",
          verification_status: savedEmployer.verification_status ?? "not_submitted"
        });
      }
      setMessage(role === "admin"
        ? "تم حفظ البيانات الأساسية. صلاحية مسؤول المنصة محفوظة ولا تتغير من هذه الصفحة."
        : "تم حفظ البيانات والتأكد من وجودها في قاعدة البيانات. ستظهر تلقائياً عند دخولك مرة أخرى.");
    } catch (cause) {
      setError(toArabicError(cause, "تعذر حفظ البيانات. حاول مرة أخرى."));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="account-card"><p>جارٍ تحميل ملفك الشخصي...</p></div>;

  return <section className="profile-editor">
    <div className="profile-user-heading">
      {avatarUrl ? <img className="profile-avatar" src={avatarUrl} alt="الصورة الشخصية"/> :
        <div className="profile-avatar-placeholder">{role === "employer" ? <BriefcaseBusiness size={30}/> : <UserRound size={30}/>}</div>}
      <div><h3>{displayName || (role === "admin" ? "مسؤول المنصة" : role === "employer" ? "ملف المؤسسة" : "ملف الباحث عن عمل")}</h3>
        <p>{role === "admin" ? "مسؤول المنصة" : role === "employer" ? "صاحب عمل / مؤسسة" : "باحث عن عمل"} • {user.user_metadata?.auth_method === "phone" ? (user.user_metadata?.phone_number || "حساب برقم الهاتف") : (user.email || user.phone || "حسابك المسجل")}</p>
        <label className="avatar-upload-button"><Camera size={14}/>{avatarUploading ? "جارٍ رفع الصورة..." : "إضافة / تغيير الصورة"}
          <input type="file" accept="image/*" disabled={avatarUploading} onChange={e => { void uploadAvatar(e.target.files?.[0]); e.currentTarget.value = ""; }}/>
        </label>
      </div>
    </div>

    <div className="profile-form-section">
      <h4>البيانات الأساسية</h4>
      <label className="auth-field"><span>الاسم الظاهر (يظهر للمشاركين في المحادثة)</span><input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={120}/></label>
      <label className="auth-field"><span>المدينة / المحافظة</span><input value={city} onChange={e => setCity(e.target.value)} placeholder="مثلاً: صنعاء"/></label>
    </div>

    {role === "job_seeker" ? <>
      <div className="profile-form-section">
        <h4>سيرتي الذاتية — المعلومات المهنية</h4>
        <label className="auth-field"><span>المهنة أو التخصص</span><select value={seeker.profession} onChange={e => setSeeker(s => ({...s, profession: e.target.value, other_profession: "", profession_fields: {}}))}><option value="">اختر مهنتك من التصنيفات</option>{Array.from(new Set(professionCategories.map(item => item.groupAr))).map(group => <optgroup key={group} label={group}>{professionCategories.filter(item => item.groupAr === group).map(item => <option key={item.slug} value={item.nameAr}>{item.nameAr}</option>)}</optgroup>)}<option value="__other__">مهنة أخرى — غير موجودة في القائمة</option></select></label>
        {seeker.profession === "__other__" && <label className="auth-field"><span>اكتب اسم مهنتك</span><input value={seeker.other_profession} maxLength={120} onChange={e => setSeeker(s => ({...s, other_profession: e.target.value}))} placeholder="اكتب المهنة التي تبحث عنها" /></label>}
        {professionCategories.find(item => item.nameAr === seeker.profession)?.fields.filter(field => !["experience_years", "education", "experience_summary", "work_capabilities"].includes(field.key)).map(field => <label className="auth-field" key={field.key}><span>{field.label}</span><input value={seeker.profession_fields[field.key] ?? ""} onChange={e => setSeeker(s => ({...s, profession_fields: {...s.profession_fields, [field.key]: e.target.value}}))} placeholder={field.label}/></label>)}
        <div className="profile-two-columns">
          <label className="auth-field"><span>العمر</span><input type="number" min="15" max="100" value={seeker.age} onChange={e => setSeeker(s => ({...s, age: e.target.value}))}/></label>
          <label className="auth-field"><span>سنوات الخبرة</span><input type="number" min="0" max="80" step="0.5" value={seeker.experience_years} onChange={e => setSeeker(s => ({...s, experience_years: e.target.value}))}/></label>
        </div>
        <label className="auth-field"><span>العمل الذي تستطيع أداءه (مثلاً: سائق، معلم، نجار، طبيب)</span><input value={seeker.profession_fields.work_capabilities ?? ""} maxLength={240} onChange={e => setSeeker(s => ({...s, profession_fields: {...s.profession_fields, work_capabilities: e.target.value}}))} placeholder="اكتب الأعمال التي تستطيع القيام بها"/></label>
        <label className="auth-field"><span>المؤهل الدراسي</span><input value={seeker.profession_fields.education ?? ""} maxLength={160} onChange={e => setSeeker(s => ({...s, profession_fields: {...s.profession_fields, education: e.target.value}}))} placeholder="مثلاً: ثانوية عامة، دبلوم، بكالوريوس"/></label>
        <label className="auth-field"><span>الخبرة</span><input value={seeker.profession_fields.experience_summary ?? ""} maxLength={240} onChange={e => setSeeker(s => ({...s, profession_fields: {...s.profession_fields, experience_summary: e.target.value}}))} placeholder="اكتب وصفاً مختصراً لخبرتك العملية"/></label>
        <label className="auth-field"><span>العمل أو الخبرة السابقة</span><textarea rows={3} value={seeker.previous_work} onChange={e => setSeeker(s => ({...s, previous_work: e.target.value}))}/></label>
        <label className="auth-field"><span>المهارات (افصل بينها بفاصلة)</span><input value={seeker.skills} onChange={e => setSeeker(s => ({...s, skills: e.target.value}))} placeholder="التواصل، الصيانة، استخدام الحاسوب"/></label>
        <label className="auth-field"><span>نبذة مهنية</span><textarea rows={4} value={seeker.bio} onChange={e => setSeeker(s => ({...s, bio: e.target.value}))} placeholder="اكتب نبذة مختصرة عن خبراتك وما تبحث عنه"/></label>
        <div className="profile-two-columns">
          <button type="button" className="secondary-button" onClick={() => void copyResume()}>نسخ السيرة الذاتية</button>
          <button type="button" className="primary-button profile-save" onClick={save} disabled={saving}>
            <Save size={17}/>{saving ? "جارٍ حفظ السيرة الذاتية..." : "حفظ السيرة الذاتية"}
          </button>
        </div>
      </div>
      <div className="profile-form-section">
        <h4>تفضيلات العمل</h4>
        <ToggleGroup title="الفترة" options={["صباحي", "مسائي", "ليلي", "مرن"]} value={seeker.work_shift} onChange={v => setSeeker(s => ({...s, work_shift: v}))}/>
        <ToggleGroup title="نوع الدوام" options={["دوام كامل", "دوام جزئي", "عمل يومي", "عمل مؤقت", "عن بُعد"]} value={seeker.employment_type} onChange={v => setSeeker(s => ({...s, employment_type: v}))}/>
        <label className="profile-check privacy-check"><input type="checkbox" checked={seeker.hide_name} onChange={e => setSeeker(s => ({...s, hide_name: e.target.checked}))}/><span>إخفاء اسمي في عرض الملف العام</span></label>
        <p className="profile-hint">إخفاء الاسم هنا لا يخفي بيانات الاتصال أو الوثائق؛ لا تُعرض هذه البيانات في الدليل العام أصلاً.</p>
      </div>
    </> : role === "employer" ? <div className="profile-form-section">
      <h4>بيانات المؤسسة أو جهة العمل</h4>
      <label className="auth-field"><span>اسم المؤسسة / جهة العمل</span><input value={employer.organization_name} onChange={e => setEmployer(s => ({...s, organization_name: e.target.value}))} maxLength={180}/></label>
      <label className="auth-field"><span>نوع النشاط</span><input value={employer.organization_type} onChange={e => setEmployer(s => ({...s, organization_type: e.target.value}))} placeholder="مثلاً: تعليم، مقاولات، تجارة"/></label>
      <label className="auth-field"><span>نبذة عن المؤسسة</span><textarea rows={4} value={employer.description} onChange={e => setEmployer(s => ({...s, description: e.target.value}))}/></label>
      <p className="profile-hint">حفظ هذه البيانات لا يعني توثيق المؤسسة أو السماح بنشر الوظائف. التوثيق ومراجعة المستندات مرحلة منفصلة.</p>
      <p className="profile-status">حالة التوثيق: {employer.verification_status === "verified" ? "موثّق" : employer.verification_status === "pending" ? "قيد المراجعة" : employer.verification_status === "rejected" ? "مرفوض — يحتاج إلى تعديل" : "لم يُقدّم للتوثيق"}</p>
      {employer.verification_status === "rejected" && <p className="profile-hint">ملاحظة الإدارة: راجع سبب الرفض من إشعاراتك قبل إعادة الإرسال.</p>}
      <EmployerVerificationForm session={session} status={employer.verification_status} onSubmitted={() => setEmployer(s => ({...s, verification_status: "pending"}))}/>
    </div> : <div className="profile-form-section">
      <h4>إدارة المنصة</h4>
      <p className="profile-hint">هذا الحساب يحمل صلاحية مسؤول المنصة. يمكنك مراجعة طلبات توثيق المؤسسات من لوحة الإدارة الظاهرة في صفحة حسابي. لا تُعرض السيرة الذاتية أو حقول الباحث عن عمل لهذا الحساب، ولا يمكن تغيير صلاحية المسؤول من محرر الملف الشخصي.</p>
    </div>}

    {error && <p className="auth-error" role="alert">{error}</p>}
    {message && <p className="auth-success" role="status">{message}</p>}
    {(role === "employer" || role === "admin") && <button className="primary-button profile-save" onClick={save} disabled={saving}>
      <Save size={17}/>{saving ? "جارٍ الحفظ..." : role === "admin" ? "حفظ البيانات الأساسية" : "حفظ ملف المؤسسة"}
    </button>}
    <button className="profile-signout" onClick={onSignOut}><LogOut size={16}/> تسجيل الخروج</button>
  </section>;
}
