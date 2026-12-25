import { Capacitor } from "@capacitor/core";
import { SecureStoragePlugin } from "capacitor-secure-storage-plugin";
import { supabase } from "./supabase";

export const REFERRALS_API = "https://fursati-referrals.taofygalmsajdyalmsajdy.workers.dev";

export type ReferralCredentials = { account_id: string; account_secret: string };
const memoryStore = new Map<string, string>();
const storageKey = (userId: string) => `fursati.referrals.credentials.${userId}`;

async function readSecret(key: string): Promise<string | null> {
  if (Capacitor.isNativePlatform()) {
    try { return (await SecureStoragePlugin.get({ key })).value ?? null; }
    catch { return null; }
  }
  return memoryStore.get(key) ?? null;
}
async function writeSecret(key: string, value: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await SecureStoragePlugin.set({ key, value });
    return;
  }
  memoryStore.set(key, value);
}
function randomHex(bytes: number): string {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(data, value => value.toString(16).padStart(2, "0")).join("");
}
async function credentialsFor(userId: string): Promise<ReferralCredentials> {
  const key = storageKey(userId);
  const stored = await readSecret(key);
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as ReferralCredentials;
      if (parsed.account_id && parsed.account_secret) return parsed;
    } catch { /* replace invalid local credential record */ }
  }
  const credentials = { account_id: crypto.randomUUID(), account_secret: randomHex(32) };
  await writeSecret(key, JSON.stringify(credentials));
  return credentials;
}

async function request<T>(path: string, payload?: unknown): Promise<T> {
  const response = await fetch(`${REFERRALS_API}${path}`, {
    method: payload === undefined ? "GET" : "POST",
    headers: payload === undefined ? undefined : { "content-type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(data.error || `تعذر الاتصال بخدمة الإحالات (${response.status}).`);
  return data;
}

export async function loadReferralData(userId: string) {
  const credentials = await credentialsFor(userId);
  const pendingSignup = localStorage.getItem("fursati_referral_pending_signup") === "1";
  const referralCode = pendingSignup ? localStorage.getItem("fursati_referral_code") || undefined : undefined;
  const registration = await request<{ registered: boolean; referred: boolean; qualification_code?: string | null }>("/api/accounts/register", { ...credentials, ...(referralCode ? { referral_code: referralCode } : {}) });
  if (supabase) {
    const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle();
    const displayName = profile?.display_name?.trim();
    if (displayName) {
      try {
        await request<{ saved: boolean }>("/api/profile/sync", { ...credentials, display_name: displayName });
      } catch (error) {
        console.warn("Referral profile-name sync will retry on the next account refresh.", error);
      }
    }
  }
  const [link, stats, payout] = await Promise.all([
    request<{ code: string; url: string }>("/api/referral/link", credentials),
    request<{ registered: number; qualified: number; pending_amount: number; available_amount: number; reserved_amount: number; paid_amount: number }>("/api/referral/stats", credentials),
    request<{ profile: { full_name: string; wallet_type: string; wallet_number: string; payout_frequency: string } | null }>("/api/payout-profile/get", credentials)
  ]);
  if (pendingSignup) {
    localStorage.removeItem("fursati_referral_pending_signup");
    localStorage.removeItem("fursati_referral_code");
  }
  return { ...credentials, registration, link, stats, payout: payout.profile };
}

export async function saveReferralPayoutProfile(
  credentials: ReferralCredentials,
  profile: { full_name: string; wallet_type: string; wallet_number: string; payout_frequency: string }
) {
  return request<{ saved: boolean }>("/api/payout-profile", { ...credentials, ...profile });
}
