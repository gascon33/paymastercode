// PayMasterCode Platform - API
// POST { action, ...params } с заголовком Authorization: Bearer <token> (кроме входа)
import {
  b64, corsFor, db, decrypt, encrypt, ETH_RE, fail, HttpError, log, r2, r6, randomCode, randomToken, roundFor, type DB, type Row,
  sha256Hex, sniffMime, tg, trc20Incoming, trc20Outgoing, TRON_RE, unb64, verifyInitData, verifyWidget,
} from "./lib.ts";

let APP_URL = Deno.env.get("PF_APP_URL") || "https://paymastercode-platform.vercel.app";
let appUrlLoadedAt = 0;
async function loadAppUrl(sb: DB) {
  // Адрес веб-приложения хранится в settings.pf_app_url (можно менять без перевыкладки)
  if (Date.now() - appUrlLoadedAt < 60_000) return;
  const { data } = await sb.from("settings").select("value").eq("key", "pf_app_url").maybeSingle();
  if (typeof data?.value === "string" && data.value.startsWith("https://")) APP_URL = data.value.replace(/\/$/, "");
  appUrlLoadedAt = Date.now();
}
const BOT_USERNAME = Deno.env.get("PF_BOT_USERNAME") || "PayMasterCodeBot";
const TEST_SECRET = Deno.env.get("PF_TEST_SECRET") || "";
const MAX_FILE = 10 * 1024 * 1024;
const FINAL = ["completed", "cancelled", "rejected"];

type Ctx = { sb: DB; user: Row; staff: Row | null; providerIds: string[]; ip: string; ua: string };

// ======================= Вход =======================
async function rate(sb: DB, key: string, limit: number, win: number) {
  const { data, error } = await sb.rpc("hit_rate", { p_key: key, p_limit: limit, p_window_sec: win });
  if (error) return;
  if (!data) fail("too_many_requests", 429);
}

async function upsertUser(sb: DB, t: Row) {
  const { data: ex } = await sb.from("users").select("*").eq("telegram_id", t.id).maybeSingle();
  const first = [t.first_name, t.last_name].filter(Boolean).join(" ") || null;
  if (ex) {
    if ((t.username ?? null) !== ex.username || first !== ex.first_name) {
      const { data } = await sb.from("users").update({ username: t.username ?? null, first_name: first }).eq("id", ex.id).select("*").single();
      return data ?? ex;
    }
    return ex;
  }
  const lang = String(t.language_code || "ru").slice(0, 2);
  const { data, error } = await sb.from("users").insert({
    telegram_id: t.id, username: t.username ?? null, first_name: first, lang: ["ru", "fr", "en"].includes(lang) ? lang : "en",
  }).select("*").single();
  if (error) throw error;
  log("user created", { id: data.id });
  return data;
}

async function newSession(sb: DB, user: Row) {
  if (user.blocked_at) fail("blocked", 403);
  const token = randomToken(32);
  const expires = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
  await sb.from("sessions").delete().eq("user_id", user.id).lt("expires_at", new Date().toISOString());
  const { error } = await sb.from("sessions").insert({ user_id: user.id, token_hash: await sha256Hex(token), expires_at: expires });
  if (error) throw error;
  return { token, expires_at: expires };
}

async function auth(req: Request, sb: DB): Promise<Ctx> {
  const h = req.headers.get("authorization") || "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (!token) fail("no_token", 401);
  const { data: s } = await sb.from("sessions").select("id, user_id, expires_at").eq("token_hash", await sha256Hex(token)).maybeSingle();
  if (!s || new Date(s.expires_at) < new Date()) fail("session_expired", 401);
  const { data: user } = await sb.from("users").select("*").eq("id", s!.user_id).single();
  if (!user || user.blocked_at) fail("blocked", 403);
  // тестовые пользователи (отрицательный telegram_id) работают только при включённом тестовом режиме
  if (Number(user.telegram_id) < 0 && !TEST_SECRET) fail("session_expired", 401);
  await sb.from("sessions").update({ last_seen_at: new Date().toISOString() }).eq("id", s!.id);
  const { data: staff } = await sb.from("staff").select("role, permissions").eq("user_id", user.id).is("removed_at", null).maybeSingle();
  const { data: pm } = await sb.from("pf_provider_members").select("provider_id").eq("user_id", user.id);
  return {
    sb, user, staff: staff ?? null, providerIds: (pm || []).map((r) => r.provider_id),
    ip: (req.headers.get("x-forwarded-for") || "").split(",")[0].trim(), ua: (req.headers.get("user-agent") || "").slice(0, 200),
  };
}

// ======================= OTP через Telegram =======================
async function otpSend(c: Ctx, purpose: string) {
  await rate(c.sb, "otp:" + c.user.id, 6, 600);
  const code = randomCode();
  await c.sb.from("pf_otp").update({ used_at: new Date().toISOString() }).eq("user_id", c.user.id).eq("purpose", purpose).is("used_at", null);
  await c.sb.from("pf_otp").insert({
    user_id: c.user.id, purpose, code_hash: await sha256Hex(code + ":" + c.user.id), expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
  });
  if (Number(c.user.telegram_id) < 0) {
    log("otp test user", { purpose });
    return TEST_SECRET ? { sent: true, test_code: code } : { sent: true };
  }
  const r = await tg("sendMessage", {
    chat_id: c.user.telegram_id,
    text: `PayMasterCode\nКод подтверждения: ${code}\nДействует 10 минут. Никому не сообщайте этот код.`,
  });
  if (!r.ok) fail("otp_not_delivered");
  return { sent: true };
}

async function otpCheck(c: Ctx, purpose: string, code: string) {
  if (!code) fail("otp_required");
  const { data: o } = await c.sb.from("pf_otp").select("*").eq("user_id", c.user.id).eq("purpose", purpose).is("used_at", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!o || new Date(o.expires_at) < new Date()) fail("otp_expired");
  if (o!.attempts >= 5) fail("otp_attempts");
  if (o!.code_hash !== (await sha256Hex(String(code).trim() + ":" + c.user.id))) {
    await c.sb.from("pf_otp").update({ attempts: o!.attempts + 1 }).eq("id", o!.id);
    fail("otp_wrong");
  }
  await c.sb.from("pf_otp").update({ used_at: new Date().toISOString() }).eq("id", o!.id);
}

// ======================= Загрузка сделки =======================
type Bundle = {
  deal: Row; provider: Row | null; parts: Row[]; comms: Row[]; acks: Row[]; files: Row[]; docs: Row[]; sigs: Row[];
  legs: Row[]; confs: Row[]; payouts: Row[]; users: Record<string, Row>; profiles: Record<string, Row>; providerMembers: string[];
};

async function load(sb: DB, id: string): Promise<Bundle> {
  const { data: deal } = await sb.from("pf_deals").select("*").eq("id", id).maybeSingle();
  if (!deal) fail("deal_not_found", 404);
  const q = (t: string) => sb.from(t).select("*").eq("deal_id", id);
  const [parts, comms, acks, docs, legs, confs, payouts] = await Promise.all([
    q("pf_participants").is("removed_at", null).order("created_at"),
    q("pf_commissions").order("created_at"),
    q("pf_commission_acks"),
    q("pf_documents").order("created_at"),
    q("pf_legs"),
    q("pf_confirmations"),
    q("pf_payouts").order("created_at"),
  ]);
  const P = parts.data || [];
  const userIds = [...new Set(P.map((p) => p.user_id).filter(Boolean))];
  const docIds = (docs.data || []).map((d) => d.id);
  const [users, profiles, sigs, provider, members, files] = await Promise.all([
    userIds.length ? sb.from("users").select("id, telegram_id, username, first_name, full_name, country, phone").in("id", userIds) : { data: [] },
    userIds.length ? sb.from("pf_profiles").select("*").in("user_id", userIds) : { data: [] },
    docIds.length ? sb.from("pf_signatures").select("*").in("document_id", docIds) : { data: [] },
    deal!.provider_id ? sb.from("pf_providers").select("*").eq("id", deal!.provider_id).maybeSingle() : { data: null },
    deal!.provider_id ? sb.from("pf_provider_members").select("user_id").eq("provider_id", deal!.provider_id) : { data: [] },
    userIds.length
      ? sb.from("pf_files").select("id, user_id, deal_id, uploaded_by, kind, mime, size_bytes, original_name, status, review_comment, reviewed_at, uploaded_at")
        .in("user_id", userIds).is("deleted_at", null).or(`deal_id.is.null,deal_id.eq.${id}`)
      : { data: [] },
  ]);
  const um: Record<string, Row> = {};
  for (const u of (users as Row).data || []) um[u.id] = u;
  const pm: Record<string, Row> = {};
  for (const p of (profiles as Row).data || []) pm[p.user_id] = p;
  return {
    deal: deal!, provider: (provider as Row).data ?? null, parts: P, comms: comms.data || [], acks: acks.data || [],
    files: (files as Row).data || [], docs: docs.data || [], sigs: (sigs as Row).data || [], legs: legs.data || [],
    confs: confs.data || [], payouts: payouts.data || [], users: um, profiles: pm,
    providerMembers: ((members as Row).data || []).map((m: Row) => m.user_id),
  };
}

function viewerRole(c: Ctx, b: Bundle): string | null {
  if (c.staff) return "paymaster";
  if (b.deal.provider_id && c.providerIds.includes(b.deal.provider_id) && b.deal.status !== "request") return "provider";
  const p = b.parts.find((x) => x.user_id === c.user.id);
  return p ? p.role : null;
}

function myPart(c: Ctx, b: Bundle, role: string): Row | undefined {
  if (role === "paymaster") return b.parts.find((p) => p.role === "paymaster");
  if (role === "provider") return b.parts.find((p) => p.role === "provider");
  return b.parts.find((p) => p.user_id === c.user.id);
}

const clientPart = (b: Bundle) => b.parts.find((p) => p.role === "client");
const agents = (b: Bundle) => b.parts.filter((p) => p.role === "agent");

async function event(sb: DB, dealId: string, actor: string | null, type: string, payload: Row = {}, visibility = "all") {
  await sb.from("pf_events").insert({ deal_id: dealId, actor_user_id: actor, type, payload, visibility });
}

// ======================= Деньги сделки =======================
const ASSET = {
  client: (op: string) => (op === "usdt_to_fiat" ? "usdt" : "fiat"),
  provider: (op: string) => (op === "fiat_to_usdt" ? "usdt" : "fiat"),
};

function base(d: Row) {
  // База для процентов: фиатная сумма сделки
  const onSend = d.operation !== "usdt_to_fiat";
  return { amount: Number(onSend ? d.amount_send : d.amount_receive) || 0, currency: onSend ? d.currency_send : d.currency_receive, onSend };
}

