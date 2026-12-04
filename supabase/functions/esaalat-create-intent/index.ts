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
  const walletId = Deno.env.get("ESAALAT_WALLET_ID");
  if (!supabaseUrl || !anonKey || !serviceKey || !clientId || !clientSecret || !walletId) {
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

  let body: { purpose?: string; contact_unlock_id?: string; provider?: string; pay_for_both?: boolean };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400); }

  const purpose = body.purpose;
  if (purpose !== "registration" && purpose !== "contact_unlock") {
    return json({ error: "Unsupported payment purpose." }, 400);
  }
  const amount = purpose === "registration" ? 200 : (body.pay_for_both === true ? 400 : 200);
  let contactUnlockId: string | null = null;

  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("registration_paid").eq("id", user.id).maybeSingle();
  if (profileError) return json({ error: "Could not verify registration status." }, 500);
  if (!profile) return json({ error: "Account profile was not found." }, 404);

  if (purpose === "registration") {
    if (profile.registration_paid === true) {
      return json({ error: "Registration has already been paid or the account is grandfathered." }, 409);
    }

    const { data: existing, error: existingError } = await admin.from("payment_transactions")
      .select("id,status").eq("payer_id", user.id).eq("purpose", "registration")
      .in("status", ["pending", "under_review", "verified"]).limit(1).maybeSingle();
    if (existingError) return json({ error: "Could not check existing registration payments." }, 500);
    if (existing?.status === "verified") return json({ error: "Registration has already been paid." }, 409);
    if (existing) return json({ error: "There is already an active registration payment.", payment_id: existing.id }, 409);
  } else {
    if (profile.registration_paid !== true) {
      return json({ error: "Complete registration payment before opening contact requests." }, 403);
    }
    contactUnlockId = body.contact_unlock_id ?? null;
    if (!contactUnlockId) return json({ error: "contact_unlock_id is required." }, 400);
    const { data: unlock, error } = await admin.from("contact_unlocks").select("*")
      .eq("id", contactUnlockId).maybeSingle();
    if (error || !unlock) return json({ error: "Contact request not found." }, 404);
    if (unlock.requester_id !== user.id && unlock.target_user_id !== user.id) {
      return json({ error: "You are not a participant in this contact request." }, 403);
    }
    const alreadyPaid = unlock.requester_id === user.id ? unlock.requester_paid : unlock.target_paid;
    if (alreadyPaid) return json({ error: "Your share has already been paid." }, 409);
    if (amount === 400 && (unlock.requester_paid || unlock.target_paid)) {
      return json({ error: "The full 400 YER option is available only before either participant has paid." }, 409);
    }
    const { data: activeRows, error: activeError } = await admin.from("payment_transactions")
      .select("id,payer_id,amount_yer").eq("contact_unlock_id", contactUnlockId)
      .eq("purpose", "contact_unlock").in("status", ["pending", "under_review"]);
    if (activeError) return json({ error: "Could not verify active contact payment requests." }, 500);
    if ((activeRows ?? []).length > 0) {
      return json({ error: "There is already an active payment request for this contact link. Complete or resolve it before creating another." }, 409);
    }

    const { data: paidRows, error: paidError } = await admin.from("payment_transactions")
      .select("amount_yer").eq("contact_unlock_id", contactUnlockId)
      .eq("purpose", "contact_unlock").eq("status", "verified");
    if (paidError) return json({ error: "Could not verify existing contact payments." }, 500);
    const verifiedTotal = (paidRows ?? []).reduce((sum, row) => sum + Number(row.amount_yer), 0);
    if (verifiedTotal + amount > 400) {
      return json({ error: "The remaining amount is less than the selected payment." }, 409);
    }
  }

  const tokenResponse = await fetch("https://api.esaalat.com/api/v1/merchant/token", {
    method: "POST",
    headers: { "ESAALAT-CLIENT-ID": clientId, "ESAALAT-CLIENT-SECRET": clientSecret },
  });
  if (!tokenResponse.ok) return json({ error: "Could not authenticate with Esaalat." }, 502);
  const tokenData = await tokenResponse.json();
  const accessToken = tokenData.access ?? tokenData.access_token ?? tokenData.token;
  if (!accessToken) return json({ error: "Esaalat did not return an access token." }, 502);

  const paymentId = crypto.randomUUID();
  const intentResponse = await fetch("https://api.esaalat.com/api/v1/merchant/intents/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "ESAALAT-IDEMPOTENCY-KEY": paymentId,
    },
    body: JSON.stringify({
      wallet: walletId,
      amount: String(amount),
      currency: "YER",
      external_order_id: paymentId,
      notes: purpose === "registration" ? "رسوم تسجيل حساب فرصتي للعمل" : "رسوم فتح التواصل - حصة طرف واحد",
    }),
  });
  const intent = await intentResponse.json();
  if (!intentResponse.ok) return json({ error: "Esaalat could not create the payment request.", details: intent }, 502);

  const { data: payment, error: insertError } = await admin.from("payment_transactions").insert({
    payer_id: user.id,
    purpose,
    amount_yer: amount,
    provider: "esaalat",
    esaalat_intent_id: intent.id,
    esaalat_order_id: paymentId,
    esaalat_payment_code: intent.code ?? null,
    esaalat_wallet_id: walletId,
    esaalat_provider: "jaib",
    contact_unlock_id: contactUnlockId,
    status: "pending",
  }).select("id,amount_yer,purpose,created_at,esaalat_payment_code").single();

  if (insertError) {
    // Intent remains safely identifiable by external_order_id for reconciliation.
    return json({ error: "Payment intent was created but could not be saved locally.", order_id: paymentId }, 500);
  }

  return json({
    payment: {
      id: payment.id,
      amount_yer: payment.amount_yer,
      purpose: payment.purpose,
      receipt_status: "pending",
      payment_code: payment.esaalat_payment_code,
      pay_url: intent.pay_url ?? null,
      expires_at: intent.expires_at ?? null,
    },
  }, 201);
});
