export interface Env {
  DB: D1Database;
  APP_URL?: string;
  ADMIN_API_TOKEN: string;
}

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-max-age": "86400"
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });

const id = () => crypto.randomUUID();
const code = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return Array.from(bytes, b => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
};
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
function admin(request: Request, env: Env) {
  return Boolean(env.ADMIN_API_TOKEN) && request.headers.get("authorization") === `Bearer ${env.ADMIN_API_TOKEN}`;
}
async function body<T>(request: Request): Promise<T> {
  return await request.json() as T;
}
async function ensureLink(ownerId: string, env: Env) {
  let row = await env.DB.prepare("SELECT owner_id, code FROM ind_referral_links WHERE owner_id = ?").bind(ownerId).first<{owner_id:string;code:string}>();
  if (!row) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const next = code();
      try {
        await env.DB.prepare("INSERT INTO ind_referral_links(owner_id, code) VALUES(?, ?)").bind(ownerId, next).run();
        row = { owner_id: ownerId, code: next };
        break;
      } catch { /* retry a rare code collision */ }
    }
  }
  return row;
}

function adminPage() {
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>إدارة إحالات فرصتي</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:16px;background:#f3f7f4;color:#18392b;font-family:system-ui,Arial}
.wrap{max-width:900px;margin:auto}.card{background:#fff;border:1px solid #dfe9e2;border-radius:16px;padding:16px;margin:12px 0;box-shadow:0 4px 16px #12351b08}
h1{font-size:22px;margin:5px 0}h2{font-size:17px;margin:0 0 12px}.muted{color:#718177;font-size:12px;line-height:1.7}
input,select,button{font:inherit;border-radius:10px;padding:10px;border:1px solid #d9e5dc;min-height:42px}
input,select{width:100%;background:#fff}button{background:#087b4c;color:white;border:0;font-weight:700;cursor:pointer}
button.alt{background:#edf5ef;color:#175b3b;border:1px solid #d9e8dc}button.danger{background:#a93232}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:9px}.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.row>*{flex:1}#status{white-space:pre-wrap;color:#9a3d22;font-size:12px}.hidden{display:none}
.actions{display:flex;gap:6px;flex-wrap:wrap}.actions button{font-size:11px;padding:7px}
.token{direction:ltr;text-align:left}.owner-list{display:grid;gap:9px}
.owner-card{border:1px solid #dfe9e2;border-radius:14px;background:#fff;overflow:hidden}
.owner-card summary{list-style:none;cursor:pointer;padding:14px;display:flex;align-items:center;justify-content:space-between;gap:10px}
.owner-card summary::-webkit-details-marker{display:none}.owner-title{font-weight:800}.owner-hint{display:block;color:#718177;font-size:11px;margin-top:4px}
.owner-count{background:#edf5ef;color:#175b3b;border-radius:20px;padding:5px 9px;font-size:11px;white-space:nowrap}
.owner-details{border-top:1px solid #e8eee9;padding:13px;display:grid;gap:12px}
.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px}
.metric{background:#f5f8f5;border-radius:11px;padding:10px}.metric span{display:block;color:#718177;font-size:11px;margin-bottom:5px}
.metric strong{font-size:16px}.link-box{overflow-wrap:anywhere;direction:ltr;text-align:left;background:#f5f8f5;padding:10px;border-radius:10px;font-size:12px}
.meta{font-size:12px;color:#65756b;line-height:1.8}.status-pill{display:inline-block;padding:5px 9px;border-radius:18px;background:#edf5ef;color:#175b3b;font-size:11px;font-weight:700}
.scroll{overflow:auto}table{width:100%;border-collapse:collapse;min-width:650px}th,td{text-align:right;padding:10px;border-bottom:1px solid #e8eee9;font-size:12px;vertical-align:top}th{background:#f4f8f5}
@media(max-width:520px){body{padding:9px}.owner-card summary{padding:12px}.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}
</style>
</head>
<body><main class="wrap">
<header class="card">
<h1>إدارة إحالات فرصتي</h1>
<p class="muted">تظهر هنا بيانات العمولة لكل صاحب رابط. تفاصيل الأشخاص الذين انضموا عبر الروابط غير معروضة.</p>
<div class="grid">
<input id="token" class="token" type="password" autocomplete="off" placeholder="مفتاح إدارة Worker (ADMIN_API_TOKEN)">
<input id="admin" value="مسؤول المنصة" placeholder="اسم المسؤول">
<button id="connect">دخول وعرض البيانات</button>
</div><p id="status"></p>
</header>
<section id="panel" class="hidden">
<div class="card">
<div class="row"><h2>أصحاب روابط الإحالة</h2><button class="alt" id="refresh">تحديث</button></div>
<div id="owners" class="owner-list"></div>
</div>
<div class="card">
<h2>اعتماد إحالة</h2>
<p class="muted">أدخل الرمز الخاص الذي يظهر للمستخدم المحال داخل حسابه بعد التسجيل. تحقق من دفع 200 ريال ونجاح نشر وظيفة أو طلب باحث عن عمل.</p>
<div class="grid">
<input id="qcode" placeholder="رمز تأكيد الإحالة">
<select id="ptype"><option value="job_publish">نشر وظيفة</option><option value="seeker_request_publish">نشر طلب باحث عن عمل</option></select>
<input id="qamount" type="number" value="200" min="200" max="200">
<button id="qualify">اعتماد وإضافة 50 ريالًا</button>
</div>
</div>
<div class="card">
<h2>سجل عمليات الصرف</h2>
<div class="scroll"><table><thead><tr><th>رقم العملية</th><th>صاحب رابط الإحالة</th><th>المبلغ</th><th>الحالة</th><th>تاريخ الطلب</th><th>مرجع التحويل</th><th>الإجراء</th></tr></thead><tbody id="payouts"></tbody></table></div>
</div>
</section></main>
<script>
const $=id=>document.getElementById(id);let token="";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>Number(n||0).toLocaleString("en-US")+" ر.ي";
const payoutLabel=s=>({pending:"قيد المراجعة",paid:"تم الصرف",rejected:"مرفوض"})[s]||"لا يوجد طلب صرف";
async function api(path,method="GET",data){
 const r=await fetch(path,{method,headers:{authorization:"Bearer "+token,...(data?{"content-type":"application/json"}:{})},body:data?JSON.stringify(data):undefined,cache:"no-store"});
 const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error||"فشل الطلب");return j;
}
function status(s){$("status").textContent=s||""}
async function load(){
 status("جارٍ تحميل البيانات...");
 const [a,p]=await Promise.all([api("/admin/summary"),api("/admin/payouts")]);
 $("owners").innerHTML=(a.items||[]).map(x=>{
  const ownerName=x.payout_full_name||x.owner_display_name||"الاسم غير متوفر";
  const link=location.origin+"/r/"+x.code;
  const available=Number(x.available||0);
  return '<details class="owner-card"><summary><span><span class="owner-title">'+esc(ownerName)+'</span><span class="owner-hint">رابط إحالة: '+esc(x.code)+'</span></span><span class="owner-count">'+esc(x.registered)+' منضم</span></summary>'+
  '<div class="owner-details">'+
  '<div><div class="meta">رابط الإحالة الخاص به</div><div class="link-box">'+esc(link)+'</div></div>'+
  '<div class="metrics">'+
  '<div class="metric"><span>عدد المنضمين عبر الرابط</span><strong>'+esc(x.registered)+'</strong></div>'+
  '<div class="metric"><span>المؤهلون للعمولة</span><strong>'+esc(x.qualified)+'</strong></div>'+
  '<div class="metric"><span>إجمالي العمولة المستحقة</span><strong>'+money(x.due)+'</strong></div>'+
  '<div class="metric"><span>المتاح لطلب الصرف</span><strong>'+money(available)+'</strong></div>'+
  '</div>'+
  '<div class="meta">حالة طلب الصرف: <span class="status-pill">'+esc(payoutLabel(x.latest_payout_status))+'</span></div>'+
  '<div class="meta">اسم المستفيد: '+esc(x.payout_full_name||x.owner_display_name||"غير متوفر")+' · المحفظة: '+esc(({jeeb:"جيب",alkuraimi:"الكريمي",other:"أخرى"})[x.wallet_type]||"غير محددة")+' · '+esc(x.payout_frequency==="weekly"?"أسبوعي":x.payout_frequency==="monthly"?"شهري":"موعد الصرف غير محدد")+'</div>'+
  '<div class="actions"><button class="alt copy-link" data-link="'+esc(link)+'">نسخ رابط الإحالة</button><button data-owner="'+esc(x.owner_id)+'" data-due="'+esc(available)+'" class="reserve" '+(available<=0?'disabled':'')+'>إنشاء طلب صرف</button></div>'+
  '</div></details>';
 }).join("")||'<p class="muted">لا توجد حسابات إحالة بعد.</p>';
 $("payouts").innerHTML=(p.items||[]).map(x=>'<tr><td class="token">'+esc(x.id)+'</td><td>'+esc(x.owner_name||"غير مسجل")+'</td><td>'+money(x.amount)+'</td><td>'+esc(payoutLabel(x.status))+'</td><td>'+esc(x.requested_at)+'</td><td>'+esc(x.transfer_reference||"—")+'</td><td>'+(x.status==="pending"?'<div class="actions"><button data-payout="'+esc(x.id)+'" class="mark">تأكيد الإيداع</button><button data-payout="'+esc(x.id)+'" class="danger reject">رفض</button></div>':"—")+'</td></tr>').join("")||'<tr><td colspan="7">لا توجد عمليات صرف.</td></tr>';
 status("تم تحميل البيانات.");
}
$("connect").onclick=async()=>{token=$("token").value.trim();if(!token){status("أدخل مفتاح الإدارة.");return}try{await load();$("panel").classList.remove("hidden")}catch(e){status(e.message)}};
$("refresh").onclick=()=>load().catch(e=>status(e.message));
$("qualify").onclick=async()=>{try{await api("/admin/qualification/verify","POST",{qualification_code:$("qcode").value.trim(),payment_amount:Number($("qamount").value),publication_type:$("ptype").value,payment_verified:true,publication_verified:true,admin_id:$("admin").value.trim()||"admin"});$("qcode").value="";await load();status("تم اعتماد الإحالة وإضافة العمولة.")}catch(e){status(e.message)}};
$("owners").onclick=async e=>{
 const copy=e.target.closest(".copy-link");if(copy){try{await navigator.clipboard.writeText(copy.dataset.link);status("تم نسخ رابط الإحالة.")}catch{status("تعذر النسخ التلقائي؛ يمكنك نسخ الرابط من البطاقة.")}return}
 const b=e.target.closest(".reserve");if(!b)return;
 const due=Number(b.dataset.due);const amount=Number(prompt("أدخل مبلغ الصرف المتاح. الحد المتاح: "+money(due),due));
 if(!Number.isInteger(amount)||amount<=0)return;
 try{await api("/admin/payouts/request","POST",{owner_id:b.dataset.owner,amount,admin_id:$("admin").value.trim()||"admin"});await load();status("تم إنشاء طلب الصرف وحجز العمولات.")}catch(e){status(e.message)}
};
$("payouts").onclick=async e=>{
 const b=e.target.closest("button[data-payout]");if(!b)return;
 try{
  if(b.classList.contains("mark")){const ref=prompt("أدخل رقم مرجع التحويل بعد تنفيذ الإيداع:");if(!ref)return;await api("/admin/payouts/mark-paid","POST",{payout_id:b.dataset.payout,transfer_reference:ref,admin_id:$("admin").value.trim()||"admin"});status("تم تسجيل الإيداع كمدفوع.")}
  else if(b.classList.contains("reject")){const reason=prompt("سبب الرفض (اختياري):")||"";await api("/admin/payouts/reject","POST",{payout_id:b.dataset.payout,reason,admin_id:$("admin").value.trim()||"admin"});status("تم رفض العملية وإرجاع الرصيد المتاح.")}
  await load();
 }catch(e){status(e.message)}
};
</script></body></html>`;
  return new Response(html,{status:200,headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"}});
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (request.method === "GET" && path === "/admin") return adminPage();
      if (request.method === "GET" && path === "/health") {
        const result = await env.DB.prepare(`
          SELECT
            (SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name IN (
              'ind_referral_links','ind_referral_accounts','ind_referral_qualifications',
              'ind_referral_commissions','ind_referral_payout_profiles',
              'ind_referral_payouts','ind_referral_audit_log'
            )) AS tables_ok,
            (SELECT COUNT(*) FROM pragma_table_info('ind_referral_accounts')
              WHERE name IN ('display_name','profile_synced_at')) AS owner_columns_ok
        `).first<{tables_ok:number;owner_columns_ok:number}>();
        const ready = result?.tables_ok === 7 && result?.owner_columns_ok === 2;
        return json({
          ok: ready,
          service: "fursati-referrals",
          database: ready ? "ready" : "schema_incomplete",
          admin_auth_configured: Boolean(env.ADMIN_API_TOKEN),
          app_redirect_configured: Boolean(env.APP_URL && !env.APP_URL.includes(".example")),
          referral_landing_mode: !env.APP_URL || env.APP_URL.includes(".example"),
          tables_ready: result?.tables_ok ?? 0,
          owner_profile_columns_ready: result?.owner_columns_ok ?? 0
        }, ready ? 200 : 503);
      }

      if (request.method === "GET" && path.startsWith("/r/")) {
        const referralCode = path.slice(3).trim().toUpperCase();
        const row = await env.DB.prepare("SELECT code FROM ind_referral_links WHERE code = ? AND is_active = 1").bind(referralCode).first();
        if (!row) return json({ error: "Invalid referral code" }, 404);
        if (env.APP_URL && !env.APP_URL.includes(".example")) {
          const target = new URL(env.APP_URL);
          target.searchParams.set("ref", referralCode);
          return new Response(null, { status: 302, headers: { ...corsHeaders, location: target.toString(), "cache-control": "no-store" } });
        }
        const html = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>انضم إلى فرصتي للعمل</title><style>body{font-family:system-ui;background:#f4f8f5;color:#173b2a;margin:0;padding:24px}.card{max-width:480px;margin:8vh auto;background:white;border-radius:20px;padding:26px;box-shadow:0 12px 36px #173b2a12;text-align:center}h1{font-size:25px}p{line-height:1.9;color:#52665b}.code{direction:ltr;font-size:26px;font-weight:800;letter-spacing:3px;background:#eaf5ee;padding:16px;border-radius:12px;margin:20px 0;user-select:all}.hint{font-size:13px}</style><main class="card"><h1>انضم إلى فرصتي للعمل</h1><p>تمت دعوتك للتسجيل عبر رابط إحالة. احتفظ بكود الدعوة وأدخله عند إنشاء حساب جديد داخل التطبيق.</p><div class="code">${referralCode}</div><p class="hint">افتح تطبيق فرصتي، اختر «إنشاء حساب»، ثم أدخل كود الدعوة أعلاه. تُحتسب العمولة بعد اعتماد الدفع ونجاح النشر فقط.</p></main></html>`;
        return new Response(html, { status:200, headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"} });
      }

      if (request.method === "POST" && path === "/api/accounts/register") {
        const input = await body<{account_id:string;account_secret:string;referral_code?:string}>(request);
        if (!/^[0-9a-f-]{36}$/i.test(input.account_id || "") || !/^[0-9a-f]{64}$/i.test(input.account_secret || "")) {
          return json({error:"Valid client credentials are required"},400);
        }
        const secretHash = await sha256(input.account_secret);
        const existing = await env.DB.prepare("SELECT account_secret_hash, referred_by_owner_id, qualification_code FROM ind_referral_accounts WHERE account_id = ?").bind(input.account_id).first<{account_secret_hash:string;referred_by_owner_id:string|null;qualification_code:string|null}>();
        if (existing) {
          if (existing.account_secret_hash !== secretHash) return json({error:"Account credentials conflict"},409);
          return json({registered:true,referred:!!existing.referred_by_owner_id,qualification_code:existing.qualification_code,account_id:input.account_id},200);
        }
        let ownerId: string | null = null;
        let referralCode: string | null = null;
        let qualificationCode: string | null = null;
        if (input.referral_code) {
          const normalizedCode = input.referral_code.trim().toUpperCase();
          if (!/^[A-HJ-NP-Z2-9]{6,16}$/.test(normalizedCode)) return json({error:"Invalid referral code format"},400);
          const link = await env.DB.prepare("SELECT owner_id FROM ind_referral_links WHERE code = ? AND is_active = 1").bind(normalizedCode).first<{owner_id:string}>();
          if (!link) return json({error:"Referral code not found or inactive"},404);
          if (link.owner_id === input.account_id) return json({error:"Self-referrals are not allowed"},400);
          ownerId = link.owner_id;
          referralCode = normalizedCode;
          qualificationCode = code();
        }
        await env.DB.prepare("INSERT INTO ind_referral_accounts(account_id, account_secret_hash, referred_by_owner_id, referral_code, qualification_code) VALUES(?,?,?,?,?)").bind(input.account_id, secretHash, ownerId, referralCode, qualificationCode).run();
        // Credentials are generated and persisted by the app before this request, making retries idempotent.
        return json({registered:true,referred:!!ownerId,qualification_code:qualificationCode,account_id:input.account_id},201);
      }

      if (request.method === "POST" && path === "/api/profile/sync") {
        const input = await body<{account_id:string;account_secret:string;display_name:string}>(request);
        const hash = await sha256(input.account_secret || "");
        const account = await env.DB.prepare("SELECT account_id FROM ind_referral_accounts WHERE account_id = ? AND account_secret_hash = ?").bind(input.account_id, hash).first();
        const displayName = String(input.display_name || "").trim().replace(/\s+/g, " ").slice(0, 120);
        if (!account) return json({error:"Unauthorized"},401);
        if (displayName.length < 2) return json({error:"A valid account display name is required"},400);
        await env.DB.prepare("UPDATE ind_referral_accounts SET display_name=?, profile_synced_at=CURRENT_TIMESTAMP WHERE account_id=?").bind(displayName,input.account_id).run();
        return json({saved:true});
      }

      if (request.method === "POST" && path === "/api/referral/link") {
        const input = await body<{account_id:string; account_secret:string}>(request);
        if (!input.account_id || !input.account_secret) return json({error:"Missing account credentials"},400);
        const hash = await sha256(input.account_secret);
        const account = await env.DB.prepare("SELECT account_id FROM ind_referral_accounts WHERE account_id = ? AND account_secret_hash = ?").bind(input.account_id, hash).first();
        if (!account) return json({error:"Unauthorized"},401);
        const link = await ensureLink(input.account_id, env);
        if (!link) return json({error:"Could not create referral link"},500);
        return json({ code: link.code, url: `${new URL(request.url).origin}/r/${link.code}` });
      }

      if (request.method === "POST" && path === "/api/referral/stats") {
        const input = await body<{account_id:string; account_secret:string}>(request);
        const hash = await sha256(input.account_secret || "");
        const account = await env.DB.prepare("SELECT account_id FROM ind_referral_accounts WHERE account_id = ? AND account_secret_hash = ?").bind(input.account_id, hash).first();
        if (!account) return json({error:"Unauthorized"},401);
        const row = await env.DB.prepare(`
          SELECT
            (SELECT COUNT(*) FROM ind_referral_accounts WHERE referred_by_owner_id = ?) AS registered,
            (SELECT COUNT(*) FROM ind_referral_commissions WHERE owner_id = ?) AS qualified,
            (SELECT COALESCE(SUM(amount),0) FROM ind_referral_commissions WHERE owner_id = ? AND status = 'pending') AS pending_amount,
            (SELECT COALESCE(SUM(amount),0) FROM ind_referral_commissions WHERE owner_id = ? AND status = 'pending' AND payout_id IS NULL) AS available_amount,
            (SELECT COALESCE(SUM(amount),0) FROM ind_referral_commissions WHERE owner_id = ? AND status = 'pending' AND payout_id IS NOT NULL) AS reserved_amount,
            (SELECT COALESCE(SUM(amount),0) FROM ind_referral_commissions WHERE owner_id = ? AND status = 'paid') AS paid_amount
        `).bind(input.account_id,input.account_id,input.account_id,input.account_id,input.account_id,input.account_id).first();
        return json(row || {});
      }

      if (request.method === "POST" && path === "/admin/qualification/verify") {
        if (!admin(request, env)) return json({error:"Unauthorized"},401);
        const input = await body<{qualification_code:string; payment_amount:number; publication_type:string; payment_verified:boolean; publication_verified:boolean; admin_id:string}>(request);
        if (!input.qualification_code?.trim() || input.payment_amount !== 200 || !["job_publish","seeker_request_publish"].includes(input.publication_type) || input.payment_verified !== true || input.publication_verified !== true) return json({error:"Qualification requires a private qualification code, verified 200 YER payment and successful publication"},400);
        const account = await env.DB.prepare(`
          SELECT account_id, referred_by_owner_id
          FROM ind_referral_accounts
          WHERE qualification_code = ?
            AND referred_by_owner_id IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM ind_referral_qualifications q WHERE q.account_id = ind_referral_accounts.account_id)
          LIMIT 1
        `).bind(input.qualification_code.trim().toUpperCase()).first<{account_id:string;referred_by_owner_id:string}>();
        if (!account) return json({error:"Invalid or already-qualified referral code"},404);
        const commissionId = id();
        await env.DB.batch([
          env.DB.prepare(`INSERT INTO ind_referral_qualifications(account_id, owner_id, payment_verified, publication_verified, payment_amount, publication_type, verified_by, verified_at) VALUES(?,?,1,1,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(account_id) DO NOTHING`).bind(account.account_id, account.referred_by_owner_id, input.payment_amount, input.publication_type, input.admin_id || "admin"),
          env.DB.prepare(`INSERT INTO ind_referral_commissions(id, account_id, owner_id, amount) VALUES(?,?,?,50) ON CONFLICT(account_id) DO NOTHING`).bind(commissionId, account.account_id, account.referred_by_owner_id),
          env.DB.prepare("INSERT INTO ind_referral_audit_log(id, actor, action, target_owner_id) VALUES(?,?,?,?)").bind(id(), input.admin_id || "admin", "qualification_verified", account.referred_by_owner_id)
        ]);
        return json({qualified:true, commission:50});
      }

      if (request.method === "POST" && path === "/api/payout-profile/get") {
        const input = await body<{account_id:string;account_secret:string}>(request);
        const hash = await sha256(input.account_secret || "");
        const account = await env.DB.prepare("SELECT account_id FROM ind_referral_accounts WHERE account_id = ? AND account_secret_hash = ?").bind(input.account_id,hash).first();
        if (!account) return json({error:"Unauthorized"},401);
        const profile = await env.DB.prepare("SELECT full_name,wallet_type,wallet_number,payout_frequency FROM ind_referral_payout_profiles WHERE owner_id=?").bind(input.account_id).first();
        return json({profile:profile || null});
      }

      if (request.method === "POST" && path === "/api/payout-profile") {
        const input = await body<{account_id:string;account_secret:string;full_name:string;wallet_type:string;wallet_number:string;payout_frequency:string}>(request);
        const hash = await sha256(input.account_secret || "");
        const account = await env.DB.prepare("SELECT account_id FROM ind_referral_accounts WHERE account_id = ? AND account_secret_hash = ?").bind(input.account_id,hash).first();
        if (!account) return json({error:"Unauthorized"},401);
        if (!input.full_name?.trim() || !input.wallet_number?.trim() || !["jeeb","alkuraimi","other"].includes(input.wallet_type) || !["weekly","monthly"].includes(input.payout_frequency)) return json({error:"Invalid payout profile"},400);
        await env.DB.prepare(`INSERT INTO ind_referral_payout_profiles(owner_id,full_name,wallet_type,wallet_number,payout_frequency) VALUES(?,?,?,?,?) ON CONFLICT(owner_id) DO UPDATE SET full_name=excluded.full_name,wallet_type=excluded.wallet_type,wallet_number=excluded.wallet_number,payout_frequency=excluded.payout_frequency,updated_at=CURRENT_TIMESTAMP`).bind(input.account_id,input.full_name.trim(),input.wallet_type,input.wallet_number.trim(),input.payout_frequency).run();
        return json({saved:true});
      }

      if (request.method === "POST" && path === "/admin/payouts/request") {
        if (!admin(request, env)) return json({error:"Unauthorized"},401);
        const input = await body<{owner_id:string;amount:number;admin_id:string}>(request);
        if (!input.owner_id || !Number.isInteger(input.amount) || input.amount <= 0 || input.amount % 50 !== 0) return json({error:"Payout must be a positive multiple of 50 YER"},400);
        const commissionCount = input.amount / 50;
        const payoutId = id();

        // D1 batch runs transactionally. The conditional INSERT re-checks the
        // available commission count inside the same transaction that reserves it.
        await env.DB.batch([
          env.DB.prepare(`
            INSERT INTO ind_referral_payouts(id,owner_id,amount)
            SELECT ?,?,?
            WHERE (
              SELECT COUNT(*) FROM ind_referral_commissions
              WHERE owner_id=? AND status='pending' AND payout_id IS NULL
            ) >= ?
          `).bind(payoutId,input.owner_id,input.amount,input.owner_id,commissionCount),
          env.DB.prepare(`
            UPDATE ind_referral_commissions
            SET payout_id=?
            WHERE id IN (
              SELECT id FROM ind_referral_commissions
              WHERE owner_id=? AND status='pending' AND payout_id IS NULL
              ORDER BY created_at,id LIMIT ?
            )
            AND owner_id=? AND status='pending' AND payout_id IS NULL
            AND EXISTS (SELECT 1 FROM ind_referral_payouts WHERE id=? AND status='pending')
          `).bind(payoutId,input.owner_id,commissionCount,input.owner_id,payoutId)
        ]);

        const result = await env.DB.prepare(`
          SELECT p.id,p.status,COUNT(c.id) AS reserved_count
          FROM ind_referral_payouts p
          LEFT JOIN ind_referral_commissions c ON c.payout_id=p.id AND c.status='pending'
          WHERE p.id=? AND p.owner_id=? GROUP BY p.id,p.status
        `).bind(payoutId,input.owner_id).first<{id:string;status:string;reserved_count:number}>();

        if (!result || result.status !== "pending" || result.reserved_count !== commissionCount) {
          // Defensive cleanup for an incomplete reservation; never leave an
          // empty payout request or a partial set of reserved commissions.
          await env.DB.batch([
            env.DB.prepare("UPDATE ind_referral_commissions SET payout_id=NULL WHERE payout_id=? AND status='pending'").bind(payoutId),
            env.DB.prepare("DELETE FROM ind_referral_payouts WHERE id=? AND status='pending'").bind(payoutId)
          ]);
          return json({error:"Insufficient available balance; refresh and retry"},409);
        }
        return json({payout_id:payoutId,status:"pending",reserved_commissions:commissionCount},201);
      }

      if (request.method === "POST" && path === "/admin/payouts/mark-paid") {
        if (!admin(request, env)) return json({error:"Unauthorized"},401);
        const input = await body<{payout_id:string;admin_id:string;transfer_reference:string}>(request);
        if (!input.payout_id || !input.transfer_reference?.trim()) return json({error:"Payout and transfer reference are required"},400);
        const payout = await env.DB.prepare("SELECT id,owner_id,amount,status FROM ind_referral_payouts WHERE id=?").bind(input.payout_id).first<{id:string;owner_id:string;amount:number;status:string}>();
        if (!payout || payout.status !== "pending") return json({error:"Pending payout not found"},404);
        const commissions = await env.DB.prepare("SELECT id FROM ind_referral_commissions WHERE owner_id=? AND status='pending' AND payout_id=? ORDER BY created_at").bind(payout.owner_id, payout.id).all<{id:string}>();
        if ((commissions.results?.length || 0) * 50 !== payout.amount) return json({error:"Reserved commissions do not match payout amount"},409);
        const statements = [
          env.DB.prepare("UPDATE ind_referral_payouts SET status='paid',processed_at=CURRENT_TIMESTAMP,processed_by=?,transfer_reference=? WHERE id=? AND status='pending'").bind(input.admin_id || "admin",input.transfer_reference.trim(),payout.id),
          ...commissions.results.map(c => env.DB.prepare("UPDATE ind_referral_commissions SET status='paid',paid_at=CURRENT_TIMESTAMP,payout_id=? WHERE id=? AND status='pending' AND payout_id=? AND EXISTS (SELECT 1 FROM ind_referral_payouts WHERE id=? AND status='paid')").bind(payout.id,c.id,payout.id,payout.id)),
          env.DB.prepare("INSERT INTO ind_referral_audit_log(id,actor,action,target_owner_id) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM ind_referral_payouts WHERE id=? AND status='paid')").bind(id(),input.admin_id || "admin","payout_marked_paid",payout.owner_id,payout.id)
        ];
        await env.DB.batch(statements);
        const finalPayout = await env.DB.prepare("SELECT status FROM ind_referral_payouts WHERE id=?").bind(payout.id).first<{status:string}>();
        if (finalPayout?.status !== "paid") return json({error:"Payout status changed before confirmation; refresh the payout list"},409);
        return json({paid:true,amount:payout.amount});
      }

      if (request.method === "POST" && path === "/admin/payouts/reject") {
        if (!admin(request, env)) return json({error:"Unauthorized"},401);
        const input = await body<{payout_id:string;admin_id:string;reason?:string}>(request);
        if (!input.payout_id) return json({error:"Payout ID is required"},400);
        const payout = await env.DB.prepare("SELECT id,owner_id,status FROM ind_referral_payouts WHERE id=?").bind(input.payout_id).first<{id:string;owner_id:string;status:string}>();
        if (!payout || payout.status !== "pending") return json({error:"Pending payout not found"},404);
        await env.DB.batch([
          env.DB.prepare("UPDATE ind_referral_payouts SET status='rejected',processed_at=CURRENT_TIMESTAMP,processed_by=? WHERE id=? AND status='pending'").bind(input.admin_id || "admin", payout.id),
          env.DB.prepare("UPDATE ind_referral_commissions SET payout_id=NULL WHERE payout_id=? AND status='pending' AND EXISTS (SELECT 1 FROM ind_referral_payouts WHERE id=? AND status='rejected')").bind(payout.id,payout.id),
          env.DB.prepare("INSERT INTO ind_referral_audit_log(id,actor,action,target_owner_id,details_json) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM ind_referral_payouts WHERE id=? AND status='rejected')").bind(id(),input.admin_id || "admin","payout_rejected",payout.owner_id,JSON.stringify({reason:(input.reason || "").slice(0,500)}),payout.id)
        ]);
        const finalPayout = await env.DB.prepare("SELECT status FROM ind_referral_payouts WHERE id=?").bind(payout.id).first<{status:string}>();
        if (finalPayout?.status !== "rejected") return json({error:"Payout status changed before rejection; refresh the payout list"},409);
        return json({rejected:true});
      }

      if (request.method === "GET" && path === "/admin/summary") {
        if (!admin(request, env)) return json({error:"Unauthorized"},401);
        const rows = await env.DB.prepare(`
          SELECT l.owner_id, l.code,
            (SELECT COUNT(*) FROM ind_referral_accounts a WHERE a.referred_by_owner_id=l.owner_id) AS registered,
            (SELECT COUNT(*) FROM ind_referral_commissions c WHERE c.owner_id=l.owner_id) AS qualified,
            (SELECT COALESCE(SUM(amount),0) FROM ind_referral_commissions c WHERE c.owner_id=l.owner_id AND status='pending') AS due,
            (SELECT COALESCE(SUM(amount),0) FROM ind_referral_commissions c WHERE c.owner_id=l.owner_id AND status='pending' AND payout_id IS NULL) AS available,
            (SELECT COALESCE(SUM(amount),0) FROM ind_referral_commissions c WHERE c.owner_id=l.owner_id AND status='paid') AS paid,
            (SELECT status FROM ind_referral_payouts po WHERE po.owner_id=l.owner_id ORDER BY requested_at DESC LIMIT 1) AS latest_payout_status,
            p.full_name AS payout_full_name, a.display_name AS owner_display_name,
            p.wallet_type, p.wallet_number, p.payout_frequency
          FROM ind_referral_links l
          LEFT JOIN ind_referral_payout_profiles p ON p.owner_id=l.owner_id
          LEFT JOIN ind_referral_accounts a ON a.account_id=l.owner_id
          ORDER BY registered DESC
        `).all();
        return json({items:rows.results || []});
      }

      if (request.method === "GET" && path === "/admin/payouts") {
        if (!admin(request, env)) return json({error:"Unauthorized"},401);
        const rows = await env.DB.prepare(`
          SELECT po.id, po.owner_id, po.amount, po.status, po.requested_at, po.processed_at, po.processed_by, po.transfer_reference,
            COALESCE(NULLIF(pp.full_name,''), NULLIF(a.display_name,''), 'الاسم غير متوفر') AS owner_name
          FROM ind_referral_payouts po
          LEFT JOIN ind_referral_payout_profiles pp ON pp.owner_id=po.owner_id
          LEFT JOIN ind_referral_accounts a ON a.account_id=po.owner_id
          ORDER BY po.requested_at DESC LIMIT 500
        `).all();
        return json({items:rows.results || []});
      }

      return json({error:"Not found"},404);
    } catch (error) {
      console.error("fursati-referrals error", error);
      return json({error:"Internal server error"},500);
    }
  }
};