function toCurrency(d: Row, amountInBase: number, target: "send" | "receive") {
  const B = base(d);
  if (!B.amount) return 0;
  if ((target === "send") === B.onSend) return amountInBase;
  const other = Number(target === "send" ? d.amount_send : d.amount_receive) || 0;
  return (amountInBase * other) / B.amount;
}

function commissionLines(b: Bundle): Row[] {
  const B = base(b.deal);
  return b.comms.map((c) => {
    const total = c.kind === "percent" ? (B.amount * Number(c.value)) / 100 : Number(c.value);
    const clientShare = c.payer === "client" ? total : c.payer === "provider" ? 0 : (total * Number(c.client_share_pct)) / 100;
    return { ...c, total: r2(total), client_part: r2(clientShare), provider_part: r2(total - clientShare), currency: B.currency };
  });
}

function settlement(b: Bundle) {
  const d = b.deal;
  const lines = commissionLines(b);
  const clientComm = lines.reduce((s, l) => s + l.client_part, 0);
  const providerComm = lines.reduce((s, l) => s + l.provider_part, 0);
  const recvAsset = ASSET.provider(d.operation);
  const sendAsset = ASSET.client(d.operation);
  const clientCommRecv = roundFor(recvAsset)(toCurrency(d, clientComm, "receive"));
  const providerCommSend = roundFor(sendAsset)(toCurrency(d, providerComm, "send"));
  return {
    base: base(d),
    client_pays: { amount: Number(d.amount_send), currency: d.currency_send, asset: sendAsset },
    client_gets: { amount: roundFor(recvAsset)(Number(d.amount_receive) - clientCommRecv), currency: d.currency_receive, asset: recvAsset, commission: clientCommRecv },
    provider_pays: { amount: Number(d.amount_receive), currency: d.currency_receive, asset: recvAsset },
    provider_gets: { amount: roundFor(sendAsset)(Number(d.amount_send) - providerCommSend), currency: d.currency_send, asset: sendAsset, commission: providerCommSend },
    lines,
  };
}

// ======================= KYC: что нужно =======================
function requiredKinds(b: Bundle, p: Row): string[] {
  const prof = b.profiles[p.user_id] || { entity: "personal" };
  const company = prof.entity === "company";
  if (p.role === "agent") return company ? ["cis", "director_passport"] : ["passport"];
  if (p.role !== "client") return [];
  const k = company ? ["cis", "director_passport", "bank_statement"] : ["passport", "bank_statement"];
  if (b.deal.operation !== "usdt_to_fiat") k.push("pof");
  return k;
}

function kycState(b: Bundle, p: Row) {
  const need = requiredKinds(b, p);
  const mine = b.files.filter((f) => f.user_id === p.user_id);
  const missing = need.filter((k) => !mine.some((f) => f.kind === k && f.status !== "rejected"));
  const pending = need.filter((k) => !missing.includes(k) && !mine.some((f) => f.kind === k && f.status === "approved"));
  if (p.role === "agent") {
    const prof = b.profiles[p.user_id] || {};
    const det = Object.keys(p.payout_details || {}).length ? p.payout_details : prof.payout_details || {};
    if (!(p.payout_method || prof.payout_method) || !(det.address || det.iban)) missing.push("payout");
  }
  return { need, missing, pending, ok: !!p.user_id && missing.length === 0 && pending.length === 0 };
}

// Кто подписывает
const ndaSigners = (b: Bundle) => b.parts.filter((p) => p.role === "provider" || p.role === "paymaster" || p.user_id);
const contractSigners = (b: Bundle) => b.parts.filter((p) => ["client", "provider", "paymaster"].includes(p.role));
const currentDoc = (b: Bundle, kind: string) => [...b.docs].reverse().find((d) => d.kind === kind && d.status !== "superseded");
const signedBy = (b: Bundle, doc: Row | undefined, partId: string) => !!doc && b.sigs.some((s) => s.document_id === doc.id && s.participant_id === partId);

// Кто должен подтвердить комиссии: клиент, провайдер, каждый агент со своей строкой
function ackNeeded(b: Bundle): Row[] {
  const lines = b.comms;
  const res: Row[] = [];
  const c = clientPart(b);
  const pv = b.parts.find((p) => p.role === "provider");
  if (c?.user_id) res.push(c);
  if (pv) res.push(pv);
  for (const a of agents(b)) if (lines.some((l) => l.recipient_participant_id === a.id)) res.push(a);
  return res;
}
const acked = (b: Bundle, p: Row) => b.acks.some((a) => a.participant_id === p.id && a.version === b.deal.commission_version);

// ======================= Документы =======================
function opText(op: string) {
  return op === "fiat_transfer" ? "cross-currency bank transfer" : op === "fiat_to_usdt" ? "exchange of fiat currency into USDT" : "exchange of USDT into fiat currency";
}
// "Агент 2 (сторона клиента)" -> "Agent 2 (client side)"
function enLabel(label?: string) {
  const m = /(\d+).*(клиента|PayMaster)/.exec(label || "");
  return m ? `Agent ${m[1]} (${m[2] === "клиента" ? "client" : "PayMaster"} side)` : label || "Agent";
}

function partyName(b: Bundle, p: Row) {
  if (p.role === "paymaster") return "PayMaster (escrow and settlement agent)";
  if (p.role === "provider") return `${b.provider?.name || "Provider"} (service provider)`;
  const u = b.users[p.user_id] || {};
  const prof = b.profiles[p.user_id];
  if (p.role === "client") return `${prof?.entity === "company" && prof.company_name ? prof.company_name + ", represented by " : ""}${u.full_name || u.first_name || "Client"} (client)`;
  return enLabel(p.label);
}

function ndaBody(b: Bundle) {
  const d = b.deal;
  const parties = ndaSigners(b).map((p, i) => `${i + 1}. ${partyName(b, p)}`).join("\n");
  return `NON-DISCLOSURE AND NON-CIRCUMVENTION AGREEMENT
Deal No. PMC-${d.number}

Parties:
${parties}

1. Subject. The Parties will exchange confidential information in connection with Deal No. PMC-${d.number} (${opText(d.operation)}) organised through the PayMasterCode platform.
2. Confidentiality. Each Party shall keep confidential all information received in connection with the Deal, including the identity of the other Parties, documents, banking details, amounts and terms, and shall not disclose it to any third party without prior written consent, except where required by law or a competent authority.
3. Non-circumvention. No Party shall, directly or indirectly, contact, solicit or deal with any other Party or with any contact introduced through the Deal for the purpose of avoiding the participation of PayMaster or of any agent, or of avoiding the remuneration set out in the Deal contract, for a period of 5 years from signature.
4. Personal data. Personal data received under the Deal shall be processed only for the purposes of the Deal, in accordance with the GDPR.
5. Breach. A Party in breach shall compensate the injured Party for the full amount of the remuneration that the injured Party would have received.
6. Term. This Agreement remains in force for 5 years from the date of the last signature.
7. Governing law. This Agreement is governed by French law. Disputes shall be submitted to the competent courts of Bordeaux, France.
8. Electronic signature. The Parties agree that signature on the PayMasterCode platform by button and one-time confirmation code constitutes a valid electronic signature (eIDAS Regulation (EU) No 910/2014, art. 25; French Civil Code, art. 1366-1367).`;
}

function contractBody(b: Bundle) {
  const d = b.deal;
  const s = settlement(b);
  const cp = clientPart(b)!;
  const escrow = d.mode === "escrow";
  const lines = s.lines.map((l, i) => {
    const who = l.recipient_participant_id ? enLabel(b.parts.find((p) => p.id === l.recipient_participant_id)?.label) : "PayMaster";
    const size = l.kind === "percent" ? `${Number(l.value)}% (${l.total} ${l.currency})` : `${l.total} ${l.currency}`;
    const payer = l.payer === "client" ? "Client" : l.payer === "provider" ? "Provider" : `Client ${Number(l.client_share_pct)}% / Provider ${100 - Number(l.client_share_pct)}%`;
    return `  ${i + 1}. ${who}: ${size}, paid by ${payer}`;
  }).join("\n") || "  none";
  const clientDest = s.client_gets.asset === "usdt"
    ? `USDT (${d.network}) wallet ${d.client_wallet}`
    : `bank account ${[d.client_bank?.holder, d.client_bank?.bank, d.client_bank?.iban, d.client_bank?.bic].filter(Boolean).join(", ")}`;
  return `SERVICE AND ${escrow ? "ESCROW " : ""}SETTLEMENT CONTRACT
Deal No. PMC-${d.number}

Parties:
1. ${partyName(b, cp)} - the "Client"
2. ${partyName(b, b.parts.find((p) => p.role === "provider")!)} - the "Provider"
3. PayMaster - ${escrow ? "escrow and settlement agent" : "settlement agent"}

1. Subject. The Provider performs for the Client the following operation: ${opText(d.operation)}, on the terms below${escrow ? ", with both amounts held in escrow by PayMaster until both Parties confirm the exchange" : " by direct payment between the Parties"}.

2. Amounts.
  Client pays: ${s.client_pays.amount} ${s.client_pays.currency}
  Provider pays: ${s.provider_pays.amount} ${s.provider_pays.currency}
  Rate: ${d.rate ?? "as per amounts above"}

3. Remuneration (deducted at settlement):
${lines}
  Client receives after deductions: ${s.client_gets.amount} ${s.client_gets.currency}
  Provider receives after deductions: ${s.provider_gets.amount} ${s.provider_gets.currency}

4. Destination of the Client's funds: ${clientDest}.

5. Procedure.
${escrow
    ? `  5.1 Each Party deposits its amount to the PayMaster escrow account or wallet indicated on the platform, using the reference PMC-${d.number}.
  5.2 Deposits are shown to all Parties on the platform. Funds are locked until both the Client and the Provider confirm the exchange.
  5.3 After both confirmations PayMaster releases the amounts to each Party and the remuneration to its recipients.
  5.4 If one Party fails to deposit by the deadline, PayMaster returns the deposited amount to the depositing Party, less bank or network fees.`
    : `  5.1 The Client pays the Provider's account indicated on the platform, using the reference PMC-${d.number}.
  5.2 The Provider pays the Client's destination stated in clause 4.
  5.3 Each Party confirms receipt on the platform.`}

6. Compliance. Each Party confirms that the funds are of lawful origin, that the documents provided are genuine, and that the operation does not breach sanctions or anti-money-laundering laws. PayMaster and the Provider may suspend the Deal if compliance checks fail.

7. Data. Identity documents are kept encrypted and deleted ${d.kyc_retention_days} days after the Deal is closed, except where the law requires longer retention by a licensed Party.

8. Governing law: French law. Jurisdiction: courts of Bordeaux, France.

9. Electronic signature: signature on the PayMasterCode platform by button and one-time confirmation code is a valid electronic signature (eIDAS art. 25; French Civil Code art. 1366-1367).`;
}

