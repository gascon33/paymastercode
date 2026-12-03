import React, { useEffect, useState } from "react";
import { call, errText } from "./api.js";

export const OP = {
  fiat_transfer: "Перевод фиат из банка в банк",
  fiat_to_usdt: "Фиат -> USDT",
  usdt_to_fiat: "USDT -> фиат",
};
export const MODE = { escrow: "Эскроу", direct: "Прямая купля-продажа" };
export const KIND = {
  passport: "Паспорт", cis: "CIS / выписка из реестра компании", director_passport: "Паспорт директора",
  bank_statement: "Выписка из банка", pof: "Proof of funds", contract_upload: "Документ к контракту", other: "Другое", payout: "Реквизиты для вознаграждения",
};
export const FILE_STATUS = { pending: "на проверке", approved: "одобрен", rejected: "отклонён" };
export const LEG_STATUS = {
  waiting: "ожидание", sent: "отправлено", received: "поступило частично", locked: "поступило, заблокировано",
  released: "выплачивается", settled: "завершено", refunded: "возвращено",
};
export const STEPS = [
  ["invited", "Участники"], ["nda", "NDA"], ["kyc", "KYC"], ["contract", "Контракт"], ["funding", "Оплата"], ["exchange", "Обмен"], ["completed", "Готово"],
];

export const fmt = (n, cur) =>
  n == null ? "-" : `${Number(n).toLocaleString("ru-RU", { maximumFractionDigits: cur === "USDT" ? 6 : 2 })} ${cur || ""}`.trim();
export const dt = (s) => (s ? new Date(s).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "");

export function Page({ children, wide }) {
  return <div className={"page" + (wide ? " wide" : "")}>{children}</div>;
}

export function Brand({ small }) {
  return (
    <div className={"brand" + (small ? " small" : "")}>
      <span className="brand-name">PayMaster<b>Code</b></span>
      <span className="brand-line" />
    </div>
  );
}

export function Card({ title, children, right, accent }) {
  return (
    <section className={"card" + (accent ? " accent" : "")}>
      {(title || right) && (
        <div className="card-head">
          {title && <h3>{title}</h3>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Btn({ children, onClick, kind = "primary", disabled, busy, small, type = "button" }) {
  return (
    <button type={type} className={`btn ${kind}${small ? " small" : ""}`} onClick={onClick} disabled={disabled || busy}>
      {busy ? "..." : children}
    </button>
  );
}

export function Field({ label, value, onChange, type = "text", placeholder, hint, textarea, inputMode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {textarea ? (
        <textarea value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} rows={3} />
      ) : (
        <input type={type} value={value ?? ""} placeholder={placeholder} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Select({ label, value, onChange, options }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </label>
  );
}

export function Segmented({ value, onChange, options }) {
  return (
    <div className="seg">
      {options.map(([v, t]) => (
        <button key={v} type="button" className={value === v ? "on" : ""} onClick={() => onChange(v)}>{t}</button>
      ))}
    </div>
  );
}

export function Row({ k, v }) {
  return (
    <div className="kv">
      <span>{k}</span>
      <b>{v}</b>
    </div>
  );
}

export function Badge({ children, tone }) {
  return <span className={"badge " + (tone || "")}>{children}</span>;
}

export function Err({ e }) {
  if (!e) return null;
  return <div className="err">{typeof e === "string" ? e : errText(e)}</div>;
}

export function Copy({ text, label = "Копировать" }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="copy">
      <code>{text}</code>
      <Btn small kind="ghost" onClick={() => { navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }}>
        {ok ? "Скопировано" : label}
      </Btn>
    </div>
  );
}

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const h = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="card-head">
          <h3>{title}</h3>
          <button className="x" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Подтверждение действия кодом из Telegram
export function OtpModal({ title, text, purpose, onConfirm, onClose }) {
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const send = async () => {
    setBusy(true); setErr(null);
    try { await call("otp_send", { purpose }); setSent(true); } catch (e) { setErr(e); }
    setBusy(false);
  };
  useEffect(() => { send(); }, []); // eslint-disable-line
  const go = async () => {
    setBusy(true); setErr(null);
    try { await onConfirm(code.trim()); onClose(true); } catch (e) { setErr(e); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={() => onClose(false)}>
      {text && <p className="muted">{text}</p>}
      <p className="muted">{sent ? "Код отправлен вам в Telegram (бот PayMasterCode)." : "Отправляем код..."}</p>
      <Field label="Код из Telegram" value={code} onChange={setCode} inputMode="numeric" placeholder="000000" />
      <Err e={err} />
      <div className="actions">
        <Btn onClick={go} busy={busy} disabled={code.trim().length !== 6}>Подтвердить</Btn>
        <Btn kind="ghost" onClick={send} disabled={busy}>Отправить код ещё раз</Btn>
      </div>
    </Modal>
  );
}

export function Steps({ status }) {
  const order = STEPS.map((s) => s[0]);
  const map = { request: -1, draft: -1, releasing: 5, dispute: 4 };
  const idx = status in map ? map[status] : order.indexOf(status);
  return (
    <div className="steps">
      {STEPS.map(([k, t], i) => (
        <div key={k} className={"step" + (i < idx ? " done" : i === idx ? " now" : "")}>
          <span className="dot" />
          <small>{t}</small>
        </div>
      ))}
    </div>
  );
}

export function Pay({ to }) {
  if (!to) return null;
  if (to.kind === "usdt") {
    return (
      <div className="payto">
        <Row k="Сеть" v={to.network || "-"} />
        {to.holder && <Row k="Получатель" v={to.holder} />}
        {to.address ? <Copy text={to.address} /> : <p className="warn">Адрес ещё не указан PayMaster</p>}
      </div>
    );
  }
  const has = to.iban || to.account;
  return (
    <div className="payto">
      {to.holder && <Row k="Получатель" v={to.holder} />}
      {to.bank && <Row k="Банк" v={to.bank} />}
      {to.iban && <Copy text={to.iban} label="IBAN" />}
      {to.bic && <Row k="BIC / SWIFT" v={to.bic} />}
      {to.account && <Row k="Счёт" v={to.account} />}
      {!has && <p className="warn">Реквизиты ещё не указаны</p>}
    </div>
  );
}
