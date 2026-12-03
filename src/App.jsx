import React, { useCallback, useEffect, useRef, useState } from "react";
import { call, errText, fileToBase64, hasToken, inTelegram, loginInitData, loginWidget, logout, tgApp } from "./api.js";
import { Badge, Btn, Brand, Card, Copy, Err, Field, fmt, KIND, FILE_STATUS, MODE, OP, Page, Row, Segmented, Select } from "./ui.jsx";
import { DealRoom } from "./deal.jsx";
import { Admin } from "./admin.jsx";

const params = new URLSearchParams(location.search);
const launch = {
  join: params.get("join") || (tgApp()?.initDataUnsafe?.start_param?.startsWith("j_") ? tgApp().initDataUnsafe.start_param.slice(2) : null),
  provider: params.get("provider"),
  deal: params.get("deal"),
};

function clearUrl() {
  if (location.search) history.replaceState(null, "", location.pathname);
}

// ---------------- Вход ----------------
function Login({ onDone }) {
  const box = useRef(null);
  const [err, setErr] = useState(null);
  const [bot, setBot] = useState(null);
  useEffect(() => {
    call("config").then((c) => setBot(c.bot)).catch(setErr);
    window.onTelegramAuth = async (u) => {
      try { await loginWidget(u); onDone(); } catch (e) { setErr(e); }
    };
  }, [onDone]);
  useEffect(() => {
    if (!bot || !box.current) return;
    box.current.innerHTML = "";
    const s = document.createElement("script");
    s.src = "https://telegram.org/js/telegram-widget.js?22";
    s.async = true;
    s.setAttribute("data-telegram-login", bot);
    s.setAttribute("data-size", "large");
    s.setAttribute("data-radius", "12");
    s.setAttribute("data-request-access", "write");
    s.setAttribute("data-onauth", "onTelegramAuth(user)");
    box.current.appendChild(s);
  }, [bot]);
  return (
    <Page>
      <div className="center">
        <Brand />
        <p className="lead">Платформа сделок: эскроу и прямая купля-продажа фиат и USDT</p>
        <Card>
          <p className="muted">Вход через Telegram. Коды подтверждения подписей приходят от бота PayMasterCode.</p>
          <div ref={box} className="tg-login" />
          {bot && <p className="muted small">Не появилась кнопка? Откройте <a href={`https://t.me/${bot}`} target="_blank" rel="noreferrer">@{bot}</a>.</p>}
          <Err e={err} />
        </Card>
      </div>
    </Page>
  );
}

// ---------------- Регистрация ----------------
function Onboarding({ me, onDone }) {
  const [f, setF] = useState({
    full_name: me.user.full_name || me.user.first_name || "", country: me.user.country || "", phone: me.user.phone || "",
    account_role: me.user.account_role || "client", entity: me.profile.entity || "personal",
    company_name: me.profile.company_name || "", company_reg: me.profile.company_reg || "", company_country: me.profile.company_country || "",
  });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true); setErr(null);
    try { await call("profile_update", { ...f, consent: true }); onDone(); } catch (e) { setErr(e); }
    setBusy(false);
  };
  return (
    <Page>
      <Brand small />
      <Card title="Регистрация">
        <Segmented value={f.account_role} onChange={set("account_role")} options={[["client", "Я клиент"], ["agent", "Я агент"]]} />
        <Field label="Имя и фамилия (как в паспорте)" value={f.full_name} onChange={set("full_name")} />
        <Field label="Страна" value={f.country} onChange={set("country")} />
        <Field label="Телефон" value={f.phone} onChange={set("phone")} inputMode="tel" placeholder="+33..." />
        <Segmented value={f.entity} onChange={set("entity")} options={[["personal", "Физлицо"], ["company", "Компания"]]} />
        {f.entity === "company" && (
          <>
            <Field label="Название компании" value={f.company_name} onChange={set("company_name")} />
            <Field label="Регистрационный номер" value={f.company_reg} onChange={set("company_reg")} />
            <Field label="Страна регистрации" value={f.company_country} onChange={set("company_country")} />
          </>
        )}
        <label className="check">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>Согласен на обработку персональных данных для проверки KYC и исполнения сделок (GDPR). Документы хранятся в зашифрованном виде и удаляются после сделки.</span>
        </label>
        <Err e={err} />
        <Btn onClick={save} busy={busy} disabled={!agree || !f.full_name || !f.country}>Продолжить</Btn>
      </Card>
    </Page>
  );
}

