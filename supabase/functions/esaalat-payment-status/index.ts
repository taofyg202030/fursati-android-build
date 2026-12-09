import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

function receiptNumber() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return "FUR-" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientId = Deno.env.get("ESAALAT_CLIENT_ID")?.trim();
  const clientSecret = Deno.env.get("ESAALAT_CLIENT_SECRET")?.trim();
  if (!supabaseUrl || !anonKey || !serviceKey || !clientId || !clientSecret) {
    return json({ error: "Payment status service is not configured." }, 503);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Authentication required." }, 401);
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: "Invalid session." }, 401);

  let body: { payment_id?: string; payment_code?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
  const paymentId = body.payment_id?.trim();
  const paymentCode = body.payment_code?.trim();
  if ((!paymentId || paymentId.length > 64) && (!paymentCode || paymentCode.length > 128)) {
    return json({ error: "A valid payment identifier is required." }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  let query = admin.from("payment_transactions")
    .select("id,status,receipt_number,purpose,amount_yer,esaalat_intent_id,esaalat_order_id,esaalat_wallet_id,provider_reference,payer_id")
    .eq("payer_id", user.id)
    .eq("provider", "esaalat");
  query = paymentId ? query.eq("id", paymentId) : query.eq("esaalat_payment_code", paymentCode);
  const { data: payment, error } = await query.maybeSingle();
  if (error) return json({ error: "Could not retrieve payment status." }, 500);
  if (!payment) return json({ error: "Payment was not found for this account." }, 404);

  // A previously verified local record is already final.
  if (payment.status === "verified") {
    return json({ payment: { status: "verified", receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: true } });
  }
  if (!payment.esaalat_intent_id || !payment.esaalat_order_id || !payment.esaalat_wallet_id) {
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false } });
  }

  // Backfill missed webhook deliveries using Esaalat's authenticated intent API.
  // No client-supplied reference or status is trusted.
  let tokenResponse: Response;
  try {
    tokenResponse = await fetch("https://api.esaalat.com/api/v1/merchant/token", {
      method: "POST",
      headers: { "ESAALAT-CLIENT-ID": clientId, "ESAALAT-CLIENT-SECRET": clientSecret },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false } });
  }
  if (!tokenResponse.ok) {
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false } });
  }
  let tokenData: Record<string, unknown>;
  try { tokenData = await tokenResponse.json(); } catch {
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false } });
  }
  const access = tokenData.access ?? tokenData.access_token ?? tokenData.token;
  if (typeof access !== "string" || !access) {
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false } });
  }

  let intentResponse: Response;
  try {
    intentResponse = await fetch(
      "https://api.esaalat.com/api/v1/merchant/intents/" + encodeURIComponent(payment.esaalat_intent_id) + "/",
      { headers: { Authorization: "Bearer " + access }, signal: AbortSignal.timeout(10000) },
    );
  } catch {
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false } });
  }
  if (!intentResponse.ok) {
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false } });
  }
  let intent: Record<string, unknown>;
  try { intent = await intentResponse.json(); } catch {
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false } });
  }

  const providerStatus = String(intent.status ?? "").toUpperCase();
  if (providerStatus !== "VERIFIED") {
    // Do not downgrade or finalize based on non-verified provider states here.
    return json({ payment: { status: payment.status, receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false, provider_status: providerStatus || "UNKNOWN" } });
  }

  const intentIdMatches = String(intent.id ?? "") === payment.esaalat_intent_id;
  const orderMatches = String(intent.external_order_id ?? "") === payment.esaalat_order_id;
  const walletMatches = String(intent.wallet_id ?? "") === payment.esaalat_wallet_id;
  const currencyMatches = String(intent.currency ?? "").toUpperCase() === "YER";
  const receivedAmount = Number(intent.payable_amount ?? intent.amount ?? intent.base_amount);
  const amountMatches = Number.isFinite(receivedAmount) && receivedAmount === Number(payment.amount_yer);
  const providerReference = String(intent.reference ?? "").trim();

  if (!intentIdMatches || !orderMatches || !walletMatches || !currencyMatches || !amountMatches || !providerReference || providerReference.length > 128) {
    console.error("ESAALAT_STATUS_RECONCILIATION_MISMATCH", {
      payment_id: payment.id, intent_id_match: intentIdMatches, order_match: orderMatches,
      wallet_match: walletMatches, currency_match: currencyMatches, amount_match: amountMatches,
      reference_present: Boolean(providerReference),
    });
    return json({ payment: { status: "under_review", receipt_number: payment.receipt_number, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: false, provider_status: "VERIFIED_NEEDS_REVIEW" } });
  }

  const receipt = receiptNumber();
  const verifiedAt = typeof intent.verified_at === "string" ? intent.verified_at : new Date().toISOString();
  const { data: finalized, error: finalizeError } = await admin.rpc("finalize_esaalat_payment", {
    p_payment_id: payment.id,
    p_provider_reference: providerReference,
    p_receipt_number: receipt,
    p_verified_at: verifiedAt,
  });
  if (finalizeError) {
    console.error("ESAALAT_STATUS_FINALIZE_ERROR", payment.id, finalizeError.message);
    return json({ error: "Verified payment requires reconciliation." }, 500);
  }

  if (finalized === true) {
    return json({ payment: { status: "verified", receipt_number: receipt, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: true } });
  }

  const { data: latest } = await admin.from("payment_transactions")
    .select("status,receipt_number").eq("id", payment.id).maybeSingle();
  const finalStatus = latest?.status ?? payment.status;
  return json({ payment: { status: finalStatus, receipt_number: latest?.receipt_number ?? null, purpose: payment.purpose, amount_yer: payment.amount_yer, verified: finalStatus === "verified" } });
});
