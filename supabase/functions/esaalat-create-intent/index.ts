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
  const clientId = Deno.env.get("ESAALAT_CLIENT_ID")?.trim();
  const clientSecret = Deno.env.get("ESAALAT_CLIENT_SECRET")?.trim();
  const walletId = Deno.env.get("ESAALAT_WALLET_ID")?.trim();
  if (clientId && !/^[0-9a-fA-F]{32}$/.test(clientId)) {
    console.error("ESAALAT_CLIENT_ID_FORMAT_INVALID");
    return json({ error: "معرّف عميل إيصالات غير صالح التنسيق. يجب أن يكون 32 خانة سداسية عشرية من لوحة مفاتيح API." }, 503);
  }

  if (!supabaseUrl || !anonKey || !serviceKey || !clientId || !clientSecret || !walletId) {
    return json({ error: "Payment service is not configured." }, 503);
  }
  if (!/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(walletId)) {
    console.error("ESAALAT_WALLET_ID_FORMAT_INVALID");
    return json({ error: "معرّف محفظة إيصالات غير صحيح. يجب استخدام UUID الخاص بالمحفظة من لوحة إيصالات، وليس رقم الهاتف أو رقم المشترك." }, 503);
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

  let body: { purpose?: string; contact_unlock_id?: string; job_id?: string; seeker_request_id?: string; employer_search_session_id?: string; pay_for_both?: boolean; pay_for_other?: boolean };
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON." }, 400); }

  const purpose = body.purpose;
  if (purpose !== "contact_unlock" && purpose !== "job_publish" && purpose !== "seeker_request_publish" && purpose !== "job_promote" && purpose !== "seeker_request_promote" && purpose !== "employer_search") {
    return json({ error: "Unsupported payment purpose." }, 400);
  }
  if (body.pay_for_both === true && body.pay_for_other === true) return json({ error: "اختر الدفع عن الطرفين أو عن الطرف الآخر، وليس الخيارين معاً." }, 400);
  const payForOther = purpose === "contact_unlock" && body.pay_for_other === true;
  const amount = purpose === "job_publish" || purpose === "job_promote" || purpose === "seeker_request_publish" || purpose === "seeker_request_promote" || purpose === "employer_search" ? 200 : (body.pay_for_both === true ? 400 : 200);
  let contactUnlockId: string | null = null;
  let jobId: string | null = null;
  let seekerRequestId: string | null = null;
  let employerSearchSessionId: string | null = null;
  let reservedPayment: { id: string; orderId: string; amount: number } | null = null;

  const { data: profile, error: profileError } = await admin.from("profiles")
    .select("role,is_active").eq("id", user.id).maybeSingle();
  if (profileError) return json({ error: "Could not verify account status." }, 500);
  if (!profile) return json({ error: "Account profile was not found." }, 404);
  if (profile.is_active !== true) return json({ error: "حسابك غير نشط حالياً، لا يمكن إنشاء طلب دفع جديد." }, 403);
  if (purpose === "seeker_request_publish" || purpose === "seeker_request_promote") {
    if (!body.seeker_request_id) return json({ error: "معرّف طلب العمل مطلوب." }, 400);
    const { data: request, error: requestError } = await admin.from("job_seeker_requests")
      .select("id,user_id,status,is_promoted,promoted_until").eq("id", body.seeker_request_id).maybeSingle();
    if (requestError || !request || request.user_id !== user.id || (purpose === "seeker_request_publish" ? request.status !== "draft" : request.status !== "published" || (request.is_promoted && request.promoted_until && Date.parse(request.promoted_until) > Date.now()))) {
      return json({ error: "لا يمكن دفع رسوم هذا الطلب؛ تحقق من ملكيته وحالته." }, 403);
    }
  }

  let tokenResponse: Response;
  try {
    tokenResponse = await fetch("https://api.esaalat.com/api/v1/merchant/token", {
      method: "POST",
      headers: { "ESAALAT-CLIENT-ID": clientId, "ESAALAT-CLIENT-SECRET": clientSecret },
      signal: AbortSignal.timeout(12000),
    });
  } catch (error) {
    console.error("ESAALAT_TOKEN_NETWORK_ERROR", error instanceof Error ? error.name : "unknown");
    return json({ error: "تعذر الاتصال بخدمة إيصالات حالياً. لم يتم إنشاء طلب دفع أو خصم أي مبلغ. حاول لاحقاً." }, 502);
  }
  if (!tokenResponse.ok) {
    const retryAfterHeader = tokenResponse.headers.get("retry-after");
    const retryAfterSeconds = retryAfterHeader && /^\d+$/.test(retryAfterHeader)
      ? Math.min(3600, Math.max(1, Number(retryAfterHeader)))
      : tokenResponse.status === 429 ? 60 : 0;
    const providerErrorText = await tokenResponse.text().catch(() => "");
    const safeProviderError = providerErrorText
      .slice(0, 500)
      .replaceAll(clientId, "[redacted]")
      .replaceAll(clientSecret, "[redacted]")
      .replace(/(["']?(?:access_token|client_secret|secret|token)["']?\\s*[:=]\\s*["'])[^"']+(["'])/gi, "$1[redacted]$2");
    console.error("ESAALAT_TOKEN_HTTP_ERROR", tokenResponse.status, "retry_after_seconds", retryAfterSeconds, "provider_response", safeProviderError || "[empty]");
    if (tokenResponse.status === 429) {
      return json({
        error: "إيصالات فرضت حداً مؤقتاً لطلبات تسجيل الدخول. لم يتم إنشاء عملية دفع أو خصم أي مبلغ. انتظر " + retryAfterSeconds + " ثانية ثم حاول مرة واحدة.",
        provider_http_status: 429,
        retry_after_seconds: retryAfterSeconds,
        payment_created: false,
      }, 429);
    }
    return json({ error: "رفضت خدمة إيصالات تسجيل الدخول. لم يتم إنشاء طلب دفع.", provider_http_status: tokenResponse.status, payment_created: false }, 502);
  }
  let tokenData: Record<string, unknown>;
  try {
    tokenData = await tokenResponse.json();
  } catch {
    console.error("ESAALAT_TOKEN_INVALID_JSON");
    return json({ error: "أعادت إيصالات استجابة غير مفهومة أثناء تسجيل الدخول." }, 502);
  }
  const accessToken = tokenData.access ?? tokenData.access_token ?? tokenData.token;
  if (typeof accessToken !== "string" || !accessToken) {
    console.error("ESAALAT_TOKEN_MISSING_ACCESS_FIELD");
    return json({ error: "لم تُرجع إيصالات رمز الدخول المطلوب." }, 502);
  }

  let walletName: string | null = null;
  let walletAccountNumber: string | null = null;
  let walletProviderName: string | null = null;
  try {
    const walletsResponse = await fetch("https://api.esaalat.com/api/v1/merchant/wallets/", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!walletsResponse.ok) {
      console.error("ESAALAT_WALLET_LIST_HTTP_ERROR", walletsResponse.status);
      return json({ error: "تعذر التحقق من محفظة التحصيل في إيصالات. لم يتم إنشاء طلب دفع." }, 502);
    }
    const walletPayload = await walletsResponse.json();
    const walletRows = Array.isArray(walletPayload) ? walletPayload : Array.isArray(walletPayload.results) ? walletPayload.results : [];
    const receivingWallet = walletRows.find((item: Record<string, unknown>) => String(item.id ?? "") === walletId);
    if (!receivingWallet) {
      console.error("ESAALAT_RECEIVING_WALLET_NOT_ACTIVE_OR_MONITORED");
      return json({ error: "محفظة التحصيل المحددة غير موجودة ضمن المحافظ النشطة المراقبة في إيصالات. لم يتم إنشاء طلب دفع." }, 409);
    }
    walletName = typeof receivingWallet.name === "string" ? receivingWallet.name : null;
    walletAccountNumber = typeof receivingWallet.account_number === "string" ? receivingWallet.account_number : null;
    walletProviderName = typeof receivingWallet.provider_name === "string" ? receivingWallet.provider_name :
      typeof (receivingWallet.provider as Record<string, unknown> | undefined)?.name === "string" ? String((receivingWallet.provider as Record<string, unknown>).name) : null;
    if (!walletAccountNumber) {
      console.error("ESAALAT_RECEIVING_WALLET_ACCOUNT_NUMBER_MISSING");
      return json({ error: "لم تُرجع إيصالات رقم حساب محفظة التحصيل. لم يتم إنشاء طلب دفع." }, 502);
    }
  } catch (error) {
    console.error("ESAALAT_WALLET_LIST_NETWORK_ERROR", error instanceof Error ? error.name : "unknown");
    return json({ error: "تعذر الاتصال للتحقق من محفظة إيصالات. لم يتم إنشاء طلب دفع." }, 502);
  }

  const readIntent = async (intentId: string): Promise<Record<string, unknown>> => {
    const response = await fetch(
      `https://api.esaalat.com/api/v1/merchant/intents/${encodeURIComponent(intentId)}/`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) throw new Error(`Esaalat intent lookup failed (${response.status}).`);
    return await response.json();
  };

  const resumeCheckout = (row: { id: string; amount_yer: number; status?: string }, paymentPurpose: string, intent: Record<string, unknown>) =>
    json({
      payment: {
        id: row.id,
        amount_yer: Number(row.amount_yer),
        purpose: paymentPurpose,
        receipt_status: row.status === "under_review" ? "under_review" : "pending",
        payment_code: typeof intent.code === "string" ? intent.code : null,
        pay_url: typeof intent.pay_url === "string" ? intent.pay_url : typeof intent.checkout_url === "string" ? intent.checkout_url : null,
        expires_at: typeof intent.expires_at === "string" ? intent.expires_at : null,
        wallet_name: walletName,
        wallet_account_number: walletAccountNumber,
        wallet_provider_name: walletProviderName,
      },
      resumed: true,
      provider_status: String(intent.status ?? "UNKNOWN").toUpperCase(),
    });

  const expireLocalPayment = async (paymentId: string, providerStatus: string) => {
    const { error } = await admin.from("payment_transactions")
      .update({
        status: "failed",
        review_note: `Esaalat intent ended with status ${providerStatus}; a replacement may be created.`,
        updated_at: new Date().toISOString(),
      })
      .eq("id", paymentId)
      .in("status", ["pending", "under_review"]);
    if (error) throw new Error("Could not close the expired local payment.");
  };

  const isTerminalIntent = (status: string) =>
    ["EXPIRED", "CANCELLED", "WRONG_AMOUNT"].includes(status);

  if (purpose === "job_publish" || purpose === "seeker_request_publish" || purpose === "job_promote" || purpose === "seeker_request_promote" || purpose === "employer_search") {
    if (purpose === "employer_search") {
      employerSearchSessionId = body.employer_search_session_id ?? null;
      if (!employerSearchSessionId || profile.role !== "employer") return json({ error: "جلسة البحث المدفوع للمؤسسة مطلوبة." }, 400);
      const { data: employer, error: employerError } = await admin.from("employer_profiles")
        .select("verification_status").eq("user_id", user.id).maybeSingle();
      if (employerError || employer?.verification_status !== "verified") return json({ error: "يجب توثيق المؤسسة قبل البحث عن المرشحين." }, 403);
      const { data: searchSession, error: sessionError } = await admin.from("employer_search_sessions")
        .select("id,employer_id,status").eq("id", employerSearchSessionId).maybeSingle();
      if (sessionError || !searchSession || searchSession.employer_id !== user.id || searchSession.status !== "awaiting_payment")
        return json({ error: "جلسة البحث غير صالحة أو لا تخص حسابك." }, 403);
    } else if (purpose === "job_publish" || purpose === "job_promote") {
      jobId = body.job_id ?? null;
      if (!jobId) return json({ error: "job_id is required for this job payment." }, 400);
      if (profile.role !== "employer") return json({ error: "Only employer accounts may manage job listings." }, 403);
    } else {
      seekerRequestId = body.seeker_request_id ?? null;
      if (!seekerRequestId) return json({ error: "seeker_request_id is required for work-request publication." }, 400);
      if (profile.role !== "job_seeker" && profile.role !== "admin") return json({ error: "Only job-seeker accounts may publish work requests." }, 403);
    }

    if (purpose === "job_publish" || purpose === "job_promote") {
      const { data: job, error: jobError } = await admin.from("jobs")
        .select("id,employer_id,status,is_promoted,promoted_until").eq("id", jobId).maybeSingle();
      if (jobError || !job) return json({ error: "Job listing was not found." }, 404);
      if (job.employer_id !== user.id) return json({ error: "You do not own this job listing." }, 403);
      if (purpose === "job_promote" && (job.status !== "published" || (job.is_promoted && job.promoted_until && Date.parse(job.promoted_until) > Date.now()))) return json({ error: "Only an active, not-yet-promoted job can be promoted." }, 409);
      if (purpose === "job_publish" && job.status !== "draft") return json({ error: "Only a saved draft can be published." }, 409);
      const { data: employer, error: employerError } = await admin.from("employer_profiles")
        .select("verification_status").eq("user_id", user.id).maybeSingle();
      if (employerError || employer?.verification_status !== "verified") return json({ error: "Employer verification is required before publication." }, 403);
    } else if (purpose === "seeker_request_publish" || purpose === "seeker_request_promote") {
      const { data: request, error: requestError } = await admin.from("job_seeker_requests")
        .select("id,user_id,status,is_promoted,promoted_until").eq("id", seekerRequestId).maybeSingle();
      if (requestError || !request) return json({ error: "Draft work request was not found." }, 404);
      if (request.user_id !== user.id) return json({ error: "You do not own this work request." }, 403);
      if (purpose === "seeker_request_publish") {
        if (request.status === "published") return json({ error: "This work request is already published." }, 409);
        if (request.status !== "draft") return json({ error: "Only a saved draft work request can be published." }, 409);
      } else {
        if (request.status !== "published") return json({ error: "Only a published work request can be promoted." }, 409);
        if (request.is_promoted && request.promoted_until && Date.parse(request.promoted_until) > Date.now()) return json({ error: "This work request is already actively promoted." }, 409);
      }
    }

    let existingQuery = admin.from("payment_transactions")
      .select("id,status,provider,esaalat_intent_id,esaalat_order_id,amount_yer")
      .eq("payer_id", user.id).eq("purpose", purpose)
      .in("status", purpose === "job_promote" || purpose === "seeker_request_promote" ? ["pending", "under_review"] : ["pending", "under_review", "verified"]);
    if (purpose === "job_publish" || purpose === "job_promote") existingQuery = existingQuery.eq("job_id", jobId);
    else if (purpose === "seeker_request_publish" || purpose === "seeker_request_promote") existingQuery = existingQuery.eq("seeker_request_id", seekerRequestId);
    else existingQuery = existingQuery.eq("employer_search_session_id", employerSearchSessionId);
    const { data: existing, error: existingError } = await existingQuery.limit(1).maybeSingle();
    if (existingError) return json({ error: "Could not check existing publication payments." }, 500);
    if (existing?.status === "verified" && purpose !== "job_promote" && purpose !== "seeker_request_promote") return json({ error: "Publication fee has already been paid." }, 409);
    if (existing) {
      if (existing.provider !== "esaalat") return json({ error: "An active publication payment needs review." }, 409);
      if (existing.esaalat_intent_id) {
        let existingIntent: Record<string, unknown>;
        try { existingIntent = await readIntent(existing.esaalat_intent_id); }
        catch { return json({ error: "Could not verify the previous payment status with Esaalat. No new request was created." }, 502); }
        const providerStatus = String(existingIntent.status ?? "").toUpperCase();
        if (isTerminalIntent(providerStatus)) {
          try { await expireLocalPayment(existing.id, providerStatus); }
          catch { return json({ error: "The previous expired publication payment could not be closed locally." }, 500); }
        } else {
          return resumeCheckout(existing, purpose, existingIntent);
        }
      } else if (existing.esaalat_order_id) {
        if (Number(existing.amount_yer) !== amount) return json({ error: "Existing publication payment amount mismatch." }, 409);
        reservedPayment = { id: existing.id, orderId: existing.esaalat_order_id, amount: Number(existing.amount_yer) };
      } else {
        return json({ error: "An active publication payment is missing its Esaalat identifiers." }, 409);
      }
    }
  } else {
    contactUnlockId = body.contact_unlock_id ?? null;
    if (!contactUnlockId) return json({ error: "contact_unlock_id is required." }, 400);
    const { data: unlock, error } = await admin.from("contact_unlocks").select("*")
      .eq("id", contactUnlockId).maybeSingle();
    if (error || !unlock) return json({ error: "Contact request not found." }, 404);
    if (unlock.status !== "locked" || unlock.admin_review_status === "rejected") {
      return json({ error: "هذا الطلب مغلق أو مرفوض من الإدارة، ولا يمكن إنشاء دفعة جديدة له." }, 409);
    }
    if (unlock.requester_id !== user.id && unlock.target_user_id !== user.id) {
      return json({ error: "You are not a participant in this contact request." }, 403);
    }
    const alreadyPaid = unlock.requester_id === user.id ? unlock.requester_paid : unlock.target_paid;
    const otherPaid = unlock.requester_id === user.id ? unlock.target_paid : unlock.requester_paid;
    if (payForOther) {
      if (!alreadyPaid) return json({ error: "يجب تأكيد دفع حصتك 200 ريال أولاً قبل دفع حصة الطرف الآخر." }, 409);
      if (otherPaid) return json({ error: "حصة الطرف الآخر مسددة بالفعل؛ لا يلزم دفع إضافي." }, 409);
    } else if (alreadyPaid) {
      return json({ error: "حصتك مسددة بالفعل. إذا لم يدفع الطرف الآخر، يمكنك دفع 200 ريال إضافية عنه." }, 409);
    }
    if (amount === 400 && (unlock.requester_paid || unlock.target_paid)) {
      return json({ error: "The full 400 YER option is available only before either participant has paid." }, 409);
    }
    const { data: activeRows, error: activeError } = await admin.from("payment_transactions")
      .select("id,payer_id,amount_yer,status,provider,esaalat_intent_id,esaalat_order_id,covers_other_share").eq("contact_unlock_id", contactUnlockId)
      .eq("payer_id", user.id).eq("purpose", "contact_unlock").in("status", ["pending", "under_review"]);
    if (activeError) return json({ error: "Could not verify active contact payment requests." }, 500);
    for (const active of activeRows ?? []) {
      if (active.provider !== "esaalat") {
        return json({ error: "There is already an active payment request for this contact link." }, 409);
      }
      if (!active.esaalat_intent_id && active.esaalat_order_id) {
        if (Number(active.amount_yer) !== amount || Boolean(active.covers_other_share) !== payForOther) {
          return json({
            error: `يوجد حجز دفع قائم بقيمة ${Number(active.amount_yer)} ريال لهذا التواصل ولم يكتمل ربطه بإيصالات بعد. لم ننشئ طلباً جديداً بقيمة ${amount} ريال لتجنب التكرار.`,
            active_amount_yer: Number(active.amount_yer),
            requested_amount_yer: amount,
            active_payment_payer: "current_user",
            active_provider_status: "RESERVATION_PENDING",
            payment_created: false,
          }, 409);
        }
        reservedPayment = {
          id: active.id,
          orderId: active.esaalat_order_id,
          amount: Number(active.amount_yer),
        };
        continue;
      }
      if (!active.esaalat_intent_id) {
        return json({ error: "An active payment attempt is missing its Esaalat identifiers." }, 409);
      }
      let existingIntent: Record<string, unknown>;
      try { existingIntent = await readIntent(active.esaalat_intent_id); }
      catch { return json({ error: "Could not verify an existing contact payment with Esaalat. No new request was created." }, 502); }
      const providerStatus = String(existingIntent.status ?? "").toUpperCase();
      if (isTerminalIntent(providerStatus)) {
        try { await expireLocalPayment(active.id, providerStatus); }
        catch { return json({ error: "An expired contact payment could not be closed locally." }, 500); }
      } else {
        if (Number(active.amount_yer) !== amount || Boolean(active.covers_other_share) !== payForOther) {
          return json({
            error: `يوجد طلب دفع قائم بقيمة ${Number(active.amount_yer)} ريال. لم يتم إنشاء طلب جديد بقيمة ${amount} ريال حتى لا يحدث خصم مزدوج. أكمل الطلب الحالي أو انتظر انتهاء صلاحيته.`,
            active_amount_yer: Number(active.amount_yer),
            requested_amount_yer: amount,
            active_payment_payer: "current_user",
            active_payment_code: typeof existingIntent.code === "string" ? existingIntent.code : null,
            active_expires_at: typeof existingIntent.expires_at === "string" ? existingIntent.expires_at : null,
            active_provider_status: providerStatus,
            payment_created: false,
          }, 409);
        }
        return resumeCheckout(active, "contact_unlock", existingIntent);
      }
    }

    const { data: paidRows, error: paidError } = await admin.from("payment_transactions")
      .select("amount_yer").eq("contact_unlock_id", contactUnlockId)
      .eq("purpose", "contact_unlock").eq("status", "verified");
    if (paidError) return json({ error: "Could not verify existing contact payments." }, 500);
    const verifiedTotal = (paidRows ?? []).reduce((sum, row) => sum + Number(row.amount_yer), 0);
    const { data: allActiveRows, error: allActiveError } = await admin.from("payment_transactions")
      .select("id,payer_id,amount_yer,esaalat_intent_id,covers_other_share").eq("contact_unlock_id", contactUnlockId)
      .eq("purpose", "contact_unlock").in("status", ["pending", "under_review"]);
    if (allActiveError) return json({ error: "Could not verify all active contact payments." }, 500);
    const otherActiveTotal = (allActiveRows ?? [])
      .filter((row) => row.id !== reservedPayment?.id)
      .reduce((sum, row) => sum + Number(row.amount_yer), 0);
    if (amount === 400 && otherActiveTotal > 0) {
      const otherActive = (allActiveRows ?? []).find((row) => row.id !== reservedPayment?.id && row.payer_id !== user.id);
      let activeExpiresAt: string | null = null;
      let activePaymentCode: string | null = null;
      let activeProviderStatus = otherActive?.esaalat_intent_id ? "UNKNOWN" : "RESERVATION_PENDING";
      if (otherActive?.esaalat_intent_id) {
        try {
          const otherIntent = await readIntent(otherActive.esaalat_intent_id);
          activeProviderStatus = String(otherIntent.status ?? "UNKNOWN").toUpperCase();
          activeExpiresAt = typeof otherIntent.expires_at === "string" ? otherIntent.expires_at : null;
          activePaymentCode = typeof otherIntent.code === "string" ? otherIntent.code : null;
        } catch {
          // Preserve the safe payment lock when the provider cannot confirm the other intent.
        }
      }
      return json({
        error: "يوجد طلب دفع بقيمة 200 ريال للطرف الآخر ما زال مفتوحاً. لا يمكن إنشاء طلب 400 ريال حتى ينتهي الطلب القائم أو يُلغى من لوحة إيصالات؛ لتجنب خصم مزدوج.",
        active_amount_yer: otherActiveTotal,
        requested_amount_yer: amount,
        active_payment_payer: "other_participant",
        active_payment_code: activePaymentCode,
        active_expires_at: activeExpiresAt,
        active_provider_status: activeProviderStatus,
        payment_created: false,
      }, 409);
    }
    if (verifiedTotal + otherActiveTotal + amount > 400) {
      return json({
        error: "المبلغ المتبقي لا يسمح بإنشاء طلب الدفع المحدد. راجع الدفعات القائمة أو المؤكدة أولاً.",
        active_amount_yer: otherActiveTotal,
        requested_amount_yer: amount,
        payment_created: false,
      }, 409);
    }
  }


  // Reserve the local payment row before calling Esaalat. The unique active-payment
  // indexes serialize concurrent requests; esaalat_order_id is also the stable
  // Esaalat idempotency key, so an interrupted request can safely resume.
  let paymentId: string;
  let localPaymentId: string;
  if (reservedPayment) {
    paymentId = reservedPayment.orderId;
    localPaymentId = reservedPayment.id;
  } else {
    paymentId = crypto.randomUUID();
    const { data: reservation, error: reservationError } = await admin.from("payment_transactions")
      .insert({
        payer_id: user.id,
        purpose,
        amount_yer: amount,
        provider: "esaalat",
        esaalat_order_id: paymentId,
        esaalat_wallet_id: walletId,
        esaalat_provider: null,
        contact_unlock_id: contactUnlockId,
        job_id: jobId,
        seeker_request_id: seekerRequestId,
        employer_search_session_id: employerSearchSessionId,
        covers_other_share: payForOther,
        status: "pending",
      })
      .select("id")
      .single();

    if (reservationError || !reservation) {
      let existingQuery = admin.from("payment_transactions")
        .select("id,amount_yer,esaalat_order_id,esaalat_intent_id,covers_other_share")
        .eq("payer_id", user.id).eq("purpose", purpose)
        .in("status", ["pending", "under_review"]);
      if (purpose === "contact_unlock") {
        existingQuery = existingQuery.eq("contact_unlock_id", contactUnlockId);
      } else if (purpose === "job_publish" || purpose === "job_promote") {
        existingQuery = existingQuery.eq("job_id", jobId);
      } else if (purpose === "seeker_request_publish" || purpose === "seeker_request_promote") {
        existingQuery = existingQuery.eq("seeker_request_id", seekerRequestId);
      } else if (purpose === "employer_search") {
        existingQuery = existingQuery.eq("employer_search_session_id", employerSearchSessionId);
      }
      const { data: concurrent, error: concurrentError } = await existingQuery
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (concurrentError || !concurrent || !concurrent.esaalat_order_id) {
        return json({ error: "Could not reserve this payment safely. No Esaalat request was sent." }, 409);
      }
      if (Number(concurrent.amount_yer) !== amount || Boolean(concurrent.covers_other_share) !== payForOther) {
        return json({ error: "Another payment attempt is already active with a different amount." }, 409);
      }
      if (concurrent.esaalat_intent_id) {
        return json({
          error: "A payment request is already active.",
          payment_id: concurrent.id,
        }, 409);
      }
      localPaymentId = concurrent.id;
      paymentId = concurrent.esaalat_order_id;
    } else {
      localPaymentId = reservation.id;
    }
  }

  let intentResponse: Response;
  try {
    intentResponse = await fetch("https://api.esaalat.com/api/v1/merchant/intents/", {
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
        notes: purpose === "seeker_request_promote" ? "رسوم ترويج طلب الباحث عن عمل لمدة 7 أيام في منصة فرصتي للعمل" : purpose === "employer_search" ? "رسوم بحث المؤسسة عن المرشحين في منصة فرصتي للعمل" : purpose === "job_promote" ? "رسوم ترويج وظيفة في الشريط العلوي لمنصة فرصتي للعمل" : purpose === "job_publish" ? "رسوم نشر طلب موظفين للمؤسسات في منصة فرصتي للعمل" : purpose === "seeker_request_publish" ? "رسوم نشر طلب وظيفة للباحث عن عمل في منصة فرصتي للعمل" : amount === 400 ? "رسوم فتح بيانات الطرفين والتواصل في منصة فرصتي للعمل" : "رسوم فتح بيانات الطرف الآخر - حصة طرف واحد في منصة فرصتي للعمل",
      }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    console.error("ESAALAT_INTENT_NETWORK_ERROR", error instanceof Error ? error.name : "unknown", paymentId);
    return json({ error: "تعذر الاتصال بإيصالات لإنشاء طلب الدفع. لم يتم تأكيد أي دفع؛ أعد المحاولة لاحقاً وسيُستخدم رقم الطلب نفسه لمنع التكرار.", order_id: paymentId }, 502);
  }
  let intent: Record<string, unknown>;
  try {
    intent = await intentResponse.json();
  } catch {
    return json({ error: "Esaalat returned an unreadable response. Retry will reuse the same payment key.", order_id: paymentId }, 502);
  }
  if (!intentResponse.ok) {
    // A validation/authentication rejection is definitive. For rate limits and
    // server errors, keep the reservation so a retry reuses the same idempotency key.
    if ([400, 401, 403, 404].includes(intentResponse.status)) {
      await admin.from("payment_transactions").update({
        status: "failed",
        review_note: `Esaalat rejected intent creation (HTTP ${intentResponse.status}).`,
        updated_at: new Date().toISOString(),
      }).eq("id", localPaymentId).eq("status", "pending");
    }
    return json({ error: "Esaalat could not create the payment request.", details: intent, order_id: paymentId }, 502);
  }

  const returnedIntentId = typeof intent.id === "string" ? intent.id : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(returnedIntentId)) {
    return json({
      error: "Esaalat returned an invalid intent identifier. The local reservation was kept for safe reconciliation.",
      order_id: paymentId,
    }, 502);
  }
  if (intent.external_order_id !== undefined && intent.external_order_id !== paymentId) {
    return json({
      error: "Esaalat returned an order identifier that does not match the local payment reservation.",
      order_id: paymentId,
    }, 502);
  }

  const { data: payment, error: saveError } = await admin.from("payment_transactions")
    .update({
      esaalat_intent_id: returnedIntentId,
      esaalat_payment_code: intent.code ?? null,
      esaalat_wallet_id: walletId,
      esaalat_provider: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", localPaymentId)
    .eq("status", "pending")
    .select("id,amount_yer,purpose,created_at,esaalat_payment_code")
    .single();

  if (saveError || !payment) {
    // The local reservation remains pending with its stable order/idempotency key.
    // A subsequent request can replay the same Esaalat create call without duplication.
    return json({ error: "Payment intent exists but its local record needs reconciliation.", order_id: paymentId }, 500);
  }

  return json({
    payment: {
      id: payment.id,
      amount_yer: payment.amount_yer,
      purpose: payment.purpose,
      receipt_status: "pending",
      payment_code: payment.esaalat_payment_code,
      pay_url: typeof intent.pay_url === "string" ? intent.pay_url : typeof intent.checkout_url === "string" ? intent.checkout_url : null,
      expires_at: typeof intent.expires_at === "string" ? intent.expires_at : null,
      wallet_name: walletName,
      wallet_account_number: walletAccountNumber,
      wallet_provider_name: walletProviderName,
    },
  }, 201);
});
