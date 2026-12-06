import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function verifySignature(secret: string, rawBody: string, header: string | null): Promise<boolean> {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((part) => {
    const [key, value] = part.trim().split("=", 2);
    return [key, value];
  }));
  const timestamp = parts.t;
  const supplied = parts.v1;
  if (!timestamp || !supplied || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC", key, new TextEncoder().encode(`${timestamp}.${rawBody}`),
  );
  const expected = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== supplied.length) return false;
  let mismatch = 0;
  for (let i = 0; i < expected.length; i++) mismatch |= expected.charCodeAt(i) ^ supplied.toLowerCase().charCodeAt(i);
  return mismatch === 0;
}

function makeReceiptNumber() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return "FUR-" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const secret = Deno.env.get("ESAALAT_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !supabaseUrl || !serviceKey) return json({ error: "Webhook is not configured." }, 503);

  const rawBody = await req.text();
  if (!await verifySignature(secret, rawBody, req.headers.get("X-Esaalat-Signature"))) {
    return json({ error: "Invalid webhook signature." }, 401);
  }

  let event: Record<string, unknown>;
  try { event = JSON.parse(rawBody); } catch { return json({ error: "Invalid JSON." }, 400); }
  if (event.event !== "payment.verified") return json({ received: true, ignored: true });

  const orderId = String(event.order_id ?? "");
  const intentId = String(event.intent_id ?? "");
  if (!orderId || !intentId || event.status !== "VERIFIED" || event.currency !== "YER") {
    return json({ error: "Incomplete verified-payment event." }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: payment, error: findError } = await admin.from("payment_transactions")
    .select("*")
    .eq("provider", "esaalat")
    .eq("esaalat_intent_id", intentId)
    .eq("esaalat_order_id", orderId)
    .maybeSingle();
  if (findError) return json({ error: "Could not look up the payment." }, 500);
  if (!payment) {
    const { data: renewalPayment, error: renewalFindError } = await admin.from("conversation_renewal_payments")
      .select("*").eq("esaalat_intent_id", intentId).eq("esaalat_order_id", orderId).maybeSingle();
    if (renewalFindError || !renewalPayment) return json({ error: "Matching Esaalat payment not found." }, 404);
    if (renewalPayment.status === "verified") return json({ received: true, duplicate: true });
    if (renewalPayment.status !== "pending" && renewalPayment.status !== "under_review") {
      return json({ error: "Renewal payment is not in a verifiable state." }, 409);
    }
    if (String(event.wallet_id ?? "") !== String(renewalPayment.esaalat_wallet_id)) {
      return json({ error: "Payment wallet mismatch." }, 409);
    }
    const expectedRenewalAmount = Number(renewalPayment.amount_yer);
    const receivedRenewalAmount = Number(event.amount);
    if (!Number.isFinite(receivedRenewalAmount) || receivedRenewalAmount !== expectedRenewalAmount) {
      await admin.from("conversation_renewal_payments").update({
        status: "under_review", review_note: "Esaalat amount mismatch; manual reconciliation is required.",
      }).eq("id", renewalPayment.id).in("status", ["pending", "under_review"]);
      return json({ error: "Payment amount mismatch." }, 409);
    }
    const renewalReference = String(event.reference ?? "").trim();
    if (!renewalReference || renewalReference.length > 128) {
      return json({ error: "Verified payment event has no valid provider reference." }, 400);
    }
    const renewalReceipt = makeReceiptNumber();
    const renewalVerifiedAt = new Date().toISOString();
    const { data: renewalFinalized, error: renewalFinalizeError } = await admin.rpc("finalize_conversation_renewal_payment", {
      p_payment_id: renewalPayment.id,
      p_provider_reference: renewalReference,
      p_receipt_number: renewalReceipt,
      p_verified_at: renewalVerifiedAt,
    });
    if (renewalFinalizeError) return json({ error: "Could not atomically finalize conversation renewal.", detail: renewalFinalizeError.message }, 500);
    if (renewalFinalized !== true) return json({ received: true, duplicate: true });
    await admin.from("notifications").insert({
      user_id: renewalPayment.payer_id,
      title: "تم تأكيد دفعة تجديد المحادثة",
      body: `تم تأكيد مبلغ ${expectedRenewalAmount} ريال يمني. رقم الإيصال: ${renewalReceipt}`,
      kind: "conversation_renewal_payment",
      related_id: renewalPayment.renewal_id,
    });
    return json({ received: true, verified: true, receipt_number: renewalReceipt, renewal: true });
  }
  if (payment.status === "verified") return json({ received: true, duplicate: true });
  if (payment.status !== "pending" && payment.status !== "under_review") {
    return json({ error: "Payment is not in a verifiable state." }, 409);
  }
  if (!payment.esaalat_wallet_id || String(event.wallet_id ?? "") !== String(payment.esaalat_wallet_id)) {
    return json({ error: "Payment wallet mismatch." }, 409);
  }
  // The signed event's wallet_id is the authoritative wallet identity.
  // Provider labels are display metadata and may vary in case or naming.
  // Do not reject a valid payment because a provider label was hard-coded.

  const providerReference = String(event.reference ?? "").trim();
  if (!providerReference || providerReference.length > 128) {
    return json({ error: "Verified payment event has no valid provider reference." }, 400);
  }

  const expectedAmount = Number(payment.amount_yer);
  const receivedAmount = Number(event.amount);
  if (!Number.isFinite(receivedAmount) || receivedAmount !== expectedAmount) {
    await admin.from("payment_transactions").update({
      // Keep the reservation active: the provider may have received a real
      // transfer for the wrong amount, which requires reconciliation rather
      // than allowing an automatic replacement payment.
      status: "under_review",
      review_note: "Esaalat amount mismatch; manual reconciliation is required.",
      updated_at: new Date().toISOString(),
    }).eq("id", payment.id).in("status", ["pending", "under_review"]);
    return json({ error: "Payment amount mismatch." }, 409);
  }

  const receiptNumber = makeReceiptNumber();
  const verifiedAt = new Date().toISOString();
  const { data: finalized, error: finalizeError } = await admin.rpc("finalize_esaalat_payment", {
    p_payment_id: payment.id,
    p_provider_reference: providerReference,
    p_receipt_number: receiptNumber,
    p_verified_at: verifiedAt,
  });
  if (finalizeError) return json({ error: "Could not atomically finalize payment.", detail: finalizeError.message }, 500);
  if (finalized !== true) return json({ received: true, duplicate: true });

  await admin.from("notifications").insert({
    user_id: payment.payer_id,
    title: "تم تأكيد الدفع وإصدار الإيصال",
    body: `تم تأكيد مبلغ ${expectedAmount} ريال يمني. رقم الإيصال: ${receiptNumber}`,
    kind: "payment_verified",
    related_id: payment.id,
  });

  return json({ received: true, verified: true, receipt_number: receiptNumber });
});
