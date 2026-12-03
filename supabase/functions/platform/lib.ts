// PayMasterCode Platform - общие функции
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";

export type DB = SupabaseClient;
export type Row = Record<string, any>;

const ORIGINS = (Deno.env.get("PF_ALLOWED_ORIGINS") || "").split(",").map((s) => s.trim()).filter(Boolean);
const ORIGIN_RE = /^https:\/\/paymastercode[a-z0-9-]*\.vercel\.app$/;

export function corsFor(req: Request): Record<string, string> {
  const o = req.headers.get("origin") || "";
  const ok = ORIGINS.includes(o) || ORIGIN_RE.test(o) || o.startsWith("http://localhost:");
  return {
    "Access-Control-Allow-Origin": ok ? o : (ORIGINS[0] || "https://paymastercode-platform.vercel.app"),
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
  }
}
export const fail = (code: string, status = 400): never => {
  throw new HttpError(status, code);
};

export function log(step: string, data?: unknown) {
  console.log(`[platform] ${step}${data === undefined ? "" : " " + JSON.stringify(data)}`);
}

export function db(): DB {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

const enc = new TextEncoder();
export const toHex = (buf: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256Hex = async (s: string | Uint8Array) =>
  toHex(await crypto.subtle.digest("SHA-256", (typeof s === "string" ? enc.encode(s) : s) as BufferSource));

async function hmac(key: Uint8Array, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}

export function randomToken(bytes = 24): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return toHex(a);
}

export function randomCode(): string {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return String(a[0] % 1000000).padStart(6, "0");
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function botToken(): string {
  const t = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!t) fail("bot_token_missing", 500);
  return t!;
}

export async function tg(method: string, body: unknown) {
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken()}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.ok) log("tg failed", { method, data });
    return data;
  } catch (e) {
    log("tg error", String(e));
    return { ok: false };
  }
}

// Проверка данных Telegram Login Widget (веб)
export async function verifyWidget(d: Row) {
  if (!d?.hash || !d?.id || !d?.auth_date) return null;
  const check = Object.keys(d).filter((k) => k !== "hash" && d[k] !== undefined && d[k] !== null).sort()
    .map((k) => `${k}=${d[k]}`).join("\n");
  const secret = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(botToken())));
  const calc = toHex(await hmac(secret, check));
  if (!safeEqual(calc, String(d.hash))) return null;
  if (Date.now() / 1000 - Number(d.auth_date) > 86400) return null;
  return { id: Number(d.id), username: d.username, first_name: d.first_name, last_name: d.last_name };
}

// Проверка initData (внутри Telegram Mini App)
export async function verifyInitData(initData: string) {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const check = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(enc.encode("WebAppData"), botToken());
  const calc = toHex(await hmac(secret, check));
  if (!safeEqual(calc, hash)) return null;
  if (Date.now() / 1000 - Number(params.get("auth_date")) > 86400) return null;
  const user = JSON.parse(params.get("user") || "null");
  if (!user?.id) return null;
  return { id: Number(user.id), username: user.username, first_name: user.first_name, last_name: user.last_name, language_code: user.language_code };
}

// ---------- Шифрование файлов (AES-256-GCM, ключ только в секретах сервера) ----------
// Ключи: "k1" - отдельный секрет PF_FILE_KEY (32 байта base64), "d1" - производный от секрета сервера (до установки PF_FILE_KEY).
// Идентификатор ключа хранится вместе с iv ("k1:...", "d1:..."), поэтому старые файлы читаются и после смены ключа.
const keys: Record<string, CryptoKey> = {};
async function keyById(id: string): Promise<CryptoKey> {
  if (keys[id]) return keys[id];
  let bytes: Uint8Array;
  if (id === "k1") {
    const raw = Deno.env.get("PF_FILE_KEY");
    if (!raw) fail("file_key_missing", 500);
    bytes = Uint8Array.from(atob(raw!), (c) => c.charCodeAt(0));
    if (bytes.length !== 32) fail("file_key_bad", 500);
  } else if (id === "d1") {
    const base = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!base) fail("file_key_missing", 500);
    bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode("pmc-platform-file-key-v1:" + base)));
  } else {
    return fail("file_key_unknown", 500);
  }
  keys[id] = await crypto.subtle.importKey("raw", bytes as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
  return keys[id];
}
const currentKeyId = () => (Deno.env.get("PF_FILE_KEY") ? "k1" : "d1");
const key = () => keyById(currentKeyId());
export const b64 = (u: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function encrypt(data: Uint8Array) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, await key(), data as BufferSource));
  return { iv: currentKeyId() + ":" + b64(iv), ct };
}
export async function decrypt(ct: Uint8Array, ivWithKey: string) {
  const [kid, iv] = ivWithKey.includes(":") ? ivWithKey.split(":") : ["d1", ivWithKey];
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) as BufferSource }, await keyById(kid), ct as BufferSource));
}

export function sniffMime(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  return null;
}

// ---------- Деньги ----------
export const r2 = (n: number) => Math.round(n * 100) / 100;
export const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
export const roundFor = (asset: string) => (asset === "usdt" ? r6 : r2);

// ---------- TronGrid: проверка USDT TRC-20 ----------
export const USDT_TRC20 = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
export const TRON_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
export const ETH_RE = /^0x[0-9a-fA-F]{40}$/;

export async function trc20Incoming(address: string, limit = 50): Promise<Row[]> {
  const url = `https://api.trongrid.io/v1/accounts/${address}/transactions/trc20?only_to=true&limit=${limit}&contract_address=${USDT_TRC20}`;
  const headers: Record<string, string> = {};
  const k = Deno.env.get("TRONGRID_API_KEY");
  if (k) headers["TRON-PRO-API-KEY"] = k;
  try {
    const res = await fetch(url, { headers });
    const data = await res.json();
    return (data?.data || []).map((t: Row) => ({
      hash: t.transaction_id,
      from: t.from,
      to: t.to,
      amount: Number(t.value) / 10 ** Number(t.token_info?.decimals ?? 6),
      at: new Date(t.block_timestamp).toISOString(),
    }));
  } catch (e) {
    log("trongrid error", String(e));
    return [];
  }
}

export async function trc20Outgoing(address: string, limit = 50): Promise<Row[]> {
  const url = `https://api.trongrid.io/v1/accounts/${address}/transactions/trc20?only_from=true&limit=${limit}&contract_address=${USDT_TRC20}`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    return (data?.data || []).map((t: Row) => ({
      hash: t.transaction_id, from: t.from, to: t.to,
      amount: Number(t.value) / 10 ** Number(t.token_info?.decimals ?? 6),
    }));
  } catch {
    return [];
  }
}
