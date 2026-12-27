import { supabase } from "./supabase";

const APP_DOWNLOAD_URL =
  "https://github.com/taofyg202030/fursati-android-build/releases/latest/download/Fursati-Release.apk";

type ReferralWallet = {
  referral_code?: string | null;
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

export async function loadReferralData() {
  if (!supabase) {
    throw new Error("إعداد الاتصال بقاعدة البيانات غير مكتمل.");
  }

  const { data, error } = await supabase.rpc("get_my_referral_wallet");
  if (error) {
    console.error("Referral wallet RPC failed:", error);
    throw new Error("تعذر تحميل بيانات الإحالة من الخادم. حاول تحديث البيانات.");
  }

  if (!data) {
    throw new Error("لم يُرجع الخادم بيانات الإحالة لهذا الحساب. حاول مجدداً.");
  }

  const wallet = data as ReferralWallet;
  const code = wallet.referral_code?.trim().toUpperCase();
  if (!code) {
    throw new Error("لم يتم العثور على رمز إحالة لهذا الحساب. حاول مجدداً.");
  }

  return {
    code,
    link: { code, url: APP_DOWNLOAD_URL },
    stats: {
      registered: Number(wallet.referred_count ?? 0),
      qualified: Number(wallet.qualified_count ?? 0),
      pending_amount: Number(wallet.pending_yer ?? 0),
      reserved_amount: Number(wallet.approved_yer ?? 0),
      paid_amount: Number(wallet.paid_yer ?? 0),
    },
    commissions: Array.isArray(wallet.commissions) ? wallet.commissions : [],
  };
}
