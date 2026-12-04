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
    .select("*").eq("esaalat_intent_id", intentId).maybeSingle();
  if (findError || !payment) return json({ error: "Matching payment not found." }, 404);
  if (payment.status === "verified") return json({ received: true, duplicate: true });

  const expectedAmount = Number(payment.amount_yer);
  const receivedAmount = Number(event.amount);
  if (!Number.isFinite(receivedAmount) || receivedAmount !== expectedAmount) {
    await admin.from("payment_transactions").update({
      status: "failed",
      review_note: "Esaalat amount mismatch; payment was not activated.",
      updated_at: new Date().toISOString(),
    }).eq("id", payment.id);
    return json({ error: "Payment amount mismatch." }, 409);
  }

  const receiptNumber = makeReceiptNumber();
  const { data: updated, error: updateError } = await admin.from("payment_transactions").update({
    status: "verified",
    provider_reference: String(event.reference ?? ""),
    receipt_number: receiptNumber,
    verified_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    review_note: null,
  }).eq("id", payment.id).neq("status", "verified")
    .select("id").maybeSingle();
  if (updateError) return json({ error: "Could not finalize payment." }, 500);
  if (!updated) return json({ received: true, duplicate: true });

  if (payment.purpose === "contact_unlock" && payment.contact_unlock_id) {
    const { data: unlock, error: unlockError } = await admin.from("contact_unlocks")
      .select("*").eq("id", payment.contact_unlock_id).single();
    if (unlockError || !unlock) return json({ error: "Payment verified; contact request requires reconciliation." }, 202);
    const patch = unlock.requester_id === payment.payer_id
      ? { requester_paid: true }
      : unlock.target_user_id === payment.payer_id ? { target_paid: true } : null;
    if (!patch) return json({ error: "Payment verified; payer does not match request." }, 202);
    const { error: patchError } = await admin.from("contact_unlocks")
      .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", unlock.id);
    if (patchError) return json({ error: "Payment verified; contact unlock update is pending reconciliation." }, 202);
  }

  await admin.from("notifications").insert({
    user_id: payment.payer_id,
    title: "تم تأكيد الدفع وإصدار الإيصال",
    body: `تم تأكيد مبلغ ${expectedAmount} ريال يمني. رقم الإيصال: ${receiptNumber}`,
    kind: "payment_verified",
    related_id: payment.id,
  });

  return json({ received: true, verified: true, receipt_number: receiptNumber });
});