// ---------------- Новый запрос ----------------
export function DealForm({ initial, onSubmit, submitLabel, staff }) {
  const [f, setF] = useState(initial || { operation: "fiat_to_usdt", currency_send: "EUR", currency_receive: "EUR", network: "TRC20", client_bank: {} });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const setBank = (k) => (v) => setF((x) => ({ ...x, client_bank: { ...(x.client_bank || {}), [k]: v } }));
  const op = f.operation;
  const go = async () => {
    setBusy(true); setErr(null);
    try { await onSubmit(f); } catch (e) { setErr(e); setBusy(false); }
  };
  return (
    <>
      <Select label="Операция" value={op} onChange={set("operation")} options={Object.entries(OP)} />
      <div className="grid2">
        <Field label={op === "usdt_to_fiat" ? "Отдаю USDT" : "Отдаю (сумма)"} value={f.amount_send} onChange={set("amount_send")} inputMode="decimal" />
        {op !== "usdt_to_fiat" ? <Field label="Валюта" value={f.currency_send} onChange={set("currency_send")} placeholder="EUR" /> : <Field label="Валюта" value="USDT" onChange={() => {}} />}
      </div>
      <div className="grid2">
        <Field label={op === "fiat_to_usdt" ? "Получаю USDT" : "Получаю (сумма)"} value={f.amount_receive} onChange={set("amount_receive")} inputMode="decimal"
          hint={staff ? null : "Можно оставить пустым, сумму согласует PayMaster"} />
        {op !== "fiat_to_usdt" ? <Field label="Валюта" value={f.currency_receive} onChange={set("currency_receive")} placeholder="USD" /> : <Field label="Валюта" value="USDT" onChange={() => {}} />}
      </div>
      {op !== "fiat_transfer" && <Segmented value={f.network} onChange={set("network")} options={[["TRC20", "USDT TRC-20"], ["ERC20", "USDT ERC-20"]]} />}
      {op === "fiat_to_usdt" && <Field label="Мой USDT-кошелёк для получения" value={f.client_wallet} onChange={set("client_wallet")} placeholder={f.network === "ERC20" ? "0x..." : "T..."} />}
      {op !== "fiat_to_usdt" && (
        <>
          <h4>Банк получателя</h4>
          <Field label="Владелец счёта" value={f.client_bank?.holder} onChange={setBank("holder")} />
          <Field label="Банк" value={f.client_bank?.bank} onChange={setBank("bank")} />
          <div className="grid2">
            <Field label="IBAN / счёт" value={f.client_bank?.iban} onChange={setBank("iban")} />
            <Field label="BIC / SWIFT" value={f.client_bank?.bic} onChange={setBank("bic")} />
          </div>
        </>
      )}
      <Field label="Детали запроса" value={f.details} onChange={set("details")} textarea placeholder="Сроки, банки, особые условия" />
      <Err e={err} />
      <Btn onClick={go} busy={busy} disabled={!f.amount_send}>{submitLabel}</Btn>
    </>
  );
}

function NewRequest({ me, onCreated, onBack }) {
  const [asAgent, setAsAgent] = useState(me.user.account_role === "agent" ? "agent" : "client");
  const [created, setCreated] = useState(null);
  if (created) {
    return (
      <Page>
        <Brand small />
        <Card title={`Запрос PMC-${created.number} отправлен`} accent>
          <p>PayMaster рассмотрит запрос, выберет режим сделки и провайдера. Уведомление придёт в Telegram.</p>
          {created.client_invite_link && (
            <>
              <p className="muted">Отправьте клиенту ссылку-приглашение в кабинет сделки:</p>
              <Copy text={created.client_invite_link} />
            </>
          )}
          <Btn onClick={() => onCreated(created.id)}>Открыть сделку</Btn>
        </Card>
      </Page>
    );
  }
  return (
    <Page>
      <button className="back" onClick={onBack}>Назад</button>
      <Card title="Новый запрос">
        {me.user.account_role === "agent" && (
          <Segmented value={asAgent} onChange={setAsAgent} options={[["agent", "Для своего клиента"], ["client", "Для себя"]]} />
        )}
        {me.staff
          ? <DealForm staff submitLabel="Создать кабинет сделки" onSubmit={async (f) => onCreated((await call("deal_create", f)).id)} />
          : <DealForm submitLabel="Отправить запрос" onSubmit={async (f) => setCreated(await call("request_create", { ...f, as: asAgent }))} />}
      </Card>
    </Page>
  );
}