async function createDoc(sb: DB, b: Bundle, kind: "nda" | "contract") {
  const prev = currentDoc(b, kind);
  if (prev) await sb.from("pf_documents").update({ status: "superseded" }).eq("id", prev.id);
  const body = kind === "nda" ? ndaBody(b) : contractBody(b);
  const { data } = await sb.from("pf_documents").insert({
    deal_id: b.deal.id, kind, version: (prev?.version || 0) + 1, body, sha256: await sha256Hex(body),
  }).select("*").single();
  b.docs.push(data!);
  if (prev) prev.status = "superseded";
  await event(sb, b.deal.id, null, "doc_created", { kind, version: data!.version });
}

// ======================= Ноги сделки (оплаты) =======================
async function createLegs(sb: DB, b: Bundle) {
  if (b.legs.length) return;
  const d = b.deal;
  const s = settlement(b);
  const { data: setting } = await sb.from("settings").select("value").eq("key", "pf_escrow").maybeSingle();
  const escrowCfg: Row = setting?.value || {};
  const ref = `PMC-${d.number}`;
  const payTo = (asset: string, currency: string, toProvider: boolean): Row => {
    if (d.mode === "escrow") {
      if (asset === "usdt") return { kind: "usdt", network: d.network, address: escrowCfg?.usdt?.[d.network || "TRC20"] || null, holder: "PayMaster escrow" };
      return { kind: "bank", holder: "PayMaster escrow", ...(escrowCfg?.fiat?.[currency] || {}) };
    }
    if (toProvider) {
      const pd = b.provider?.payment_details || {};
      return asset === "usdt" ? { kind: "usdt", network: d.network, address: pd?.usdt?.[d.network || "TRC20"] || null, holder: b.provider?.name }
        : { kind: "bank", holder: b.provider?.name, ...(pd?.fiat?.[currency] || {}) };
    }
    return asset === "usdt" ? { kind: "usdt", network: d.network, address: d.client_wallet } : { kind: "bank", ...(d.client_bank || {}) };
  };
  const micro = (d.number % 997) / 1e6 + 0.000001; // уникальная сумма, чтобы опознать поступление USDT
  const rows = [
    {
      deal_id: d.id, asset: s.client_pays.asset, payer_role: "client", currency: s.client_pays.currency, network: s.client_pays.asset === "usdt" ? d.network : null,
      expected_amount: s.client_pays.asset === "usdt" && d.mode === "escrow" ? r6(s.client_pays.amount + micro) : s.client_pays.amount,
      pay_to: payTo(s.client_pays.asset, s.client_pays.currency, true), reference: ref,
    },
    {
      deal_id: d.id, asset: s.provider_pays.asset, payer_role: "provider", currency: s.provider_pays.currency, network: s.provider_pays.asset === "usdt" ? d.network : null,
      expected_amount: s.provider_pays.asset === "usdt" && d.mode === "escrow" ? r6(s.provider_pays.amount + micro) : s.provider_pays.amount,
      pay_to: payTo(s.provider_pays.asset, s.provider_pays.currency, false), reference: ref,
    },
  ];
  const { data } = await sb.from("pf_legs").insert(rows).select("*");
  b.legs = data || [];
  await event(sb, d.id, null, "legs_created", {});
}

// ======================= Статус сделки =======================
async function recompute(sb: DB, b: Bundle): Promise<string> {
  const d = b.deal;
  if (FINAL.includes(d.status) || ["request", "draft", "dispute"].includes(d.status)) return d.status;
  let next = d.status;
  const cp = clientPart(b);
  const contract = currentDoc(b, "contract");
  const contractSigned = contract?.status === "signed";
  if (!contractSigned) {
    if (!d.provider_accepted_at || !cp?.user_id) next = "invited";
    else {
      let nda = currentDoc(b, "nda");
      if (!nda) {
        await createDoc(sb, b, "nda");
        nda = currentDoc(b, "nda");
      }
      const ndaOk = ndaSigners(b).every((p) => signedBy(b, nda, p.id));
      if (!ndaOk) next = "nda";
      else {
        const kycOk = [cp, ...agents(b)].every((p) => !!p.user_id && kycState(b, p).ok);
        const agentsJoined = agents(b).every((a) => a.user_id);
        const acksOk = ackNeeded(b).every((p) => acked(b, p));
        if (!kycOk || !agentsJoined || !acksOk) next = "kyc";
        else {
          if (!contract) await createDoc(sb, b, "contract");
          next = "contract";
        }
      }
    }
  } else {
    await createLegs(sb, b);
    const cl = b.legs.find((l) => l.payer_role === "client");
    const pl = b.legs.find((l) => l.payer_role === "provider");
    if (d.mode === "escrow") {
      const locked = [cl, pl].every((l) => l && ["locked", "released", "settled"].includes(l.status));
      const confirmed = ["client", "provider"].every((r) => {
        const p = b.parts.find((x) => x.role === r);
        return p && b.confs.some((c) => c.participant_id === p.id && c.kind === "exchange");
      });
      const principal = b.payouts.filter((p) => p.purpose !== "refund");
      if (!locked) next = "funding";
      else if (!confirmed) next = "exchange";
      else if (!principal.length || principal.some((p) => p.status !== "sent")) next = "releasing";
      else next = "completed";
    } else {
      const settled = [cl, pl].every((l) => l && l.status === "settled");
      next = settled ? "completed" : "funding";
    }
  }
  if (next !== d.status) {
    const patch: Row = { status: next };
    if (next === "completed") patch.closed_at = new Date().toISOString();
    await sb.from("pf_deals").update(patch).eq("id", d.id);
    await event(sb, d.id, null, "status", { from: d.status, to: next });
    log("status", { deal: d.number, from: d.status, to: next });
    d.status = next;
    if (next === "completed" && d.mode === "direct") await createCommissionPayouts(sb, b);
    await notifyDeal(sb, b, `Сделка PMC-${d.number}: ${STATUS_RU[next] || next}`);
  }
  return next;
}

const STATUS_RU: Record<string, string> = {
  request: "запрос на рассмотрении", draft: "подготовка", invited: "ожидание участников", nda: "подписание NDA", kyc: "проверка KYC и комиссий",
  contract: "подписание контракта", funding: "внесение сумм", exchange: "суммы внесены, подтвердите обмен", releasing: "выплаты отправляются",
  completed: "завершена", cancelled: "отменена", rejected: "отклонена", dispute: "расхождение, решает PayMaster",
};

async function notifyDeal(sb: DB, b: Bundle, text: string, onlyUserIds?: string[]) {
  const ids = new Set<string>();
  for (const p of b.parts) if (p.user_id) ids.add(p.user_id);
  for (const m of b.providerMembers) ids.add(m);
  const { data: staff } = await sb.from("staff").select("user_id").is("removed_at", null);
  for (const s of staff || []) ids.add(s.user_id);
  const list = onlyUserIds ? [...ids].filter((i) => onlyUserIds.includes(i)) : [...ids];
  if (!list.length) return;
  const { data: us } = await sb.from("users").select("telegram_id").in("id", list);
  for (const u of us || []) {
    if (Number(u.telegram_id) > 0) {
      await tg("sendMessage", {
        chat_id: u.telegram_id, text,
        reply_markup: { inline_keyboard: [[{ text: "Открыть сделку", url: `${APP_URL}/?deal=${b.deal.id}` }]] },
      });
    }
  }
}

// ======================= Выплаты =======================
function destOf(b: Bundle, p: Row | undefined, asset: string, currency: string): Row {
  const d = b.deal;
  if (p?.role === "client") return asset === "usdt" ? { kind: "usdt", network: d.network, address: d.client_wallet } : { kind: "bank", ...(d.client_bank || {}) };
  if (p?.role === "provider") {
    const pd = b.provider?.payment_details || {};
    return asset === "usdt" ? { kind: "usdt", network: d.network, address: pd?.usdt?.[d.network || "TRC20"] || null } : { kind: "bank", ...(pd?.fiat?.[currency] || {}) };
  }
  if (p?.role === "agent") {
    const prof = b.profiles[p.user_id] || {};
    const m = p.payout_method || prof.payout_method;
    const det = Object.keys(p.payout_details || {}).length ? p.payout_details : prof.payout_details || {};
    return { kind: m || "unset", ...det };
  }
  return {};
}

async function createCommissionPayouts(sb: DB, b: Bundle) {
  const s = settlement(b);
  const rows: Row[] = [];
  const d = b.deal;
  const hasUsdt = d.operation !== "fiat_transfer";
  for (const l of s.lines) {
    if (!l.recipient_participant_id || l.total <= 0) continue; // доля PayMaster остаётся у PayMaster
    const p = b.parts.find((x) => x.id === l.recipient_participant_id);
    const dest = destOf(b, p, "", "");
    const wantsUsdt = dest.kind === "usdt" && hasUsdt;
    const usdtSide = d.operation === "fiat_to_usdt" ? "receive" : "send";
    const amount = wantsUsdt ? r6(toCurrency(d, l.total, usdtSide)) : l.total;
    rows.push({
      deal_id: d.id, participant_id: p?.id, purpose: "commission", asset: wantsUsdt ? "usdt" : "fiat",
      amount, currency: wantsUsdt ? "USDT" : l.currency, destination: dest,
    });
  }
  if (rows.length) {
    const { data } = await sb.from("pf_payouts").insert(rows).select("*");
    b.payouts.push(...(data || []));
  }
}

async function createReleasePayouts(sb: DB, b: Bundle) {
  if (b.payouts.some((p) => p.purpose === "principal")) return;
  const s = settlement(b);
  const cp = clientPart(b)!;
  const pv = b.parts.find((p) => p.role === "provider")!;
  const rows = [
    { deal_id: b.deal.id, participant_id: cp.id, purpose: "principal", asset: s.client_gets.asset, amount: s.client_gets.amount, currency: s.client_gets.currency, destination: destOf(b, cp, s.client_gets.asset, s.client_gets.currency) },
    { deal_id: b.deal.id, participant_id: pv.id, purpose: "principal", asset: s.provider_gets.asset, amount: s.provider_gets.amount, currency: s.provider_gets.currency, destination: destOf(b, pv, s.provider_gets.asset, s.provider_gets.currency) },
  ];
  const { data } = await sb.from("pf_payouts").insert(rows).select("*");
  b.payouts.push(...(data || []));
  await createCommissionPayouts(sb, b);
  await sb.from("pf_legs").update({ status: "released" }).eq("deal_id", b.deal.id);
  for (const l of b.legs) l.status = "released";
}

