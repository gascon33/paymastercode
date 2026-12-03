import React, { useEffect, useState } from "react";
import { call } from "./api.js";
import { Badge, Btn, Card, Copy, dt, Err, Field, KIND, Page, Segmented } from "./ui.jsx";

const CURS = ["EUR", "GBP", "USD", "CHF", "AED"];

export function Admin({ me, onBack, openDeal }) {
  const [tab, setTab] = useState("providers");
  return (
    <Page>
      <button className="back" onClick={onBack}>Назад</button>
      <h2>Управление PayMaster</h2>
      <Segmented value={tab} onChange={setTab} options={[["providers", "Провайдеры"], ["escrow", "Эскроу"], ["kyc", "Очередь KYC"], ["team", "Команда"]]} />
      {tab === "providers" && <Providers />}
      {tab === "escrow" && <Escrow />}
      {tab === "kyc" && <KycQueue openDeal={openDeal} />}
      {tab === "team" && <Team me={me} />}
    </Page>
  );
}

function Providers() {
  const [list, setList] = useState(null);
  const [edit, setEdit] = useState(null);
  const [err, setErr] = useState(null);
  const load = () => call("providers_list").then((r) => setList(r.providers)).catch(setErr);
  useEffect(() => { load(); }, []);
  const save = async () => {
    setErr(null);
    try {
      await call("provider_save", { ...edit, currencies: String(edit.currencies || "").split(/[ ,]+/).filter(Boolean) });
      setEdit(null);
      load();
    } catch (e) { setErr(e); }
  };
  const set = (k) => (v) => setEdit((x) => ({ ...x, [k]: v }));
  const setPay = (path, v) => setEdit((x) => {
    const pd = JSON.parse(JSON.stringify(x.payment_details || {}));
    let o = pd;
    for (let i = 0; i < path.length - 1; i++) o = o[path[i]] = o[path[i]] || {};
    o[path[path.length - 1]] = v;
    return { ...x, payment_details: pd };
  });
  if (edit) {
    const pd = edit.payment_details || {};
    return (
      <Card title={edit.id ? "Провайдер" : "Новый провайдер"}>
        <Field label="Название" value={edit.name} onChange={set("name")} />
        <Segmented value={edit.kind || "company"} onChange={set("kind")} options={[["company", "Компания"], ["bank", "Банк"]]} />
        <Field label="Страна" value={edit.country} onChange={set("country")} />
        <Field label="Банк" value={edit.bank_name} onChange={set("bank_name")} />
        <Field label="Валюты (через запятую)" value={Array.isArray(edit.currencies) ? edit.currencies.join(", ") : edit.currencies} onChange={set("currencies")} />
        <h4>Реквизиты провайдера (для прямых сделок и выплат)</h4>
        <Field label="USDT TRC-20" value={pd.usdt?.TRC20} onChange={(v) => setPay(["usdt", "TRC20"], v)} />
        <Field label="USDT ERC-20" value={pd.usdt?.ERC20} onChange={(v) => setPay(["usdt", "ERC20"], v)} />
        {CURS.map((c) => (
          <div key={c} className="grid2">
            <Field label={`${c}: банк`} value={pd.fiat?.[c]?.bank} onChange={(v) => setPay(["fiat", c, "bank"], v)} />
            <Field label={`${c}: IBAN / счёт`} value={pd.fiat?.[c]?.iban} onChange={(v) => setPay(["fiat", c, "iban"], v)} />
          </div>
        ))}
        <Field label="Заметки" value={edit.notes} onChange={set("notes")} textarea />
        <label className="check"><input type="checkbox" checked={edit.active !== false} onChange={(e) => set("active")(e.target.checked)} /><span>Активен</span></label>
        <Err e={err} />
        <div className="actions">
          <Btn onClick={save} disabled={!edit.name}>Сохранить</Btn>
          <Btn kind="ghost" onClick={() => setEdit(null)}>Отмена</Btn>
        </div>
      </Card>
    );
  }
  return (
    <Card title="Провайдеры" right={<Btn small onClick={() => setEdit({ kind: "company", active: true, payment_details: {} })}>+ Добавить</Btn>}>
      <Err e={err} />
      {!list && <p className="muted">Загрузка...</p>}
      {list?.length === 0 && <p className="muted">Провайдеров пока нет.</p>}
      {list?.map((p) => (
        <div key={p.id} className="part">
          <div>
            <b>{p.name}</b> <Badge tone={p.active ? "approved" : "rejected"}>{p.active ? "активен" : "выключен"}</Badge>
            <div className="muted small">{[p.kind === "bank" ? "Банк" : "Компания", p.country, p.bank_name, (p.currencies || []).join(", ")].filter(Boolean).join(" · ")}</div>
            <div className="muted small">Сотрудники: {p.members.length ? p.members.map((m) => m.full_name || m.first_name || "@" + m.username).join(", ") : "нет"}</div>
          </div>
          {p.invite_link && <><p className="muted small">Ссылка для сотрудников провайдера:</p><Copy text={p.invite_link} /></>}
          <Btn small kind="ghost" onClick={() => setEdit(p)}>Изменить</Btn>
        </div>
      ))}
    </Card>
  );
}

