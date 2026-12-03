// PayMasterCode Platform - обращение к серверу
const API = import.meta.env.VITE_API_URL || "https://uozgyvdaaximztbrtgmp.supabase.co/functions/v1/platform";
const KEY = "pmc_session";

export const tgApp = () => window.Telegram?.WebApp;
export const inTelegram = () => !!tgApp()?.initData;

function loadToken() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && new Date(s.expires_at) > new Date()) return s.token;
  } catch { /* хранилище недоступно */ }
  return null;
}
// ВРЕМЕННО для проверки интерфейса: #t=<token>. Удалить после теста.
if (location.hash.startsWith("#t=")) {
  try { localStorage.setItem(KEY, JSON.stringify({ token: location.hash.slice(3), expires_at: new Date(Date.now() + 3600e3).toISOString() })); } catch { /* ignore */ }
  history.replaceState(null, "", location.pathname + location.search);
}
let token = loadToken();

function saveToken(s) {
  token = s.token;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
export function logout() {
  token = null;
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
export const hasToken = () => !!token;

export async function call(action, params = {}) {
  console.log("[api]", action, params.id || params.deal_id || "");
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action, ...params }),
  });
  const data = await res.json().catch(() => ({}));
  console.log("[api]", action, "->", res.status, data.error || "ok");
  if (!res.ok) {
    if (res.status === 401 && !action.startsWith("login")) logout();
    const e = new Error(data.error || `http_${res.status}`);
    e.status = res.status;
    throw e;
  }
  return data;
}

export async function loginWidget(data) {
  const s = await call("login_widget", { data });
  saveToken(s);
  return s;
}
export async function loginInitData() {
  const s = await call("login_initdata", { initData: tgApp().initData });
  saveToken(s);
  return s;
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export const ERR = {
  otp_wrong: "Неверный код", otp_expired: "Код устарел, запросите новый", otp_attempts: "Слишком много попыток, запросите новый код",
  otp_required: "Введите код", otp_not_delivered: "Не удалось отправить код в Telegram. Откройте бота и нажмите Start",
  bad_wallet: "Неверный адрес кошелька", bad_amount: "Неверная сумма", bad_type: "Допустимы только PDF, JPG, PNG",
  bad_size: "Файл слишком большой (макс. 10 МБ)", forbidden: "Нет доступа", too_many_requests: "Слишком часто, подождите минуту",
  invite_not_found: "Приглашение не найдено", invite_used: "Приглашение уже использовано", already_participant: "Вы уже участник этой сделки",
  contract_locked: "Контракт уже подписывается, изменения невозможны", mode_and_provider_required: "Выберите режим и провайдера",
  bad_code: "Неверный код", owner_exists: "Владелец уже назначен", session_expired: "Сессия истекла, войдите снова",
  bad_status: "Действие недоступно на этом этапе", not_signer: "Вы не подписываете этот документ", ref_required: "Укажите номер платежа или хэш",
  user_not_found: "Пользователь не найден", bad_login: "Не удалось войти", name_required: "Укажите название",
  too_late: "Сделка уже идёт, условия меняются через комиссии", not_required: "Ваше подтверждение не требуется",
  only_agents: "Удалить можно только агента", server_error: "Ошибка сервера, попробуйте ещё раз",
};
export const errText = (e) => ERR[e?.message] || e?.message || "Ошибка";