// ======================= Представление сделки для участника =======================
function view(c: Ctx, b: Bundle) {
  const role = viewerRole(c, b)!;
  const me = myPart(c, b, role);
  const d = b.deal;
  const isStaff = role === "paymaster";
  const s = d.amount_send && d.amount_receive ? settlement(b) : null;
  const nameOf = (p: Row) => {
    if (p.role === "paymaster") return "PayMaster";
    if (p.role === "provider") return b.provider?.name || "Провайдер";
    if (p.role === "agent") return isStaff ? `${p.label} - ${b.users[p.user_id]?.full_name || b.users[p.user_id]?.first_name || "не присоединился"}` : p.label;
    const u = b.users[p.user_id];
    if (role === "agent" && me?.side !== "client") return "Клиент";
    return u ? (u.full_name || u.first_name || "Клиент") : "Клиент (приглашён)";
  };
  const nda = currentDoc(b, "nda");
  const contract = currentDoc(b, "contract");
  const parts = b.parts.map((p) => ({
    id: p.id, role: p.role, side: p.side, label: p.label, name: nameOf(p), joined: !!p.user_id || ["provider", "paymaster"].includes(p.role),
    nda_signed: signedBy(b, nda, p.id), contract_signed: signedBy(b, contract, p.id),
    kyc: (p.role === "client" || p.role === "agent") && (isStaff || role === "provider" || p.id === me?.id) ? kycState(b, p) : undefined,
    commission_acked: acked(b, p), is_me: p.id === me?.id,
    invite_link: isStaff || (p.invite_token && me && (role === "client" || (role === "agent" && me.side === p.side))) ? (p.invite_token && !p.user_id ? `${APP_URL}/?join=${p.invite_token}` : undefined) : undefined,
  }));
  let lines = s?.lines || [];
  if (role === "client") lines = lines.filter((l) => l.client_part > 0);
  if (role === "provider") lines = lines.filter((l) => l.provider_part > 0);
  if (role === "agent") lines = lines.filter((l) => l.recipient_participant_id === me?.id);
  const comms = lines.map((l) => ({
    id: l.id, recipient: l.recipient_participant_id ? (b.parts.find((p) => p.id === l.recipient_participant_id)?.label || "Агент") : "PayMaster",
    recipient_participant_id: l.recipient_participant_id, kind: l.kind, value: Number(l.value), payer: l.payer, client_share_pct: Number(l.client_share_pct),
    total: l.total, client_part: l.client_part, provider_part: l.provider_part, currency: l.currency,
  }));
  const visibleFiles = b.files.filter((f) => {
    if (isStaff) return true;
    if (role === "provider") return b.parts.some((p) => p.role === "client" && p.user_id === f.user_id);
    return f.user_id === c.user.id || f.uploaded_by === c.user.id;
  }).map((f): Row => ({ ...f, owner: nameOf(b.parts.find((p) => p.user_id === f.user_id) || { role: "client" }) }));
  const docs = b.docs.filter((x) => x.status !== "superseded" && (x.kind === "nda" || role !== "agent")).map((x) => ({
    id: x.id, kind: x.kind, version: x.version, status: x.status, body: x.body, sha256: x.sha256, created_at: x.created_at, signed_at: x.signed_at,
    signatures: b.sigs.filter((sg) => sg.document_id === x.id).map((sg) => {
      const p = b.parts.find((pp) => pp.id === sg.participant_id);
      return { participant: p ? (p.role === "agent" && !isStaff && p.id !== me?.id ? p.label : nameOf(p)) : "?", signed_at: sg.signed_at };
    }),
    signers: (x.kind === "nda" ? ndaSigners(b) : contractSigners(b)).map((p) => ({ name: p.role === "agent" ? p.label : nameOf(p), signed: signedBy(b, x, p.id) })),
    i_must_sign: !!me && (x.kind === "nda" ? ndaSigners(b) : contractSigners(b)).some((p) => p.id === me.id) && !signedBy(b, x, me.id) && x.status === "signing",
  }));
  const legs = role === "agent" ? b.legs.map((l) => ({ id: l.id, asset: l.asset, payer_role: l.payer_role, status: l.status, currency: l.currency, expected_amount: Number(l.expected_amount) }))
    : b.legs.map((l) => ({ ...l, expected_amount: Number(l.expected_amount), received_amount: l.received_amount == null ? null : Number(l.received_amount) }));
  const payouts = b.payouts.filter((p) => isStaff || p.participant_id === me?.id || (role === "provider" && p.participant_id === b.parts.find((x) => x.role === "provider")?.id))
    .map((p) => ({ ...p, amount: Number(p.amount), to: p.participant_id ? nameOf(b.parts.find((x) => x.id === p.participant_id) || {}) : "-" }));
  const conf = (r: string) => {
    const p = b.parts.find((x) => x.role === r);
    return !!p && b.confs.some((cf) => cf.participant_id === p.id);
  };
  // Что нужно сделать мне
  const todo: string[] = [];
  if (me && !FINAL.includes(d.status)) {
    if (d.status === "request" && isStaff) todo.push("setup");
    if (d.status === "invited" && role === "provider" && !d.provider_accepted_at) todo.push("provider_accept");
    if (docs.some((x) => x.kind === "nda" && x.i_must_sign)) todo.push("sign_nda");
    if (me.role === "client" || me.role === "agent") {
      const k = kycState(b, me);
      if (k.missing.length) todo.push("upload_kyc");
    }
    if (isStaff && b.files.some((f) => f.status === "pending")) todo.push("review_kyc");
    if (role === "provider" && visibleFiles.some((f) => f.status === "pending")) todo.push("review_kyc");
    if (ackNeeded(b).some((p) => p.id === me.id) && !acked(b, me) && b.comms.length && !contract) todo.push("ack_commissions");
    if (docs.some((x) => x.kind === "contract" && x.i_must_sign)) todo.push("sign_contract");
    if (d.status === "funding" && (role === "client" || role === "provider")) {
      const l = b.legs.find((x) => x.payer_role === role);
      if (l && l.status === "waiting") todo.push("pay");
    }
    if (d.status === "exchange" && (role === "client" || role === "provider") && !conf(role)) todo.push("confirm_exchange");
    if (isStaff && b.payouts.some((p) => p.status === "pending") && ["releasing", "completed", "cancelled"].includes(d.status)) todo.push("send_payouts");
    if (isStaff && d.status === "funding" && d.mode === "escrow" && b.legs.some((l) => l.asset === "fiat" && l.status === "waiting")) todo.push("check_fiat");
  }
  return {
    role, me: me ? { id: me.id, role: me.role, side: me.side, label: me.label } : null,
    deal: {
      id: d.id, number: d.number, mode: d.mode, operation: d.operation, status: d.status, status_text: STATUS_RU[d.status],
      amount_send: d.amount_send == null ? null : Number(d.amount_send), currency_send: d.currency_send,
      amount_receive: d.amount_receive == null ? null : Number(d.amount_receive), currency_receive: d.currency_receive,
      rate: d.rate == null ? null : Number(d.rate), network: d.network, details: d.details,
      client_wallet: role === "agent" ? undefined : d.client_wallet, client_bank: role === "agent" ? undefined : d.client_bank,
      sender_bank: role === "agent" ? undefined : d.sender_bank, deadline: d.deadline, kyc_retention_days: d.kyc_retention_days,
      provider: b.provider ? { id: b.provider.id, name: b.provider.name, kind: b.provider.kind, country: b.provider.country } : null,
      provider_accepted: !!d.provider_accepted_at, provider_declined_reason: d.provider_declined_reason,
      client_invite_link: isStaff && d.invite_token && !clientPart(b)?.user_id ? `${APP_URL}/?join=${d.invite_token}` : undefined,
      created_at: d.created_at, closed_at: d.closed_at, commission_version: d.commission_version,
    },
    settlement: s && role !== "agent" ? {
      client_pays: s.client_pays, client_gets: role === "provider" ? { ...s.client_gets, commission: undefined } : s.client_gets,
      provider_pays: s.provider_pays, provider_gets: role === "client" ? { ...s.provider_gets, commission: undefined } : s.provider_gets,
    } : null,
    participants: parts, commissions: comms, files: visibleFiles, documents: docs, legs, payouts,
    confirmations: { client: conf("client"), provider: conf("provider") }, todo,
  };
}

// ======================= Действия =======================
async function requireDeal(c: Ctx, id: string, roles?: string[]) {
  const b = await load(c.sb, id);
  const role = viewerRole(c, b);
  if (!role) fail("forbidden", 403);
  if (roles && !roles.includes(role!)) fail("forbidden", 403);
  return { b, role: role! };
}

const OPS = ["fiat_transfer", "fiat_to_usdt", "usdt_to_fiat"];
const num = (v: unknown) => (v === "" || v == null ? null : Number(v));

function validateDealInput(p: Row) {
  if (!OPS.includes(p.operation)) fail("bad_operation");
  const out: Row = {
    operation: p.operation, amount_send: num(p.amount_send), currency_send: String(p.currency_send || "").toUpperCase().slice(0, 5) || null,
    amount_receive: num(p.amount_receive), currency_receive: String(p.currency_receive || "").toUpperCase().slice(0, 5) || null,
    details: p.details ? String(p.details).slice(0, 2000) : null, deadline: p.deadline || null,
    client_bank: p.client_bank && typeof p.client_bank === "object" ? p.client_bank : {},
    sender_bank: p.sender_bank && typeof p.sender_bank === "object" ? p.sender_bank : {},
  };
  if (p.operation === "fiat_to_usdt") out.currency_receive = "USDT";
  if (p.operation === "usdt_to_fiat") out.currency_send = "USDT";
  if (p.operation !== "fiat_transfer") {
    out.network = p.network === "ERC20" ? "ERC20" : "TRC20";
  }
  if (p.client_wallet) {
    const w = String(p.client_wallet).trim();
    if (out.network === "TRC20" && !TRON_RE.test(w)) fail("bad_wallet");
    if (out.network === "ERC20" && !ETH_RE.test(w)) fail("bad_wallet");
    out.client_wallet = w;
  }
  if (out.amount_send != null && !(out.amount_send > 0)) fail("bad_amount");
  if (out.amount_receive != null && !(out.amount_receive > 0)) fail("bad_amount");
  return out;
}

async function addParticipant(sb: DB, dealId: string, row: Row) {
  const { data, error } = await sb.from("pf_participants").insert({ deal_id: dealId, ...row }).select("*").single();
  if (error) throw error;
  return data;
}

