import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const normalizePhone = (value: string) => {
  const compact = value.trim().replace(/[\s()-]/g, "");
  if (/^\+9677\d{8}$/.test(compact)) return compact;
  if (/^9677\d{8}$/.test(compact)) return `+${compact}`;
  if (/^07\d{8}$/.test(compact)) return `+967${compact.slice(1)}`;
  if (/^7\d{8}$/.test(compact)) return `+967${compact}`;
  return "";
};

const sha256 = async (value: string) => {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
};

const getSecretKey = () => {
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretKeys) {
    try {
      const parsed = JSON.parse(secretKeys);
      if (typeof parsed.default === "string" && parsed.default) return parsed.default;
    } catch {
      // Fall through to the legacy injected key.
    }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Supabase server secret is not configured");
};

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const supabaseAdmin = supabaseUrl
  ? createClient(supabaseUrl, getSecretKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    })
  : null;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "طريقة الطلب غير مدعومة." });
  if (!supabaseAdmin) return json(500, { error: "خدمة التسجيل غير مهيأة." });

  try {
    const payload = await req.json();
    const phone = normalizePhone(typeof payload.phone === "string" ? payload.phone : "");
    const password = typeof payload.password === "string" ? payload.password : "";
    const displayName = typeof payload.display_name === "string" ? payload.display_name.trim() : "";
    const accountType = payload.account_type === "employer" ? "employer" : "job_seeker";
    const rawReferral = typeof payload.referral_code === "string" ? payload.referral_code.trim().toUpperCase() : "";
    const referralCode = /^[A-HJ-NP-Z2-9]{6,16}$/.test(rawReferral) ? rawReferral : null;

    if (!phone) return json(400, { error: "أدخل رقم هاتف يمني صحيحاً." });
    if (password.length < 8 || password.length > 128) return json(400, { error: "كلمة المرور يجب أن تكون 8 أحرف على الأقل." });
    if (displayName.length < 2 || displayName.length > 100) return json(400, { error: "أدخل اسماً صحيحاً من حرفين على الأقل." });

    const forwardedFor = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const clientIp = forwardedFor || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "unavailable";
    const [ipHash, phoneHash] = await Promise.all([sha256(clientIp), sha256(phone)]);

    const { data: allowed, error: limitError } = await supabaseAdmin.rpc("consume_phone_signup_rate_limit", {
      p_ip_hash: ipHash,
      p_phone_hash: phoneHash,
    });
    if (limitError) {
      console.error("Phone signup rate-limit check failed:", limitError.message);
      return json(503, { error: "تعذر التحقق من طلب التسجيل حالياً. حاول لاحقاً." });
    }
    if (allowed !== true) return json(429, { error: "تم تجاوز عدد محاولات التسجيل. حاول بعد ساعة." });

    const { data: existing, error: lookupError } = await supabaseAdmin
      .from("profiles").select("id").eq("phone_number", phone).maybeSingle();
    if (lookupError) {
      console.error("Phone duplicate lookup failed:", lookupError.message);
      return json(503, { error: "تعذر التحقق من رقم الهاتف حالياً." });
    }
    if (existing) return json(409, { error: "رقم الهاتف مسجل مسبقاً. سجّل الدخول بكلمة المرور." });

    const digits = phone.replace(/\D/g, "");
    const internalEmail = `phone-${digits}@phone.fursati.invalid`;
    const { data, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: internalEmail,
      password,
      email_confirm: true,
      user_metadata: {
        auth_method: "phone",
        phone_number: phone,
        display_name: displayName,
        account_type: accountType,
        ...(referralCode ? { referral_code: referralCode } : {}),
      },
    });

    if (createError || !data.user) {
      console.error("Phone account creation failed:", createError?.message || "User was not returned");
      const message = createError?.message || "";
      if (/duplicate|already|unique|phone_unique/i.test(message)) {
        return json(409, { error: "رقم الهاتف مسجل مسبقاً. سجّل الدخول بكلمة المرور." });
      }
      return json(400, { error: "تعذر إنشاء الحساب. تحقق من البيانات وحاول مجدداً." });
    }

    return json(200, { ok: true });
  } catch (error) {
    console.error("Phone registration request failed:", error instanceof Error ? error.message : "Unknown error");
    return json(400, { error: "تعذر معالجة طلب التسجيل. تحقق من البيانات وحاول مجدداً." });
  }
});
