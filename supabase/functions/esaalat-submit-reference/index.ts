import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientId = Deno.env.get("ESAALAT_CLIENT_ID");
  const clientSecret = Deno.env.get("ESAALAT_CLIENT_SECRET");
  if (!supabaseUrl || !anonKey || !serviceKey || !clientId || !clientSecret) {
    return json({ error: "Payment service is not configured." }, 503);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Authentication required." }, 401);
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: "Invalid session." }, 401);

  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("is_active").eq("id", user.id).maybeSingle();
  if (profileError || !profile) return json({ error: "Could not verify account status." }, 500);
  if (profile.is_active !== true) return json({ error: "حسابك غير نشط حالياً، لا يمكن إرسال مرجع دفع." }, 403);

  let body: { payment_id?: string; reference?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
  const paymentId = body.payment_id?.trim();
  const reference = body.reference?.trim();
  if (!paymentId || !reference || reference.length > 128) {
    return json({ error: "A payment ID and a valid wallet reference are required." }, 400);
  }

  const { data: payment, error: paymentError } = await admin.from("payment_transactions")
    .select("id,esaalat_intent_id,status")
    .eq("id", paymentId).eq("payer_id", user.id).eq("provider", "esaalat")
    .maybeSingle();
  if (paymentError || !payment) return json({ error: "Payment not found." }, 404);
  if (payment.status !== "pending") return json({ error: "Only pending payments accept a reference." }, 409);
  if (!payment.esaalat_intent_id) return json({ error: "Esaalat intent is missing." }, 409);

  let tokenResponse: Response;
  try {
    tokenResponse = await fetch("https://api.esaalat.com/api/v1/merchant/token", {
      method: "POST",
      headers: { "ESAALAT-CLIENT-ID": clientId, "ESAALAT-CLIENT-SECRET": clientSecret },
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    return json({ error: "تعذر الاتصال بإيصالات للتحقق من مرجع التحويل. لم يتغير وضع طلب الدفع؛ حاول لاحقاً." }, 502);
  }
  if (!tokenResponse.ok) return json({ error: "Could not authenticate with Esaalat." }, 502);
  let tokenData: Record<string, unknown>;
  try { tokenData = await tokenResponse.json(); }
  catch { return json({ error: "Esaalat returned an unreadable authentication response." }, 502); }
  const accessToken = tokenData.access ?? tokenData.access_token ?? tokenData.token;
  if (typeof accessToken !== "string" || !accessToken) {
    return json({ error: "Esaalat did not return an access token." }, 502);
  }

  let response: Response;
  try {
    response = await fetch(
      `https://api.esaalat.com/api/v1/merchant/intents/${encodeURIComponent(payment.esaalat_intent_id)}/`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ reference }),
        signal: AbortSignal.timeout(15000),
      },
    );
  } catch {
    return json({ error: "انقطع الاتصال بإيصالات أثناء إرسال المرجع. لم نغيّر حالة الدفع؛ حدّث الطلب قبل إعادة المحاولة." }, 502);
  }
  let result: Record<string, unknown>;
  try { result = await response.json(); }
  catch { return json({ error: "Esaalat returned an unreadable reference response." }, 502); }
  if (!response.ok) {
    return json({ error: "Esaalat rejected the wallet reference.", details: result }, 422);
  }

  // Persist that the reference was submitted. The webhook accepts both pending
  // and under_review, and subsequent client retries are rejected by the state guard.
  const { data: updatedPayment, error: updateError } = await admin.from("payment_transactions")
    .update({
      status: "under_review",
      review_note: "Wallet reference submitted to Esaalat; awaiting verified webhook.",
      updated_at: new Date().toISOString(),
    })
    .eq("id", payment.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (updateError) return json({ error: "Reference was accepted by Esaalat but its local status could not be updated." }, 500);

  if (!updatedPayment) {
    const { data: currentPayment, error: currentError } = await admin.from("payment_transactions")
      .select("status")
      .eq("id", payment.id)
      .eq("payer_id", user.id)
      .maybeSingle();
    if (currentError || !currentPayment || !["under_review", "verified"].includes(currentPayment.status)) {
      return json({ error: "Payment status changed; refresh the payment record before retrying." }, 409);
    }
    return json({ received: true, verified: currentPayment.status === "verified", status: currentPayment.status });
  }

  return json({ received: true, status: result.status ?? "submitted" });
});