async function nextAgentLabel(sb: DB, dealId: string, side: string) {
  const { count } = await sb.from("pf_participants").select("id", { count: "exact", head: true }).eq("deal_id", dealId).eq("role", "agent").eq("side", side);
  return `Агент ${(count || 0) + 1} (сторона ${side === "client" ? "клиента" : "PayMaster"})`;
}

async function ensureCoreParticipants(sb: DB, b: Bundle) {
  if (!b.parts.some((p) => p.role === "paymaster")) b.parts.push(await addParticipant(sb, b.deal.id, { role: "paymaster", joined_at: new Date().toISOString() }));
  if (b.deal.provider_id && !b.parts.some((p) => p.role === "provider")) b.parts.push(await addParticipant(sb, b.deal.id, { role: "provider", joined_at: new Date().toISOString() }));
  if (!b.parts.some((p) => p.role === "client")) {
    b.parts.push(await addParticipant(sb, b.deal.id, { role: "client", invite_token: b.deal.invite_token }));
  }
}

// Контракт заблокирован, если его уже кто-то подписал
function contractLocked(b: Bundle) {
  const ct = currentDoc(b, "contract");
  return !!ct && (ct.status === "signed" || b.sigs.some((s) => s.document_id === ct.id));
}

async function resetContract(sb: DB, b: Bundle) {
  const ct = currentDoc(b, "contract");
  if (ct && ct.status === "signing" && !b.sigs.some((s) => s.document_id === ct.id)) {
    await sb.from("pf_documents").update({ status: "superseded" }).eq("id", ct.id);
    ct.status = "superseded";
  }
}