function Escrow() {
  const [e, setE] = useState(null);
  const [err, setErr] = useState(null);
  const [ok, setOk] = useState(false);
  useEffect(() => { call("settings_get").then((r) => setE(r.escrow)).catch(setErr); }, []);
  if (!e) return <Err e={err} />;
  const setF = (c, k, v) => setE((x) => ({ ...x, fiat: { ...(x.fiat || {}), [c]: { ...(x.fiat?.[c] || {}), [k]: v } } }));
  const setU = (n, v) => setE((x) => ({ ...x, usdt: { ...(x.usdt || {}), [n]: v } }));
  return (
    <Card title="Эскроу-счета PayMaster">
      <p className="muted small">Эти реквизиты получают стороны эскроу-сделок. Фиатные поступления сейчас подтверждает PayMaster вручную; после подключения API банка (HSBC / Lloyds) - автоматически. USDT TRC-20 проверяется по блокчейну автоматически.</p>
      <Field label="USDT TRC-20 адрес" value={e.usdt?.TRC20} onChange={(v) => setU("TRC20", v)} />
      <Field label="USDT ERC-20 адрес" value={e.usdt?.ERC20} onChange={(v) => setU("ERC20", v)} />
      {CURS.map((c) => (
        <div key={c} className="cur-block">
          <h4>{c}</h4>
          <div className="grid2">
            <Field label="Банк" value={e.fiat?.[c]?.bank} onChange={(v) => setF(c, "bank", v)} />
            <Field label="Владелец счёта" value={e.fiat?.[c]?.holder} onChange={(v) => setF(c, "holder", v)} />
          </div>
          <div className="grid2">
            <Field label="IBAN / счёт" value={e.fiat?.[c]?.iban} onChange={(v) => setF(c, "iban", v)} />
            <Field label="BIC / SWIFT" value={e.fiat?.[c]?.bic} onChange={(v) => setF(c, "bic", v)} />
          </div>
        </div>
      ))}
      <Err e={err} />
      {ok && <p className="ok">Сохранено</p>}
      <Btn onClick={async () => { setErr(null); setOk(false); try { await call("settings_set", { escrow: e }); setOk(true); } catch (x) { setErr(x); } }}>Сохранить</Btn>
    </Card>
  );
}

function KycQueue({ openDeal }) {
  const [files, setFiles] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => { call("users_kyc_queue").then((r) => setFiles(r.files)).catch(setErr); }, []);
  return (
    <Card title="Документы на проверке">
      <Err e={err} />
      {files?.length === 0 && <p className="muted">Очередь пуста.</p>}
      {files?.map((f) => (
        <div key={f.id} className="file">
          <div>
            <b>{KIND[f.kind]}</b>
            <div className="muted small">{f.user?.full_name || f.user?.first_name} · {dt(f.uploaded_at)}</div>
          </div>
          {f.deal_id ? <Btn small kind="ghost" onClick={() => openDeal(f.deal_id)}>В сделку</Btn> : <Badge>профиль</Badge>}
        </div>
      ))}
    </Card>
  );
}

function Team({ me }) {
  const [u, setU] = useState("");
  const [err, setErr] = useState(null);
  const [ok, setOk] = useState(false);
  if (me.staff?.role !== "owner") return <Card><p className="muted">Добавлять модераторов может только владелец.</p></Card>;
  return (
    <Card title="Модераторы PayMaster">
      <p className="muted small">Человек должен сначала войти на платформу через Telegram.</p>
      <Field label="Telegram username" value={u} onChange={setU} placeholder="@username" />
      <Err e={err} />
      {ok && <p className="ok">Добавлен</p>}
      <Btn onClick={async () => { setErr(null); setOk(false); try { await call("staff_add", { username: u }); setOk(true); } catch (e) { setErr(e); } }}>Добавить модератора</Btn>
    </Card>
  );
}
