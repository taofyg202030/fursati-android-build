import { supabase } from "./supabase";

const APP_DOWNLOAD_URL =
  "https://github.com/taofyg202030/fursati-android-build/releases/latest/download/Fursati-Release.apk";

type ReferralWallet = {
  referred_count?: number | string | null;
  qualified_count?: number | string | null;
  pending_yer?: number | string | null;
  approved_yer?: number | string | null;
  paid_yer?: number | string | null;
  commissions?: Array<{
    amount_yer: number | string;
    status: string;
    period_month: string;
    qualified_at: string;
  }> | null;
};

export async function loadReferralData(userId: string) {
  if (!supabase) {
    throw new Error("إعداد الاتصال بقاعدة البيانات غير مكتمل.");
  }

  // Load the share code independently from wallet statistics. A temporary
  // failure in the statistics RPC must not hide the user's referral link.
  const { data: codeRow, error: codeError } = await supabase
    .from("referral_codes")
    .select("code")
    .eq("user_id", userId)
    .maybeSingle();

  if (codeError) {
    console.error("Referral code lookup failed:", codeError);
    throw new Error("تعذر تحميل كود الإحالة. تحقق من الاتصال ثم حاول مجدداً.");
  }

  const code = codeRow?.code?.trim().toUpperCase();
  if (!code) {
    throw new Error("لم يتم العثور على كود إحالة لهذا الحساب.");
  }

  let stats: {
    registered: number;
    qualified: number;
    pending_amount: number;
    reserved_amount: number;
    paid_amount: number;
  } | null = null;
  let statsError = "";

  const { data, error } = await supabase.rpc("get_my_referral_wallet");
  if (error || !data) {
    console.error("Referral wallet RPC failed:", error);
    statsError = "تعذر تحميل إحصائيات العمولات حالياً. رابطك وكودك متاحان ويمكنك مشاركتهما.";
  } else {
    const wallet = data as ReferralWallet;
    stats = {
      registered: Number(wallet.referred_count ?? 0),
      qualified: Number(wallet.qualified_count ?? 0),
      pending_amount: Number(wallet.pending_yer ?? 0),
      reserved_amount: Number(wallet.approved_yer ?? 0),
      paid_amount: Number(wallet.paid_yer ?? 0),
    };
  }

  return {
    code,
    link: { code, url: APP_DOWNLOAD_URL },
    stats,
    statsError,
  };
}