async function handle(action: string, p: Row, c: Ctx): Promise<unknown> {
  const sb = c.sb;
  const uid = c.user.id;
  const isStaff = !!c.staff;
  const staffOnly = () => !isStaff && fail("forbidden", 403);

  switch (action) {
    // ---------- Профиль ----------
    case "me": {
      const { data: prof } = await sb.from("pf_profiles").select("*").eq("user_id", uid).maybeSingle();
      const { data: files } = await sb.from("pf_files").select("id, kind, status, original_name, uploaded_at, review_comment, deal_id")
        .eq("user_id", uid).is("deleted_at", null).order("uploaded_at", { ascending: false });
      const { data: provs } = c.providerIds.length ? await sb.from("pf_providers").select("id, name").in("id", c.providerIds) : { data: [] };
      const { data: owner } = await sb.from("staff").select("user_id").eq("role", "owner").is("removed_at", null).limit(1);
      return {
        user: {
          id: uid, telegram_id: c.user.telegram_id, username: c.user.username, first_name: c.user.first_name, full_name: c.user.full_name,
          country: c.user.country, phone: c.user.phone, account_role: c.user.account_role,
        },
        profile: prof || { entity: "personal", kyc_status: "none", payout_details: {} }, files: files || [], staff: c.staff, providers: provs || [],
        owner_exists: !!owner?.length,
      };
    }
    case "profile_update": {
      const u: Row = {};
      if (p.full_name !== undefined) u.full_name = String(p.full_name).trim().slice(0, 120) || null;
      if (p.country !== undefined) u.country = String(p.country).trim().slice(0, 60) || null;
      if (p.phone !== undefined) u.phone = String(p.phone).replace(/[^\d+]/g, "").slice(0, 20) || null;
      if (p.account_role && ["client", "agent"].includes(p.account_role)) u.account_role = p.account_role;
      if (Object.keys(u).length) await sb.from("users").update(u).eq("id", uid);
      if (p.consent === true) {
        // согласие на обработку данных (GDPR) - фиксируется с версией текста
        await sb.from("consents").insert({ user_id: uid, kind: "data_processing", policy_version: "pf-1" });
      }
      const pr: Row = { user_id: uid, updated_at: new Date().toISOString() };
      if (p.entity) pr.entity = p.entity === "company" ? "company" : "personal";
      for (const k of ["company_name", "company_reg", "company_country"]) if (p[k] !== undefined) pr[k] = String(p[k] || "").slice(0, 200) || null;
      if (p.payout_method) {
        pr.payout_method = p.payout_method === "bank" ? "bank" : "usdt";
        const det = p.payout_details || {};
        if (pr.payout_method === "usdt") {
          const net = det.network === "ERC20" ? "ERC20" : "TRC20";
          const addr = String(det.address || "").trim();
          if (addr && !(net === "TRC20" ? TRON_RE : ETH_RE).test(addr)) fail("bad_wallet");
          pr.payout_details = { network: net, address: addr };
        } else {
          pr.payout_details = { holder: det.holder || "", bank: det.bank || "", iban: det.iban || "", bic: det.bic || "" };
        }
      }
      await sb.from("pf_profiles").upsert(pr);
      return { ok: true };
    }
    case "claim_owner": {
      const { data: owner } = await sb.from("staff").select("user_id").eq("role", "owner").is("removed_at", null).limit(1);
      if (owner?.length) fail("owner_exists");
      const { data: st } = await sb.from("settings").select("value").eq("key", "pf_owner_claim_hash").maybeSingle();
      if (!st?.value || (await sha256Hex(String(p.code || "").trim())) !== st.value) {
        await rate(sb, "claim:" + uid, 5, 3600);
        fail("bad_code");
      }
      await sb.from("staff").upsert({
        user_id: uid, role: "owner",
        permissions: ["queue_view", "request_accept", "participants_shares", "status_change", "request_edit", "operator_company_edit", "sign_for_operator", "service_types_templates", "access_log_view"],
      });
      await sb.from("settings").delete().eq("key", "pf_owner_claim_hash");
      log("owner claimed", { uid });
      return { ok: true };
    }
    case "staff_add": {
      if (c.staff?.role !== "owner") fail("forbidden", 403);
      const { data: u } = await sb.from("users").select("id").eq("username", String(p.username || "").replace("@", "")).maybeSingle();
      if (!u) fail("user_not_found");
      await sb.from("staff").upsert({ user_id: u!.id, role: "moderator", permissions: ["queue_view", "request_accept", "status_change", "request_edit", "sign_for_operator"], added_by: uid, removed_at: null });
      return { ok: true };
    }
    case "otp_send":
      return await otpSend(c, String(p.purpose || "sign"));

    // ---------- Файлы KYC ----------
    case "file_upload": {
      await rate(sb, "upload:" + uid, 40, 3600);
      const kinds = ["passport", "cis", "director_passport", "bank_statement", "pof", "contract_upload", "other"];
      if (!kinds.includes(p.kind)) fail("bad_kind");
      let owner = uid;
      let dealId: string | null = p.deal_id || null;
      if (dealId) {
        const { b, role } = await requireDeal(c, dealId);
        if (p.for_participant_id) {
          const target = b.parts.find((x) => x.id === p.for_participant_id);
          const me = myPart(c, b, role);
          // агент стороны клиента может загрузить документы своего клиента
          if (!target?.user_id || !(target.role === "client" && me?.role === "agent" && me.side === "client") && !isStaff) fail("forbidden", 403);
          owner = target!.user_id;
        }
      }
      const bytes = unb64(String(p.data || ""));
      if (!bytes.length || bytes.length > MAX_FILE) fail("bad_size");
      const mime = sniffMime(bytes);
      if (!mime) fail("bad_type");
      const { iv, ct } = await encrypt(bytes);
      const path = `${owner}/${crypto.randomUUID()}.bin`;
      const up = await sb.storage.from("pf-kyc").upload(path, ct, { contentType: "application/octet-stream" });
      if (up.error) throw up.error;
      const { data: f, error } = await sb.from("pf_files").insert({
        user_id: owner, deal_id: dealId, uploaded_by: uid, kind: p.kind, storage_path: path, iv, mime, size_bytes: bytes.length,
        original_name: String(p.name || "").slice(0, 120),
      }).select("id, kind, status").single();
      if (error) throw error;
      await sb.from("pf_profiles").upsert({ user_id: owner, kyc_status: "pending", updated_at: new Date().toISOString() });
      if (dealId) {
        await event(sb, dealId, uid, "file_uploaded", { kind: p.kind });
        const b2 = await load(sb, dealId);
        await notifyDeal(sb, b2, `Сделка PMC-${b2.deal.number}: загружен документ на проверку`, [...b2.providerMembers]);
      }
      log("file uploaded", { kind: p.kind, size: bytes.length });
      return f;
    }
    case "file_view": {
      const { data: f } = await sb.from("pf_files").select("*").eq("id", p.file_id).is("deleted_at", null).maybeSingle();
      if (!f) fail("not_found", 404);
      let allowed = isStaff || f!.user_id === uid || f!.uploaded_by === uid;
      if (!allowed && c.providerIds.length) {
        // провайдер видит документы клиентов своих сделок
        const { data: ps } = await sb.from("pf_participants").select("deal_id").eq("user_id", f!.user_id).eq("role", "client");
        const ids = (ps || []).map((x) => x.deal_id);
        if (ids.length) {
          const { data: ds } = await sb.from("pf_deals").select("id").in("id", ids).in("provider_id", c.providerIds).neq("status", "request");
          allowed = !!ds?.length;
        }
      }
      await sb.from("pf_file_access").insert({ file_id: f!.id, user_id: uid, action: "view", allowed });
      if (!allowed) fail("forbidden", 403);
      const dl = await sb.storage.from("pf-kyc").download(f!.storage_path);
      if (dl.error) throw dl.error;
      const plain = await decrypt(new Uint8Array(await dl.data.arrayBuffer()), f!.iv);
      return { mime: f!.mime, name: f!.original_name, data: b64(plain) };
    }
    case "file_review": {
      const { data: f } = await sb.from("pf_files").select("*").eq("id", p.file_id).maybeSingle();
      if (!f) fail("not_found", 404);
      let ok = isStaff;
      if (!ok && c.providerIds.length) {
        const { data: ps } = await sb.from("pf_participants").select("deal_id").eq("user_id", f!.user_id).eq("role", "client");
        const ids = (ps || []).map((x) => x.deal_id);
        if (ids.length) {
          const { data: ds } = await sb.from("pf_deals").select("id").in("id", ids).in("provider_id", c.providerIds);
          ok = !!ds?.length;
        }
      }
      if (!ok) fail("forbidden", 403);
      const status = p.status === "approved" ? "approved" : "rejected";
      await sb.from("pf_files").update({ status, review_comment: p.comment || null, reviewed_by: uid, reviewed_at: new Date().toISOString() }).eq("id", f!.id);
      await sb.from("pf_file_access").insert({ file_id: f!.id, user_id: uid, action: "review_" + status, allowed: true });
      // пересчитать статусы связанных сделок
      const { data: ps } = await sb.from("pf_participants").select("deal_id").eq("user_id", f!.user_id);
      for (const x of ps || []) {
        const b = await load(sb, x.deal_id);
        await event(sb, x.deal_id, uid, "file_reviewed", { kind: f!.kind, status });
        await recompute(sb, b);
      }
      return { ok: true };
    }

    // ---------- Сделки ----------
    case "deals_list": {
      if (isStaff) await purgeKyc(sb);
      let q = sb.from("pf_deals").select("id, number, mode, operation, status, amount_send, currency_send, amount_receive, currency_receive, created_at, provider_id, client_user_id")
        .order("created_at", { ascending: false }).limit(200);
      if (!isStaff) {
        const { data: ps } = await sb.from("pf_participants").select("deal_id").eq("user_id", uid).is("removed_at", null);
        const ids = (ps || []).map((x) => x.deal_id);
        const ors = [];
        if (ids.length) ors.push(`id.in.(${ids.join(",")})`);
        if (c.providerIds.length) ors.push(`and(provider_id.in.(${c.providerIds.join(",")}),status.neq.request)`);
        if (!ors.length) return { deals: [] };
        q = q.or(ors.join(","));
      }
      const { data } = await q;
      return { deals: (data || []).map((d) => ({ ...d, status_text: STATUS_RU[d.status] })) };
    }
    case "deal_get": {
      const { b, role } = await requireDeal(c, p.id);
      if (role === "paymaster" || ["client", "provider"].includes(role)) await autoCheckUsdt(sb, b);
      await recompute(sb, b);
      const out = view(c, b);
      const { data: ev } = await sb.from("pf_events").select("id, type, payload, created_at, visibility").eq("deal_id", b.deal.id).order("id", { ascending: false }).limit(60);
      return { ...out, events: (ev || []).filter((e) => role === "paymaster" || (e.visibility === "all" && (role !== "agent" || e.type === "status"))) };
    }
    case "request_create": {
      // Клиент или агент подаёт запрос
      await rate(sb, "req:" + uid, 20, 3600);
      const input = validateDealInput(p);
      const asAgent = p.as === "agent";
      const token = randomToken(16);
      const { data: d, error } = await sb.from("pf_deals").insert({ ...input, status: "request", created_by: uid, client_user_id: asAgent ? null : uid, invite_token: token })
        .select("*").single();
      if (error) throw error;
      if (asAgent) {
        await addParticipant(sb, d.id, { role: "agent", side: "client", user_id: uid, label: "Агент 1 (сторона клиента)", joined_at: new Date().toISOString() });
        await addParticipant(sb, d.id, { role: "client", invite_token: token });
      } else {
        await addParticipant(sb, d.id, { role: "client", user_id: uid, joined_at: new Date().toISOString() });
      }
      await event(sb, d.id, uid, "created", { by: asAgent ? "agent" : "client" });
      const b = await load(sb, d.id);
      await notifyDeal(sb, b, `Новый запрос PMC-${d.number}`, (await sb.from("staff").select("user_id").is("removed_at", null)).data?.map((x) => x.user_id));
      return { id: d.id, number: d.number, client_invite_link: asAgent ? `${APP_URL}/?join=${token}` : undefined };
    }
    case "deal_create": {
      // PayMaster создаёт кабинет сделки и приглашает клиента
      staffOnly();
      const input = validateDealInput(p);
      const token = randomToken(16);
      const { data: d, error } = await sb.from("pf_deals").insert({ ...input, status: "draft", created_by: uid, invite_token: token }).select("*").single();
      if (error) throw error;
      await addParticipant(sb, d.id, { role: "client", invite_token: token });
      await event(sb, d.id, uid, "created", { by: "paymaster" });
      return { id: d.id, number: d.number };
    }
    case "deal_setup": {
      // PayMaster выбирает режим и провайдера, отправляет в кабинет
      staffOnly();
      const { b } = await requireDeal(c, p.id);
      if (!["request", "draft", "invited"].includes(b.deal.status) && !(p.edit_terms && !contractLocked(b))) fail("too_late");
      const patch: Row = {};
      if (p.mode) patch.mode = p.mode === "direct" ? "direct" : "escrow";
      if (p.provider_id) {
        const { data: pv } = await sb.from("pf_providers").select("id").eq("id", p.provider_id).eq("active", true).maybeSingle();
        if (!pv) fail("bad_provider");
        if (p.provider_id !== b.deal.provider_id) { patch.provider_id = p.provider_id; patch.provider_accepted_at = null; patch.provider_declined_reason = null; }
      }
      for (const k of ["amount_send", "amount_receive", "rate"]) if (p[k] !== undefined) patch[k] = num(p[k]);
      for (const k of ["currency_send", "currency_receive"]) if (p[k]) patch[k] = String(p[k]).toUpperCase().slice(0, 5);
      if (p.kyc_retention_days) patch.kyc_retention_days = Math.max(1, Math.min(3650, Number(p.kyc_retention_days)));
      if (p.deadline !== undefined) patch.deadline = p.deadline || null;
      if (p.client_wallet !== undefined) patch.client_wallet = p.client_wallet || null;
      if (p.client_bank) patch.client_bank = p.client_bank;
      if (p.details !== undefined) patch.details = p.details;
      const mode = patch.mode || b.deal.mode;
      const provider = patch.provider_id || b.deal.provider_id;
      if (p.send) {
        if (!mode || !provider) fail("mode_and_provider_required");
        if (["request", "draft"].includes(b.deal.status)) patch.status = "invited";
      }
      if (Object.keys(patch).length) await sb.from("pf_deals").update(patch).eq("id", b.deal.id);
      if (patch.amount_send !== undefined || patch.amount_receive !== undefined) await resetContract(sb, b);
      const b2 = await load(sb, b.deal.id);
      if (patch.provider_id && b.parts.some((x) => x.role === "provider")) {
        // смена провайдера: участник-провайдер остаётся, подписи NDA нового провайдера потребуются заново
        const nda = currentDoc(b2, "nda");
        if (nda) { await sb.from("pf_documents").update({ status: "superseded" }).eq("id", nda.id); nda.status = "superseded"; }
      }
      await ensureCoreParticipants(sb, b2);
      if (patch.status === "invited") {
        await event(sb, b.deal.id, uid, "sent_to_cabinet", { mode, provider });
        await event(sb, b.deal.id, null, "status", { from: b.deal.status, to: "invited" });
        await notifyDeal(sb, b2, `Сделка PMC-${b2.deal.number} открыта. Режим: ${mode === "escrow" ? "эскроу" : "прямая купля-продажа"}. Откройте кабинет сделки.`);
      }
      await recompute(sb, await load(sb, b.deal.id));
      return { ok: true, client_invite_link: b2.parts.find((x) => x.role === "client" && !x.user_id) ? `${APP_URL}/?join=${b2.deal.invite_token}` : undefined };
    }
    case "join": {
      const token = String(p.token || "");
      if (!token) fail("bad_token");
      const { data: part } = await sb.from("pf_participants").select("*").eq("invite_token", token).is("removed_at", null).maybeSingle();
      if (!part) fail("invite_not_found", 404);
      if (part!.user_id && part!.user_id !== uid) fail("invite_used");
      const { data: dup } = await sb.from("pf_participants").select("id").eq("deal_id", part!.deal_id).eq("user_id", uid).is("removed_at", null).maybeSingle();
      if (dup && dup.id !== part!.id) fail("already_participant");
      await sb.from("pf_participants").update({ user_id: uid, joined_at: new Date().toISOString() }).eq("id", part!.id);
      if (part!.role === "client") await sb.from("pf_deals").update({ client_user_id: uid }).eq("id", part!.deal_id);
      await event(sb, part!.deal_id, uid, "joined", { role: part!.role, label: part!.label });
      const b = await load(sb, part!.deal_id);
      if (currentDoc(b, "nda") && !currentDoc(b, "contract")) await createDoc(sb, b, "nda"); // новая сторона - NDA подписывается заново
      await recompute(sb, b);
      return { deal_id: part!.deal_id };
    }
    case "provider_respond": {
      const { b, role } = await requireDeal(c, p.id, ["provider", "paymaster"]);
      if (b.deal.status !== "invited") fail("bad_status");
      if (p.accept) {
        await sb.from("pf_deals").update({ provider_accepted_at: new Date().toISOString(), provider_declined_reason: null }).eq("id", b.deal.id);
        b.deal.provider_accepted_at = new Date().toISOString();
        await event(sb, b.deal.id, uid, "provider_accepted", {});
      } else {
        await sb.from("pf_deals").update({ provider_declined_reason: String(p.reason || "").slice(0, 500) || "без причины", provider_id: null, status: "draft" }).eq("id", b.deal.id);
        await event(sb, b.deal.id, uid, "provider_declined", { reason: p.reason });
        await notifyDeal(sb, b, `Провайдер отклонил сделку PMC-${b.deal.number}: ${p.reason || ""}`, (await sb.from("staff").select("user_id").is("removed_at", null)).data?.map((x) => x.user_id));
        return { ok: true };
      }
      await recompute(sb, b);
      log("provider respond", { role, accept: !!p.accept });
      return { ok: true };
    }
    case "agent_add": {
      const { b, role } = await requireDeal(c, p.id);
      if (contractLocked(b) || currentDoc(b, "contract")?.status === "signed") fail("contract_locked");
      const me = myPart(c, b, role);
      let side = p.side === "paymaster" ? "paymaster" : "client";
      if (role === "agent") side = me!.side;
      else if (role === "client") side = "client";
      else if (role !== "paymaster") fail("forbidden", 403);
      const token = randomToken(16);
      const label = await nextAgentLabel(sb, b.deal.id, side);
      const part = await addParticipant(sb, b.deal.id, { role: "agent", side, label, invite_token: token });
      await event(sb, b.deal.id, uid, "agent_invited", { label });
      await resetContract(sb, b);
      return { participant_id: part.id, label, invite_link: `${APP_URL}/?join=${token}` };
    }
    case "participant_remove": {
      staffOnly();
      const { b } = await requireDeal(c, p.id);
      if (currentDoc(b, "contract")?.status === "signed") fail("contract_locked");
      const t = b.parts.find((x) => x.id === p.participant_id);
      if (!t || t.role !== "agent") fail("only_agents");
      await sb.from("pf_participants").update({ removed_at: new Date().toISOString(), invite_token: null }).eq("id", t!.id);
      await sb.from("pf_commissions").delete().eq("recipient_participant_id", t!.id);
      await sb.from("pf_deals").update({ commission_version: b.deal.commission_version + 1 }).eq("id", b.deal.id);
      await event(sb, b.deal.id, uid, "agent_removed", { label: t!.label });
      await resetContract(sb, b);
      await recompute(sb, await load(sb, b.deal.id));
      return { ok: true };
    }
    case "commissions_set": {
      staffOnly();
      const { b } = await requireDeal(c, p.id);
      if (currentDoc(b, "contract") && b.sigs.some((s) => s.document_id === currentDoc(b, "contract")!.id)) fail("contract_locked");
      const lines = Array.isArray(p.lines) ? p.lines : [];
      const rows = lines.map((l: Row) => {
        if (l.recipient_participant_id && !b.parts.some((x) => x.id === l.recipient_participant_id && x.role === "agent")) fail("bad_recipient");
        const v = Number(l.value);
        if (!(v >= 0)) fail("bad_value");
        return {
          deal_id: b.deal.id, recipient_participant_id: l.recipient_participant_id || null, kind: l.kind === "fixed" ? "fixed" : "percent", value: v,
          payer: ["client", "provider", "split"].includes(l.payer) ? l.payer : "client",
          client_share_pct: l.payer === "split" ? Math.max(0, Math.min(100, Number(l.client_share_pct ?? 50))) : l.payer === "provider" ? 0 : 100,
        };
      });
      await sb.from("pf_commissions").delete().eq("deal_id", b.deal.id);
      if (rows.length) await sb.from("pf_commissions").insert(rows);
      await sb.from("pf_deals").update({ commission_version: b.deal.commission_version + 1 }).eq("id", b.deal.id);
      await event(sb, b.deal.id, uid, "commissions_changed", { count: rows.length });
      await resetContract(sb, b);
      const b2 = await load(sb, b.deal.id);
      await recompute(sb, b2);
      await notifyDeal(sb, b2, `Сделка PMC-${b2.deal.number}: комиссии обновлены, подтвердите свою часть`);
      return { ok: true };
    }
    case "commissions_ack": {
      const { b, role } = await requireDeal(c, p.id);
      const me = myPart(c, b, role);
      if (!me || !ackNeeded(b).some((x) => x.id === me.id)) fail("not_required");
      await otpCheck(c, "ack:" + b.deal.id, p.otp);
      await sb.from("pf_commission_acks").upsert({ deal_id: b.deal.id, participant_id: me!.id, version: b.deal.commission_version });
      b.acks.push({ deal_id: b.deal.id, participant_id: me!.id, version: b.deal.commission_version });
      await event(sb, b.deal.id, uid, "commissions_acked", { who: me!.role === "agent" ? me!.label : me!.role });
      await recompute(sb, b);
      return { ok: true };
    }
    case "doc_sign": {
      const { data: doc } = await sb.from("pf_documents").select("*").eq("id", p.doc_id).maybeSingle();
      if (!doc) fail("not_found", 404);
      const { b, role } = await requireDeal(c, doc!.deal_id);
      const me = myPart(c, b, role);
      const signers = doc!.kind === "nda" ? ndaSigners(b) : contractSigners(b);
      if (!me || !signers.some((x) => x.id === me.id)) fail("not_signer", 403);
      if (doc!.status !== "signing") fail("doc_not_signing");
      if (signedBy(b, doc!, me!.id)) return { ok: true };
      await otpCheck(c, "sign:" + doc!.id, p.otp);
      const { error } = await sb.from("pf_signatures").insert({
        document_id: doc!.id, participant_id: me!.id, user_id: uid, full_name: c.user.full_name || c.user.first_name, doc_sha256: doc!.sha256, ip: c.ip, user_agent: c.ua,
      });
      if (error) throw error;
      b.sigs.push({ document_id: doc!.id, participant_id: me!.id });
      if (signers.every((x) => signedBy(b, doc!, x.id))) {
        await sb.from("pf_documents").update({ status: "signed", signed_at: new Date().toISOString() }).eq("id", doc!.id);
        const dd = b.docs.find((x) => x.id === doc!.id);
        if (dd) dd.status = "signed";
        if (me!.role === "agent" || doc!.kind === "nda") await sb.from("pf_participants").update({ nda_signed_at: new Date().toISOString() }).eq("id", me!.id);
      }
      await event(sb, b.deal.id, uid, "signed", { kind: doc!.kind, who: me!.role === "agent" ? me!.label : me!.role });
      await recompute(sb, b);
      return { ok: true };
    }

    // ---------- Оплаты ----------
    case "leg_mark_sent": {
      const { data: leg } = await sb.from("pf_legs").select("*").eq("id", p.leg_id).maybeSingle();
      if (!leg) fail("not_found", 404);
      const { b, role } = await requireDeal(c, leg!.deal_id, ["client", "provider", "paymaster"]);
      if (role !== "paymaster" && role !== leg!.payer_role) fail("forbidden", 403);
      if (leg!.status !== "waiting") fail("bad_status");
      await sb.from("pf_legs").update({ status: "sent", deposit_ref: String(p.ref || "").slice(0, 200) || null }).eq("id", leg!.id);
      await event(sb, b.deal.id, uid, "leg_sent", { payer: leg!.payer_role, asset: leg!.asset, ref: p.ref });
      if (leg!.asset === "usdt" && leg!.network === "TRC20") await autoCheckUsdt(sb, await load(sb, b.deal.id));
      await notifyDeal(sb, b, `Сделка PMC-${b.deal.number}: ${leg!.payer_role === "client" ? "клиент" : "провайдер"} отметил отправку ${leg!.expected_amount} ${leg!.currency}`);
      return { ok: true };
    }
    case "leg_mark_received": {
      // Эскроу: фиат подтверждает PayMaster (позже - автоматически по API банка).
      // Прямая сделка: получение подтверждает получатель.
      const { data: leg } = await sb.from("pf_legs").select("*").eq("id", p.leg_id).maybeSingle();
      if (!leg) fail("not_found", 404);
      const { b, role } = await requireDeal(c, leg!.deal_id, ["client", "provider", "paymaster"]);
      const receiver = b.deal.mode === "escrow" ? "paymaster" : leg!.payer_role === "client" ? "provider" : "client";
      if (role !== receiver && role !== "paymaster") fail("forbidden", 403);
      if (!["waiting", "sent", "received"].includes(leg!.status)) fail("bad_status");
      const amount = p.amount == null || p.amount === "" ? Number(leg!.expected_amount) : Number(p.amount);
      await applyReceipt(sb, b, leg!, amount, String(p.ref || leg!.deposit_ref || ""), uid);
      await recompute(sb, await load(sb, b.deal.id));
      return { ok: true };
    }
    case "leg_check": {
      const { data: leg } = await sb.from("pf_legs").select("*").eq("id", p.leg_id).maybeSingle();
      if (!leg) fail("not_found", 404);
      const { b } = await requireDeal(c, leg!.deal_id, ["client", "provider", "paymaster"]);
      const found = await autoCheckUsdt(sb, b, p.tx_hash ? String(p.tx_hash).trim() : undefined);
      await recompute(sb, await load(sb, b.deal.id));
      return { found };
    }
    case "exchange_confirm": {
      const { b, role } = await requireDeal(c, p.id, ["client", "provider"]);
      if (b.deal.status !== "exchange") fail("bad_status");
      const me = myPart(c, b, role)!;
      await otpCheck(c, "exchange:" + b.deal.id, p.otp);
      await sb.from("pf_confirmations").upsert({ deal_id: b.deal.id, participant_id: me.id, kind: "exchange" });
      b.confs.push({ participant_id: me.id, kind: "exchange" });
      await event(sb, b.deal.id, uid, "exchange_confirmed", { by: role });
      const both = ["client", "provider"].every((r) => {
        const x = b.parts.find((pp) => pp.role === r);
        return x && b.confs.some((cf) => cf.participant_id === x.id);
      });
      if (both) {
        await createReleasePayouts(sb, b);
        await event(sb, b.deal.id, null, "release_started", {});
      }
      await recompute(sb, b);
      return { ok: true };
    }
    case "payout_mark_sent": {
      staffOnly();
      const { data: po } = await sb.from("pf_payouts").select("*").eq("id", p.payout_id).maybeSingle();
      if (!po) fail("not_found", 404);
      if (po!.status === "sent") return { ok: true };
      const ref = String(p.ref || "").trim();
      if (!ref) fail("ref_required");
      let verified = false;
      if (po!.asset === "usdt" && po!.destination?.network === "TRC20" && po!.destination?.address) {
        const { data: setting } = await sb.from("settings").select("value").eq("key", "pf_escrow").maybeSingle();
        const from = setting?.value?.usdt?.TRC20;
        if (from) {
          const out = await trc20Outgoing(from);
          verified = out.some((t) => t.hash === ref && t.to === po!.destination.address && Math.abs(t.amount - Number(po!.amount)) < 0.01);
        }
      }
      await sb.from("pf_payouts").update({ status: "sent", ref, sent_at: new Date().toISOString() }).eq("id", po!.id);
      await event(sb, po!.deal_id, uid, "payout_sent", { purpose: po!.purpose, amount: Number(po!.amount), currency: po!.currency, verified });
      const b = await load(sb, po!.deal_id);
      if (b.payouts.filter((x) => x.purpose === "principal").every((x) => x.status === "sent")) {
        await sb.from("pf_legs").update({ status: "settled", settled_at: new Date().toISOString() }).eq("deal_id", b.deal.id).in("status", ["released"]);
      }
      const target = b.parts.find((x) => x.id === po!.participant_id);
      if (target?.user_id) await notifyDeal(sb, b, `Сделка PMC-${b.deal.number}: выплата ${Number(po!.amount)} ${po!.currency} отправлена`, [target.user_id]);
      if (target?.role === "provider") await notifyDeal(sb, b, `Сделка PMC-${b.deal.number}: выплата ${Number(po!.amount)} ${po!.currency} отправлена`, b.providerMembers);
      await recompute(sb, b);
      return { ok: true, verified };
    }
    case "deal_cancel": {
      staffOnly();
      const { b } = await requireDeal(c, p.id);
      if (FINAL.includes(b.deal.status)) fail("bad_status");
      const rows: Row[] = [];
      if (b.deal.mode === "escrow") {
        for (const l of b.legs) {
          if (["received", "locked"].includes(l.status) && l.received_amount) {
            const part = b.parts.find((x) => x.role === l.payer_role);
            rows.push({ deal_id: b.deal.id, participant_id: part?.id, purpose: "refund", asset: l.asset, amount: Number(l.received_amount), currency: l.currency, destination: destOf(b, part, l.asset, l.currency) });
          }
        }
      }
      if (rows.length) await sb.from("pf_payouts").insert(rows);
      await sb.from("pf_deals").update({ status: "cancelled", closed_at: new Date().toISOString() }).eq("id", b.deal.id);
      await event(sb, b.deal.id, uid, "status", { from: b.deal.status, to: "cancelled", reason: p.reason, refunds: rows.length });
      await notifyDeal(sb, b, `Сделка PMC-${b.deal.number} отменена${p.reason ? ": " + p.reason : ""}${rows.length ? ". Внесённые суммы будут возвращены." : ""}`);
      return { ok: true, refunds: rows.length };
    }
    case "deal_reject": {
      staffOnly();
      const { b } = await requireDeal(c, p.id);
      if (b.deal.status !== "request") fail("bad_status");
      await sb.from("pf_deals").update({ status: "rejected", closed_at: new Date().toISOString() }).eq("id", b.deal.id);
      await event(sb, b.deal.id, uid, "status", { from: "request", to: "rejected", reason: p.reason });
      await notifyDeal(sb, b, `Запрос PMC-${b.deal.number} отклонён${p.reason ? ": " + p.reason : ""}`);
      return { ok: true };
    }
    case "dispute_resolve": {
      staffOnly();
      const { b } = await requireDeal(c, p.id);
      if (b.deal.status !== "dispute") fail("bad_status");
      await sb.from("pf_deals").update({ status: "funding" }).eq("id", b.deal.id);
      await event(sb, b.deal.id, uid, "dispute_resolved", { note: p.note });
      b.deal.status = "funding";
      await recompute(sb, await load(sb, b.deal.id));
      return { ok: true };
    }

    // ---------- Провайдеры и настройки ----------
    case "providers_list": {
      staffOnly();
      const { data } = await sb.from("pf_providers").select("*").order("created_at");
      const { data: mem } = await sb.from("pf_provider_members").select("provider_id, user_id");
      const uids = [...new Set((mem || []).map((m) => m.user_id))];
      const { data: us } = uids.length ? await sb.from("users").select("id, username, first_name, full_name").in("id", uids) : { data: [] };
      return {
        providers: (data || []).map((pv) => ({
          ...pv, invite_link: pv.member_invite_token ? `${APP_URL}/?provider=${pv.member_invite_token}` : null,
          members: (mem || []).filter((m) => m.provider_id === pv.id).map((m) => (us || []).find((u) => u.id === m.user_id)).filter(Boolean),
        })),
      };
    }
    case "provider_save": {
      staffOnly();
      const row: Row = {
        name: String(p.name || "").trim().slice(0, 200), kind: p.kind === "bank" ? "bank" : "company", country: p.country || null, bank_name: p.bank_name || null,
        currencies: Array.isArray(p.currencies) ? p.currencies.map((x: string) => String(x).toUpperCase().slice(0, 5)) : [],
        notes: p.notes || null, active: p.active !== false, payment_details: p.payment_details || {},
      };
      if (!row.name) fail("name_required");
      if (p.id) {
        await sb.from("pf_providers").update(row).eq("id", p.id);
        return { id: p.id };
      }
      row.member_invite_token = randomToken(16);
      const { data } = await sb.from("pf_providers").insert(row).select("id").single();
      return { id: data!.id, invite_link: `${APP_URL}/?provider=${row.member_invite_token}` };
    }
    case "provider_join": {
      const { data: pv } = await sb.from("pf_providers").select("id, name").eq("member_invite_token", String(p.token || "")).maybeSingle();
      if (!pv) fail("invite_not_found", 404);
      await sb.from("pf_provider_members").upsert({ provider_id: pv!.id, user_id: uid });
      log("provider member joined", { provider: pv!.id });
      return { provider: pv };
    }
    case "settings_get": {
      staffOnly();
      const { data } = await sb.from("settings").select("value").eq("key", "pf_escrow").maybeSingle();
      return { escrow: data?.value || { fiat: {}, usdt: {} } };
    }
    case "settings_set": {
      staffOnly();
      const e = p.escrow || {};
      if (e?.usdt?.TRC20 && !TRON_RE.test(e.usdt.TRC20)) fail("bad_wallet");
      if (e?.usdt?.ERC20 && !ETH_RE.test(e.usdt.ERC20)) fail("bad_wallet");
      await sb.from("settings").upsert({ key: "pf_escrow", value: e, updated_at: new Date().toISOString() });
      return { ok: true };
    }
    case "users_kyc_queue": {
      staffOnly();
      const { data } = await sb.from("pf_files").select("id, user_id, kind, status, original_name, uploaded_at, deal_id").eq("status", "pending").is("deleted_at", null).order("uploaded_at");
      const uids = [...new Set((data || []).map((f) => f.user_id))];
      const { data: us } = uids.length ? await sb.from("users").select("id, username, first_name, full_name").in("id", uids) : { data: [] };
      return { files: (data || []).map((f) => ({ ...f, user: (us || []).find((u) => u.id === f.user_id) })) };
    }
  }
  fail("unknown_action");
}