// ---------------- Профиль ----------------
function Profile({ me, reload, onBack }) {
  const [p, setP] = useState({ payout_method: me.profile.payout_method || "usdt", payout_details: me.profile.payout_details || {} });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [ok, setOk] = useState(false);
  const [code, setCode] = useState("");
  const setD = (k) => (v) => setP((x) => ({ ...x, payout_details: { ...x.payout_details, [k]: v } }));
  const save = async () => {
    setBusy(true); setErr(null); setOk(false);
    try { await call("profile_update", p); setOk(true); reload(); } catch (e) { setErr(e); }
    setBusy(false);
  };
  const upload = async (kind, file) => {
    if (!file) return;
    setErr(null);
    try { await call("file_upload", { kind, name: file.name, data: await fileToBase64(file) }); reload(); } catch (e) { setErr(e); }
  };
  const company = me.profile.entity === "company";
  const kinds = company ? ["cis", "director_passport"] : ["passport"];
  return (
    <Page>
      <button className="back" onClick={onBack}>Назад</button>
      <Card title="Профиль">
        <Row k="Имя" v={me.user.full_name || me.user.first_name} />
        <Row k="Telegram" v={me.user.username ? "@" + me.user.username : me.user.telegram_id} />
        <Row k="Роль" v={me.staff ? "PayMaster" : me.providers.length ? "Провайдер" : me.user.account_role === "agent" ? "Агент" : "Клиент"} />
        {company && <Row k="Компания" v={me.profile.company_name} />}
      </Card>
      <Card title="Мои документы KYC">
        <p className="muted">Один раз для всех сделок. Файлы шифруются до записи в хранилище.</p>
        {kinds.map((k) => (
          <div key={k} className="upl">
            <span>{KIND[k]}</span>
            <label className="btn ghost small">Загрузить<input type="file" accept="application/pdf,image/jpeg,image/png" hidden onChange={(e) => upload(k, e.target.files[0])} /></label>
          </div>
        ))}
        {me.files.filter((f) => !f.deal_id).map((f) => (
          <div key={f.id} className="file">
            <span>{KIND[f.kind]}</span>
            <Badge tone={f.status}>{FILE_STATUS[f.status]}</Badge>
            {f.review_comment && <small className="muted">{f.review_comment}</small>}
          </div>
        ))}
      </Card>
      <Card title="Получение вознаграждения">
        <Segmented value={p.payout_method} onChange={(v) => setP((x) => ({ ...x, payout_method: v }))} options={[["usdt", "USDT"], ["bank", "Банковский счёт"]]} />
        {p.payout_method === "usdt" ? (
          <>
            <Segmented value={p.payout_details.network || "TRC20"} onChange={setD("network")} options={[["TRC20", "TRC-20"], ["ERC20", "ERC-20"]]} />
            <Field label="Адрес кошелька" value={p.payout_details.address} onChange={setD("address")} />
          </>
        ) : (
          <>
            <Field label="Владелец счёта" value={p.payout_details.holder} onChange={setD("holder")} />
            <Field label="Банк" value={p.payout_details.bank} onChange={setD("bank")} />
            <Field label="IBAN" value={p.payout_details.iban} onChange={setD("iban")} />
            <Field label="BIC / SWIFT" value={p.payout_details.bic} onChange={setD("bic")} />
          </>
        )}
        <Err e={err} />
        {ok && <p className="ok">Сохранено</p>}
        <Btn onClick={save} busy={busy}>Сохранить</Btn>
      </Card>
      {!me.owner_exists && !me.staff && (
        <Card title="Код владельца PayMaster">
          <Field label="Код" value={code} onChange={setCode} />
          <Btn kind="ghost" onClick={async () => { try { await call("claim_owner", { code }); reload(); } catch (e) { setErr(e); } }}>Активировать</Btn>
        </Card>
      )}
      <Btn kind="ghost" onClick={() => { logout(); location.reload(); }}>Выйти</Btn>
    </Page>
  );
}

// ---------------- Список сделок ----------------
function DealList({ deals, open }) {
  if (!deals) return <p className="muted">Загрузка...</p>;
  if (!deals.length) return <p className="muted">Сделок пока нет.</p>;
  return (
    <div className="list">
      {deals.map((d) => (
        <button key={d.id} className="deal-item" onClick={() => open(d.id)}>
          <div>
            <b>PMC-{d.number}</b> <span className="muted">{OP[d.operation]}</span>
            <div className="muted small">{d.mode ? MODE[d.mode] : "режим не выбран"}</div>
          </div>
          <div className="right">
            <div>{fmt(d.amount_send, d.currency_send)}</div>
            <Badge tone={d.status}>{d.status_text}</Badge>
          </div>
        </button>
      ))}
    </div>
  );
}

