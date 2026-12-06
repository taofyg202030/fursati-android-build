import { useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";
import { FileUp, Send } from "lucide-react";

type Props = { session: Session; status: string; onSubmitted: () => void };

export default function EmployerVerificationForm({ session, status, onSubmitted }: Props) {
  const [identity, setIdentity] = useState<File | null>(null);
  const [workCard, setWorkCard] = useState<File | null>(null);
  const [commercial, setCommercial] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const upload = async (file: File, label: string) => {
    if (!supabase) throw new Error("الاتصال بقاعدة البيانات غير متاح.");
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) throw new Error("يسمح بملفات PDF أو JPG أو PNG فقط.");
    if (file.size > 10 * 1024 * 1024) throw new Error("حجم كل وثيقة يجب ألا يتجاوز 10 ميجابايت.");
    const extension = file.name.split(".").pop()?.toLowerCase() || "bin";
    const path = session.user.id + "/" + label + "-" + crypto.randomUUID() + "." + extension;
    const { error: uploadError } = await supabase.storage.from("employer-verification").upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw uploadError;
    return path;
  };

  const submit = async () => {
    if (!supabase) return;
    if (!identity || !workCard) { setError("أرفق وثيقة الهوية وبطاقة العمل قبل الإرسال."); return; }
    setBusy(true); setError(""); setMessage("");
    try {
      const identityPath = await upload(identity, "identity");
      const workPath = await upload(workCard, "work-card");
      const commercialPath = commercial ? await upload(commercial, "commercial-register") : null;
      const { error: updateError } = await supabase.from("employer_profiles").update({
        identity_document_path: identityPath,
        work_card_path: workPath,
        ...(commercialPath ? { commercial_register_path: commercialPath } : {}),
        updated_at: new Date().toISOString()
      }).eq("user_id", session.user.id);
      if (updateError) throw updateError;
      const { error: submitError } = await supabase.rpc("submit_employer_verification");
      if (submitError) throw submitError;
      setMessage("تم إرسال طلب التوثيق بنجاح. ستصلك النتيجة في إشعارات التطبيق.");
      setIdentity(null); setWorkCard(null); setCommercial(null); onSubmitted();
    } catch (cause) {
      setError(toArabicError(cause, "تعذر إرسال طلب التوثيق."));
    } finally { setBusy(false); }
  };

  if (status === "pending" || status === "verified") return null;
  return <div className="verification-submit">
    <h4>طلب توثيق المؤسسة</h4>
    <p className="profile-hint">أرفق وثيقة الهوية وبطاقة العمل. السجل التجاري اختياري. الملفات خاصة ولا تظهر إلا لصاحب الحساب والإدارة المخوّلة.</p>
    <label className="auth-field"><span>وثيقة الهوية (PDF / JPG / PNG)</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e => setIdentity(e.target.files?.[0] ?? null)}/></label>
    <label className="auth-field"><span>بطاقة العمل (PDF / JPG / PNG)</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e => setWorkCard(e.target.files?.[0] ?? null)}/></label>
    <label className="auth-field"><span>السجل التجاري (اختياري)</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={e => setCommercial(e.target.files?.[0] ?? null)}/></label>
    {error && <p className="auth-error" role="alert">{error}</p>}
    {message && <p className="auth-success" role="status">{message}</p>}
    <button className="primary-button" disabled={busy} onClick={() => void submit()}><FileUp size={17}/>{busy ? "جارٍ رفع الوثائق..." : "رفع الوثائق وإرسال طلب التوثيق"} <Send size={16}/></button>
  </div>;
}