async function applyReceipt(sb: DB, b: Bundle, leg: Row, amount: number, ref: string, actor: string | null) {
  const expected = Number(leg.expected_amount);
  const tol = leg.asset === "usdt" ? 0.01 : 0.01;
  const escrow = b.deal.mode === "escrow";
  const short = amount + tol < expected;
  const status = short ? "received" : escrow ? "locked" : "settled";
  await sb.from("pf_legs").update({ status, received_amount: amount, deposit_ref: ref || leg.deposit_ref, deposit_at: new Date().toISOString(), ...(status === "settled" ? { settled_at: new Date().toISOString() } : {}) }).eq("id", leg.id);
  leg.status = status;
  await event(sb, b.deal.id, actor, "leg_received", { payer: leg.payer_role, asset: leg.asset, amount, currency: leg.currency, ref });
  if (short && b.deal.status !== "dispute") {
    await sb.from("pf_deals").update({ status: "dispute" }).eq("id", b.deal.id);
    await event(sb, b.deal.id, null, "status", { from: b.deal.status, to: "dispute", reason: "amount_mismatch", expected, amount });
    b.deal.status = "dispute";
  } else if (!short && b.deal.status === "dispute" && b.legs.every((l) => l.id === leg.id || l.status !== "received")) {
    // доплата поступила - расхождение снято
    await sb.from("pf_deals").update({ status: "funding" }).eq("id", b.deal.id);
    await event(sb, b.deal.id, null, "status", { from: "dispute", to: "funding" });
    b.deal.status = "funding";
  }
  await notifyDeal(sb, b, `Сделка PMC-${b.deal.number}: поступило ${amount} ${leg.currency}${short ? " (меньше ожидаемого " + expected + ")" : ""}`);
}

