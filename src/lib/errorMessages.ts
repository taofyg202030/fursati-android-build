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
  if (normalized.includes("failed to fetch") || normalized.includes("network")) return "تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت وحاول مجدداً.";
  if (normalized.includes("jwt") || normalized.includes("token") && normalized.includes("expired")) return "انتهت صلاحية جلسة الدخول. سجّل الدخول مجدداً.";
  if (/[\u0600-\u06ff]/.test(message)) return message;
  return fallback;
}
