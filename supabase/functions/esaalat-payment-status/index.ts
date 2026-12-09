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
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return json({ error: "Payment status service is not configured." }, 503);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Authentication required." }, 401);
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: "Invalid session." }, 401);

  let body: { payment_code?: string };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
  const paymentCode = body.payment_code?.trim();
  if (!paymentCode || paymentCode.length > 128) return json({ error: "A valid payment code is required." }, 400);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: payment, error } = await admin.from("payment_transactions")
    .select("status,receipt_number,purpose,amount_yer")
    .eq("payer_id", user.id)
    .eq("provider", "esaalat")
    .eq("esaalat_payment_code", paymentCode)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) return json({ error: "Could not retrieve payment status." }, 500);
  if (!payment) return json({ error: "Payment code was not found for this account." }, 404);

  return json({
    payment: {
      status: payment.status,
      receipt_number: payment.receipt_number,
      purpose: payment.purpose,
      amount_yer: payment.amount_yer,
      verified: payment.status === "verified",
    },
  });
});