// ---------------- Приложение ----------------
export default function App() {
  const [stage, setStage] = useState("boot");
  const [me, setMe] = useState(null);
  const [view, setView] = useState({ name: "home" });
  const [deals, setDeals] = useState(null);
  const [err, setErr] = useState(null);
  const [notice, setNotice] = useState(null);

  const loadMe = useCallback(async () => {
    const m = await call("me");
    setMe(m);
    return m;
  }, []);
  const loadDeals = useCallback(async () => {
    try { setDeals((await call("deals_list")).deals); } catch (e) { setErr(e); }
  }, []);

  const start = useCallback(async () => {
    setErr(null);
    try {
      if (!hasToken()) {
        if (inTelegram()) await loginInitData();
        else return setStage("login");
      }
      const m = await loadMe();
      if (launch.provider) {
        const r = await call("provider_join", { token: launch.provider });
        setNotice(`Вы подключены как сотрудник провайдера ${r.provider.name}`);
        launch.provider = null;
        await loadMe();
      }
      const needs = !m.staff && !m.providers.length && (!m.user.full_name || !m.user.country || !m.user.account_role);
      if (needs) return setStage("onboarding");
      if (launch.join) {
        try {
          const r = await call("join", { token: launch.join });
          setView({ name: "deal", id: r.deal_id });
        } catch (e) {
          if (e.message === "already_participant" || e.message === "invite_used") setNotice(errText(e));
          else setErr(e);
        }
        launch.join = null;
      } else if (launch.deal) {
        setView({ name: "deal", id: launch.deal });
        launch.deal = null;
      }
      clearUrl();
      setStage("app");
    } catch (e) {
      if (e.status === 401) return setStage("login");
      setErr(e);
      setStage("error");
    }
  }, [loadMe]);

  useEffect(() => {
    tgApp()?.ready?.();
    tgApp()?.expand?.();
    start();
  }, [start]);
  useEffect(() => {
    if (stage === "app" && view.name === "home") loadDeals();
  }, [stage, view, loadDeals]);

  if (stage === "boot") return <Page><div className="center"><Brand /><p className="muted">Загрузка...</p></div></Page>;
  if (stage === "login") return <Login onDone={start} />;
  if (stage === "error") return <Page><div className="center"><Brand /><Err e={err} /><Btn onClick={start}>Повторить</Btn></div></Page>;
  if (stage === "onboarding") return <Onboarding me={me} onDone={start} />;

  const isStaff = !!me.staff;
  const isProvider = me.providers.length > 0;

  if (view.name === "deal") return <DealRoom id={view.id} me={me} onBack={() => setView({ name: "home" })} />;
  if (view.name === "new") return <NewRequest me={me} onBack={() => setView({ name: "home" })} onCreated={(id) => setView({ name: "deal", id })} />;
  if (view.name === "profile") return <Profile me={me} reload={loadMe} onBack={() => setView({ name: "home" })} />;
  if (view.name === "admin") return <Admin me={me} onBack={() => setView({ name: "home" })} openDeal={(id) => setView({ name: "deal", id })} />;

  return (
    <Page>
      <header className="top">
        <Brand small />
        <button className="avatar" onClick={() => setView({ name: "profile" })}>{(me.user.full_name || me.user.first_name || "?").slice(0, 1)}</button>
      </header>
      {notice && <div className="notice" onClick={() => setNotice(null)}>{notice}</div>}
      <Err e={err} />
      <div className="actions">
        {!isProvider && <Btn onClick={() => setView({ name: "new" })}>{isStaff ? "Новая сделка" : "Новый запрос"}</Btn>}
        {isStaff && <Btn kind="ghost" onClick={() => setView({ name: "admin" })}>Управление</Btn>}
      </div>
      <Card title={isStaff ? "Все сделки" : isProvider ? `Сделки провайдера ${me.providers.map((p) => p.name).join(", ")}` : "Мои сделки"} right={<Btn small kind="ghost" onClick={loadDeals}>Обновить</Btn>}>
        <DealList deals={deals} open={(id) => setView({ name: "deal", id })} />
      </Card>
    </Page>
  );
}
