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

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const clientId = Deno.env.get("ESAALAT_CLIENT_ID");
  const clientSecret = Deno.env.get("ESAALAT_CLIENT_SECRET");
  const walletId = Deno.env.get("ESAALAT_WALLET_ID");
  if (!url || !anon || !service || !clientId || !clientSecret || !walletId) {
    return json({ error: "Payment service is not configured." }, 503);
  }
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "Authentication required." }, 401);
  const userClient = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: "Invalid session." }, 401);

  let body: { conversation_id?: string; pay_for_both?: boolean };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
  const conversationId = body.conversation_id;
  if (!conversationId) return json({ error: "conversation_id is required." }, 400);
  const payForBoth = body.pay_for_both === true;
  const amount = payForBoth ? 400 : 200;

  const { data: member } = await admin.from("conversation_members")
    .select("conversation_id").eq("conversation_id", conversationId).eq("user_id", user.id).maybeSingle();
  if (!member) return json({ error: "You are not a participant in this conversation." }, 403);

  const { data: conversation, error: conversationError } = await admin.from("conversations")
    .select("id,word_limit,words_used,renewal_cycle,is_open,contact_unlock_id")
    .eq("id", conversationId).maybeSingle();
  if (conversationError || !conversation) return json({ error: "Conversation not found." }, 404);
  if (conversation.is_open && Number(conversation.words_used) < Number(conversation.word_limit)) {
    return json({ error: "Renewal is available after the shared 1,000-word balance is exhausted." }, 409);
  }

  const { data: unlock, error: unlockError } = await admin.from("contact_unlocks")
    .select("requester_id,target_user_id").eq("id", conversation.contact_unlock_id).maybeSingle();
  if (unlockError || !unlock) return json({ error: "Conversation participants could not be verified." }, 500);

  let { data: renewal, error: renewalError } = await admin.from("conversation_renewals")
    .select("*").eq("conversation_id", conversationId).eq("status", "pending").maybeSingle();
  if (renewalError) return json({ error: "Could not load renewal state." }, 500);
  if (!renewal) {
    const { data: created, error: createError } = await admin.from("conversation_renewals").insert({
      conversation_id: conversationId,
      cycle_no: Number(conversation.renewal_cycle || 0) + 1,
      requester_id: unlock.requester_id,
      target_user_id: unlock.target_user_id,
      status: "pending",
    }).select("*").single();
    if (createError || !created) {
      const { data: concurrent } = await admin.from("conversation_renewals")
        .select("*").eq("conversation_id", conversationId).eq("status", "pending").maybeSingle();
      if (!concurrent) return json({ error: "Could not safely start the renewal. Please refresh and retry." }, 409);
      renewal = concurrent;
    } else renewal = created;
  }

  const alreadyPaid = renewal.requester_id === user.id ? renewal.requester_paid : renewal.target_paid;
  if (alreadyPaid) return json({ error: "Your renewal share has already been confirmed." }, 409);
  if (payForBoth && (renewal.requester_paid || renewal.target_paid)) {
    return json({ error: "The 400 YER option is available only before either share is confirmed." }, 409);
  }

  const { data: existing } = await admin.from("conversation_renewal_payments")
    .select("*").eq("renewal_id", renewal.id).eq("payer_id", user.id)
    .in("status", ["pending", "under_review"]).order("created_at", { ascending: false }).limit(1).maybeSingle();

  const tokenResponse = await fetch("https://api.esaalat.com/api/v1/merchant/token", {
    method: "POST", headers: { "ESAALAT-CLIENT-ID": clientId, "ESAALAT-CLIENT-SECRET": clientSecret },
  });
  if (!tokenResponse.ok) return json({ error: "Could not authenticate with Esaalat." }, 502);
  const tokenData = await tokenResponse.json();
  const token = tokenData.access ?? tokenData.access_token ?? tokenData.token;
  if (!token) return json({ error: "Esaalat did not return an access token." }, 502);

  let local = existing;
  if (local) {
    if (Number(local.amount_yer) !== amount) return json({ error: "There is already an active payment attempt for a different amount. Complete or let it expire first." }, 409);
    if (local.esaalat_intent_id) {
      const response = await fetch(`https://api.esaalat.com/api/v1/merchant/intents/${encodeURIComponent(local.esaalat_intent_id)}/`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) return json({ error: "Could not verify the existing payment request." }, 502);
      const intent = await response.json();
      const status = String(intent.status ?? "").toUpperCase();
      if (!["EXPIRED", "CANCELLED", "WRONG_AMOUNT"].includes(status)) {
        return json({ payment: { id: local.id, amount_yer: local.amount_yer, payment_code: local.payment_code, pay_url: intent.pay_url ?? null, expires_at: intent.expires_at ?? null }, resumed: true });
      }
      await admin.from("conversation_renewal_payments").update({ status: "failed", review_note: `Esaalat intent ended with status ${status}.` }).eq("id", local.id);
      local = null;
    }
  }

  if (!local) {
    const orderId = crypto.randomUUID();
    const { data: reservation, error: reserveError } = await admin.from("conversation_renewal_payments").insert({
      renewal_id: renewal.id, payer_id: user.id, amount_yer: amount,
      provider: "esaalat", esaalat_order_id: orderId, esaalat_wallet_id: walletId, status: "pending",
    }).select("*").single();
    if (reserveError || !reservation) return json({ error: "Could not reserve the renewal payment safely. Refresh and retry." }, 409);
    local = reservation;
  }

  const intentResponse = await fetch("https://api.esaalat.com/api/v1/merchant/intents/", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "ESAALAT-IDEMPOTENCY-KEY": local.esaalat_order_id },
    body: JSON.stringify({
      wallet: walletId, amount: String(amount), currency: "YER", external_order_id: local.esaalat_order_id,
      notes: amount === 400 ? "تجديد المحادثة للطرفين - رصيد 1000 كلمة في منصة فرصتي للعمل" : "تجديد حصة طرف واحد للمحادثة - 200 ريال يمني في منصة فرصتي للعمل",
    }),
  });
  let intent: Record<string, unknown>;
  try { intent = await intentResponse.json(); } catch { return json({ error: "Esaalat returned an unreadable response. Retry will reuse the same payment key." }, 502); }
  if (!intentResponse.ok) return json({ error: "Esaalat could not create the renewal payment request." }, 502);
  const intentId = typeof intent.id === "string" ? intent.id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(intentId)) {
    return json({ error: "Esaalat returned an invalid payment intent identifier." }, 502);
  }
  if (intent.external_order_id !== undefined && intent.external_order_id !== local.esaalat_order_id) {
    return json({ error: "Esaalat order identifier mismatch." }, 502);
  }
  const { data: saved, error: saveError } = await admin.from("conversation_renewal_payments")
    .update({ esaalat_intent_id: intentId, payment_code: typeof intent.code === "string" ? intent.code : null })
    .eq("id", local.id).eq("status", "pending").select("id,amount_yer,payment_code").single();
  if (saveError || !saved) return json({ error: "Payment intent exists but needs local reconciliation." }, 500);

  return json({ payment: { id: saved.id, amount_yer: saved.amount_yer, payment_code: saved.payment_code, pay_url: intent.pay_url ?? null, expires_at: intent.expires_at ?? null } }, 201);
});
