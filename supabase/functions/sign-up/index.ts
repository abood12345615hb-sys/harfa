// =====================================================================
// حِرفة وبيت | Edge Function: sign-up
// إنشاء حساب بالبريد مؤكَّد مباشرة (بدون رسالة تأكيد).
//
// لماذا؟ خادم البريد المدمج في Supabase محدود جدًا (رسائل قليلة في الساعة،
// ولا يرسل إلا لأعضاء فريق المشروع)، فكان التسجيل يفشل بـ "email rate limit exceeded"
// أو يُنشأ الحساب ولا تصل رسالة التأكيد فلا يستطيع المستخدم الدخول.
// هذه الدالة تنشئ المستخدم عبر Admin API مع email_confirm = true،
// ثم يسجّل التطبيق الدخول مباشرة بـ signInWithPassword.
// المشغل handle_new_user يبقى كما هو (الدور، الملف الشخصي، إغلاق التسجيل).
// =====================================================================

import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// حروف ASCII فقط (Supabase يرفض الحروف العربية والرموز الخفية في البريد)
const EMAIL_RE = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "INVALID_BODY" }, 400);
  }

  // تنظيف البريد من المسافات والرموز الخفية (اتجاه النص RTL/LTR) وتحويله لأحرف صغيرة
  const email = String(body.email ?? "")
    .replace(/[\s\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .toLowerCase();
  const password = String(body.password ?? "");
  const fullName = String(body.full_name ?? "").trim().slice(0, 120);
  const phone = String(body.phone ?? "").trim().slice(0, 20);
  const role = body.role === "family" ? "family" : "customer";

  if (!EMAIL_RE.test(email)) return json({ error: "INVALID_EMAIL" }, 400);
  if (password.length < 6 || password.length > 72) return json({ error: "WEAK_PASSWORD" }, 400);
  if (!fullName) return json({ error: "NAME_REQUIRED" }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, phone, role },
  });

  if (error) {
    const msg = error.message ?? "";
    if (/already (been )?registered|already exists/i.test(msg)) return json({ error: "EMAIL_EXISTS" }, 409);
    if (msg.includes("REGISTRATION_CLOSED") || /Database error/i.test(msg)) return json({ error: "REGISTRATION_CLOSED" }, 403);
    console.error("sign-up failed:", msg);
    return json({ error: "SIGNUP_FAILED" }, 400);
  }

  return json({ ok: true, user_id: data.user?.id, email });
});