// Автоматическая проверка USDT TRC-20 по блокчейну
async function autoCheckUsdt(sb: DB, b: Bundle, txHash?: string): Promise<boolean> {
  if (!["funding", "dispute"].includes(b.deal.status)) return false;
  let found = false;
  for (const leg of b.legs) {
    if (leg.asset !== "usdt" || leg.network !== "TRC20" || !["waiting", "sent"].includes(leg.status)) continue;
    const addr = leg.pay_to?.address;
    if (!addr || !TRON_RE.test(addr)) continue;
    const txs = await trc20Incoming(addr);
    const since = new Date(leg.created_at).getTime() - 3600_000;
    const { data: used } = await sb.from("pf_legs").select("deposit_ref").not("deposit_ref", "is", null);
    const usedSet = new Set((used || []).map((u) => u.deposit_ref));
    const hash = txHash || (leg.deposit_ref && /^[0-9a-f]{64}$/i.test(leg.deposit_ref) ? leg.deposit_ref : undefined);
    const match = txs.find((t) => {
      if (new Date(t.at).getTime() < since) return false;
      if (hash) return t.hash === hash;
      if (usedSet.has(t.hash)) return false;
      // эскроу: уникальная сумма; прямая: точная сумма на кошелёк получателя
      return Math.abs(t.amount - Number(leg.expected_amount)) < 0.0000005;
    });
    if (match && !(usedSet.has(match.hash) && match.hash !== leg.deposit_ref)) {
      await applyReceipt(sb, b, leg, match.amount, match.hash, null);
      found = true;
    }
  }
  return found;
}

// Удаление KYC-файлов после срока хранения
async function purgeKyc(sb: DB) {
  const { data: deals } = await sb.from("pf_deals").select("id, closed_at, kyc_retention_days").in("status", FINAL).not("closed_at", "is", null);
  for (const d of deals || []) {
    if (Date.now() - new Date(d.closed_at).getTime() < d.kyc_retention_days * 86400_000) continue;
    const { data: files } = await sb.from("pf_files").select("id, storage_path").eq("deal_id", d.id).is("deleted_at", null);
    if (!files?.length) continue;
    await sb.storage.from("pf-kyc").remove(files.map((f) => f.storage_path));
    await sb.from("pf_files").update({ deleted_at: new Date().toISOString(), storage_path: null }).in("id", files.map((f) => f.id));
    await event(sb, d.id, null, "kyc_purged", { files: files.length }, "staff");
    log("kyc purged", { deal: d.id, files: files.length });
  }
}

// ======================= Точка входа =======================
Deno.serve(async (req) => {
  const cors = corsFor(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body: Row;
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const action = String(body.action || "");
  const sb = db();
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  try {
    await loadAppUrl(sb);
    if (action === "config") return json({ bot: BOT_USERNAME, app_url: APP_URL });
    if (action === "login_widget" || action === "login_initdata" || action === "login_test") {
      await rate(sb, "login:" + ip, 30, 60);
      let t: Row | null = null;
      if (action === "login_widget") t = await verifyWidget(body.data || {});
      else if (action === "login_initdata") t = await verifyInitData(String(body.initData || ""));
      else {
        // Только для автотестов: работает, пока задан секрет PF_TEST_SECRET
        if (!TEST_SECRET || body.secret !== TEST_SECRET) return json({ error: "forbidden" }, 403);
        t = { id: -Math.abs(Number(body.tg_id) || 1), username: body.username || null, first_name: body.first_name || "Test" };
      }
      if (!t) return json({ error: "bad_login" }, 401);
      const user = await upsertUser(sb, t);
      const s = await newSession(sb, user);
      log("login", { via: action, user: user.id });
      return json({ ...s, user_id: user.id });
    }
    const c = await auth(req, sb);
    log("action", { action, user: c.user.id });
    const out = await handle(action, body, c);
    return json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof HttpError) {
      log("fail", { action, code: e.message });
      return json({ error: e.message }, e.status);
    }
    log("ERROR", { action, message: String((e as Error)?.message || e), detail: (e as Row)?.details });
    return json({ error: "server_error" }, 500);
  }
});
