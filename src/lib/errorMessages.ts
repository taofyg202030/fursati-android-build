type ErrorShape = { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };

export function toArabicError(cause: unknown, fallback = "حدث خطأ غير متوقع. حاول مرة أخرى.") {
  const error = (cause && typeof cause === "object" ? cause : {}) as ErrorShape;
  const code = typeof error.code === "string" ? error.code : "";
  const message = typeof error.message === "string" ? error.message : cause instanceof Error ? cause.message : "";
  const normalized = message.toLowerCase();

  if (code === "PGRST202" || normalized.includes("could not find the function") || normalized.includes("schema cache")) {
    return "الخدمة المطلوبة غير مفعّلة في قاعدة البيانات حالياً. يلزم تحديث وظائف قاعدة البيانات ثم إعادة المحاولة.";
  }
  if (code === "42703" || normalized.includes("column") && normalized.includes("does not exist")) {
    return "تعذر قراءة البيانات بسبب حقل غير موجود في قاعدة البيانات. يلزم تحديث بنية قاعدة البيانات.";
  }
  if (code === "42P01" || normalized.includes("relation") && normalized.includes("does not exist")) {
    return "الجدول المطلوب غير موجود في قاعدة البيانات. يلزم تطبيق تحديث قاعدة البيانات.";
  }
  if (code === "42501" || normalized.includes("permission denied") || normalized.includes("row-level security")) {
    return "ليست لديك صلاحية لتنفيذ هذه العملية، أو أن شروط الوصول لم تتحقق.";
  }
  if (code === "23505" || normalized.includes("duplicate key")) return "هذا السجل موجود بالفعل.";
  if (code === "23503" || normalized.includes("foreign key")) return "تعذر إكمال العملية لوجود بيانات مرتبطة غير مكتملة.";
  if (code === "23514" || normalized.includes("violates check constraint")) return "بعض البيانات المدخلة لا تطابق الشروط المطلوبة. راجع الحقول وحاول مجدداً.";
  if (code === "22P02" || normalized.includes("invalid input syntax")) return "صيغة إحدى البيانات المدخلة غير صحيحة.";
  if (code === "over_email_send_rate_limit" || normalized.includes("email rate limit")) return "تجاوزت محاولات إرسال البريد الحد المؤقت. انتظر دقيقة ثم حاول مرة واحدة.";
  if (normalized.includes("429") || normalized.includes("rate limit") || normalized.includes("too many requests") || normalized.includes("حداً مؤقتاً لطلبات")) return "خدمة الدفع إيصالات وصلت إلى حد الطلبات المؤقت. لم يتم إنشاء عملية دفع. انتظر المدة الموضحة ثم أعد المحاولة مرة واحدة فقط.";
  if (code === "email_address_invalid" || normalized.includes("invalid email")) return "عنوان البريد الإلكتروني غير صالح. راجعه ثم حاول مجدداً.";
  if (code === "email_exists" || normalized.includes("user already registered") || normalized.includes("email already registered")) return "هذا البريد مرتبط بحساب موجود. انتقل إلى تسجيل الدخول بدلاً من إنشاء حساب جديد.";
  if (code === "signup_disabled" || normalized.includes("signups not allowed")) return "إنشاء الحسابات معطّل في إعدادات المصادقة.";
  if (code === "email_provider_disabled" || normalized.includes("email provider is disabled")) return "تسجيل الدخول بالبريد الإلكتروني غير مفعّل في Supabase.";
  if (normalized.includes("error sending confirmation email") || normalized.includes("smtp") || normalized.includes("email send")) return "تعذر على Supabase إرسال رسالة التحقق. نحتاج مراجعة قالب تأكيد التسجيل وإعداد SMTP وسجل البريد.";
  if (normalized.includes("failed to fetch") || normalized.includes("network")) return "تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت وحاول مجدداً.";
  if (code === "otp_expired" || normalized.includes("otp expired") || normalized.includes("token has expired") || normalized.includes("token expired")) return "انتهت صلاحية رمز التحقق أو لم يعد صالحاً. اطلب رمزاً جديداً ثم أدخله كما وصل كاملاً.";
  if (normalized.includes("jwt expired") || normalized.includes("session expired") || normalized.includes("refresh token")) return "انتهت صلاحية جلسة الدخول. سجّل الدخول مجدداً.";
  if (/[\u0600-\u06ff]/.test(message)) return message;
  if (normalized.includes("edge function returned a non-2xx status code")) return "تعذر على إحدى خدمات التطبيق إكمال العملية. لم يتم تأكيد الدفع أو نشر الطلب؛ راجع حالة الدفع قبل إعادة المحاولة.";
  if (message) return `تعذر إكمال العملية: ${message}${code ? ` (${code})` : ""}`;
  return fallback;
}
