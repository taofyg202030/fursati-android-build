import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Users } from "lucide-react";
import { supabase } from "../lib/supabase";
import { toArabicError } from "../lib/errorMessages";

type Row = {
  id: string;
  referrer_id: string;
  referred_user_id: string;
  payment_transaction_id: string | null;
  payment_purpose: string;
  payment_amount_yer: number;
  commission_amount_yer: number;
  status: string;
  created_at: string;
  referrer: { display_name: string } | null;
  referred: { display_name: string } | null;
};

export default function ReferralAdminPanel() {
  const [allowed, setAllowed] = useState(false);
  const [checked, setChecked] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase) {
      setAllowed(false);
      setRows([]);
      setError("الاتصال بقاعدة البيانات غير متاح.");
      setChecked(true);
      return;
    }

    setBusy(true);
    setError("");

    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;

      if (!auth.user) {
        setAllowed(false);
        setRows([]);
        return;
      }

      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", auth.user.id)
        .single();

      if (profileError) throw profileError;

      const isAdmin = profile?.role === "admin";
      setAllowed(isAdmin);

      if (!isAdmin) {
        setRows([]);
        return;
      }

      const { data, error: queryError } = await supabase
        .from("referral_commissions")
        .select("id,referrer_id,referred_user_id,payment_transaction_id,payment_purpose,payment_amount_yer,commission_amount_yer,status,created_at,referrer:profiles!referral_commissions_referrer_id_fkey(display_name),referred:profiles!referral_commissions_referred_user_id_fkey(display_name)")
        .order("created_at", { ascending: false })
        .limit(300);

      if (queryError) throw queryError;

      setRows((data ?? []) as unknown as Row[]);
    } catch (cause) {
      // Keep an already-authorized admin view visible so query errors can be shown.
      setRows([]);
      setError(toArabicError(cause, "تعذر تحميل سجل عمولات الدعوات."));
    } finally {
      setChecked(true);
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!checked || !allowed) return null;

  const total = rows
    .filter((row) => row.status === "earned")
    .reduce((sum, row) => sum + Number(row.commission_amount_yer || 0), 0);

  return (
    <section className="admin-panel referral-admin-panel">
      <div className="admin-heading">
        <div>
          <span className="section-kicker">إدارة الإحالات</span>
          <h3><Users size={20} /> سجل الدعوات والعمولات</h3>
        </div>
        <button className="text-button" onClick={() => void load()} disabled={busy}>
          <RefreshCw size={15} /> تحديث
        </button>
      </div>

      <p className="profile-hint">
        إجمالي العمولات المكتسبة في السجل المعروض:{" "}
        <strong>{total.toLocaleString("ar-YE")} ريال</strong>.
      </p>

      {error && <p className="auth-error" role="alert">{error}</p>}

      <div className="admin-count">
        عمليات العمولة: <strong>{rows.length}</strong>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state">لا توجد عمولات مؤكدة حتى الآن.</div>
      ) : (
        rows.map((row) => (
          <article className="referral-row" key={row.id}>
            <div>
              <strong>
                {row.referrer?.display_name || "صاحب رابط الدعوة"}
                {" ← "}
                {row.referred?.display_name || "المستخدم المدعو"}
              </strong>
              <span>
                {row.payment_purpose === "job_publish"
                  ? "نشر وظيفة"
                  : "نشر طلب باحث عن عمل"}
                {" · دفع "}
                {Number(row.payment_amount_yer).toLocaleString("ar-YE")} ريال
              </span>
              <small>
                {new Date(row.created_at).toLocaleString("ar-YE")}
                {" · الدفع: "}
                {row.payment_transaction_id
                  ? row.payment_transaction_id.slice(0, 8)
                  : "غير متوفر"}
              </small>
            </div>
            <b className={row.status === "earned" ? "referral-earned" : "referral-reversed"}>
              {row.status === "earned" ? "+" : "−"}
              {Number(row.commission_amount_yer).toLocaleString("ar-YE")} ريال
            </b>
          </article>
        ))
      )}
    </section>
  );
}
