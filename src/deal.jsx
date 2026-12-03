import React, { useCallback, useEffect, useState } from "react";
import { call, errText, fileToBase64 } from "./api.js";
import {
  Badge, Btn, Card, Copy, dt, Err, Field, FILE_STATUS, fmt, KIND, LEG_STATUS, Modal, MODE, OP, OtpModal, Page, Pay, Row, Segmented, Select, Steps,
} from "./ui.jsx";

const TODO = {
  setup: "Выберите режим сделки и провайдера, отправьте в кабинет",
  provider_accept: "Подтвердите, что запрос рабочий",
  sign_nda: "Подпишите NDA",
  upload_kyc: "Загрузите документы KYC",
  review_kyc: "Проверьте документы KYC",
  ack_commissions: "Подтвердите комиссии",
  sign_contract: "Подпишите контракт",
  pay: "Внесите свою сумму",
  confirm_exchange: "Обе суммы на месте - подтвердите обмен",
  send_payouts: "Отправьте выплаты и укажите номера платежей",
  check_fiat: "Проверьте поступление фиата на эскроу-счёт",
};
const STATUS = {
  request: "запрос", draft: "подготовка", invited: "ожидание участников", nda: "подписание NDA", kyc: "KYC и комиссии", contract: "подписание контракта",
  funding: "внесение сумм", exchange: "подтверждение обмена", releasing: "выплаты", completed: "завершена", cancelled: "отменена", rejected: "отклонена", dispute: "расхождение",
};
const EVENT = {
  created: "Запрос создан", joined: "Участник присоединился", sent_to_cabinet: "Сделка открыта в кабинете", provider_accepted: "Провайдер подтвердил запрос",
  provider_declined: "Провайдер отклонил запрос", agent_invited: "Приглашён агент", agent_removed: "Агент удалён", commissions_changed: "Комиссии изменены",
  commissions_acked: "Комиссии подтверждены", doc_created: "Документ сформирован", signed: "Документ подписан", file_uploaded: "Загружен документ KYC",
  file_reviewed: "Документ KYC проверен", legs_created: "Реквизиты для оплаты сформированы", leg_sent: "Отмечена отправка", leg_received: "Поступление",
  exchange_confirmed: "Обмен подтверждён", release_started: "Выплаты запущены", payout_sent: "Выплата отправлена", status: "Статус", dispute_resolved: "Расхождение решено",
  kyc_purged: "KYC удалены по сроку",
};

export function DealRoom({ id, me, onBack }) {
  const [v, setV] = useState(null);
  const [err, setErr] = useState(null);
  const [otp, setOtp] = useState(null);
  const load = useCallback(async () => {
    try { setV(await call("deal_get", { id })); setErr(null); } catch (e) { setErr(e); }
  }, [id]);
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 6000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (action, params = {}) => {
    setErr(null);
    try { const r = await call(action, { id, ...params }); await load(); return r; } catch (e) { setErr(e); throw e; }
  };
  const withOtp = (title, purpose, fn, text) => setOtp({ title, purpose, fn, text });

  if (!v) return <Page><button className="back" onClick={onBack}>Назад</button>{err ? <Err e={err} /> : <p className="muted">Загрузка...</p>}</Page>;
  const d = v.deal;
  const staff = v.role === "paymaster";

  return (
    <Page wide>
      <button className="back" onClick={onBack}>Назад</button>
      <header className="deal-head">
        <div>
          <h2>Сделка PMC-{d.number}</h2>
          <div className="muted">{OP[d.operation]}{d.mode ? " · " + MODE[d.mode] : ""}{d.provider ? " · " + d.provider.name : ""}</div>
        </div>
        <Badge tone={d.status}>{d.status_text}</Badge>
      </header>
      <Steps status={d.status} />
      {v.todo.length > 0 && (
        <div className="todo">
          {v.todo.map((t) => <div key={t}>{TODO[t] || t}</div>)}
        </div>
      )}
      <Err e={err} />

      <div className="cols">
        <div>
          <Terms v={v} />
          {staff && <StaffSetup v={v} act={act} />}
          {v.role === "provider" && d.status === "invited" && !d.provider_accepted && <ProviderRespond act={act} />}
          <Participants v={v} act={act} />
          <Commissions v={v} act={act} withOtp={withOtp} />
          <Kyc v={v} me={me} act={act} reload={load} />
        </div>
        <div>
          {v.legs.length > 0 && <Window v={v} act={act} withOtp={withOtp} />}
          {v.payouts.length > 0 && <Payouts v={v} act={act} />}
          <Docs v={v} withOtp={withOtp} act={act} />
          <History v={v} />
        </div>
      </div>
      {otp && (
        <OtpModal title={otp.title} text={otp.text} purpose={otp.purpose} onConfirm={otp.fn} onClose={(ok) => { setOtp(null); if (ok) load(); }} />
      )}
    </Page>
  );
}

function Terms({ v }) {
  const d = v.deal;
  const s = v.settlement;
  return (
    <Card title="Условия">
      <Row k="Клиент отдаёт" v={fmt(d.amount_send, d.currency_send)} />
      <Row k="Клиент получает" v={fmt(d.amount_receive, d.currency_receive)} />
      {d.rate && <Row k="Курс" v={d.rate} />}
      {d.network && <Row k="Сеть USDT" v={d.network} />}
      {s && v.role === "client" && <Row k="Вы получите после комиссий" v={fmt(s.client_gets.amount, s.client_gets.currency)} />}
      {s && v.role === "provider" && <Row k="Вы получите после комиссий" v={fmt(s.provider_gets.amount, s.provider_gets.currency)} />}
      {s && v.role === "paymaster" && (
        <>
          <Row k="Клиенту после комиссий" v={fmt(s.client_gets.amount, s.client_gets.currency)} />
          <Row k="Провайдеру после комиссий" v={fmt(s.provider_gets.amount, s.provider_gets.currency)} />
        </>
      )}
      {d.client_wallet && <Row k="Кошелёк клиента" v={d.client_wallet} />}
      {d.client_bank?.iban && <Row k="Счёт клиента" v={[d.client_bank.bank, d.client_bank.iban].filter(Boolean).join(", ")} />}
      {d.details && <p className="muted pre">{d.details}</p>}
      {d.provider_declined_reason && <p className="warn">Провайдер отклонил: {d.provider_declined_reason}</p>}
    </Card>
  );
}

function StaffSetup({ v, act }) {
  const d = v.deal;
  const [f, setF] = useState({ mode: d.mode || "escrow", provider_id: d.provider?.id || "", amount_send: d.amount_send ?? "", amount_receive: d.amount_receive ?? "", rate: d.rate ?? "", kyc_retention_days: d.kyc_retention_days, deadline: d.deadline || "" });
  const [providers, setProviders] = useState([]);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  useEffect(() => { call("providers_list").then((r) => setProviders(r.providers.filter((p) => p.active))).catch(() => {}); }, []);
  const set = (k) => (val) => setF((x) => ({ ...x, [k]: val }));
  const early = ["request", "draft", "invited"].includes(d.status);
  const final = ["completed", "cancelled", "rejected"].includes(d.status);
  const save = async (send) => {
    setBusy(true);
    try { await act("deal_setup", { ...f, send, edit_terms: !early }); } catch { /* показано */ }
    setBusy(false);
  };
  if (final) return null;
  return (
    <Card title="Панель PayMaster" accent>
      {d.client_invite_link && (
        <>
          <p className="muted">Приглашение клиенту в кабинет сделки:</p>
          <Copy text={d.client_invite_link} />
        </>
      )}
      <Segmented value={f.mode} onChange={set("mode")} options={[["escrow", "Эскроу"], ["direct", "Прямая купля-продажа"]]} />
      <Select label="Провайдер" value={f.provider_id} onChange={set("provider_id")} options={[["", "Выберите провайдера"], ...providers.map((p) => [p.id, `${p.name}${p.country ? " (" + p.country + ")" : ""}`])]} />
      <div className="grid2">
        <Field label={`Клиент отдаёт, ${d.currency_send || ""}`} value={f.amount_send} onChange={set("amount_send")} inputMode="decimal" />
        <Field label={`Клиент получает, ${d.currency_receive || ""}`} value={f.amount_receive} onChange={set("amount_receive")} inputMode="decimal" />
      </div>
      <div className="grid2">
        <Field label="Курс" value={f.rate} onChange={set("rate")} inputMode="decimal" />
        <Field label="Хранить KYC, дней" value={f.kyc_retention_days} onChange={set("kyc_retention_days")} inputMode="numeric" />
      </div>
      {f.rate && f.amount_send && (
        <Btn small kind="ghost" onClick={() => setF((x) => ({ ...x, amount_receive: d.operation === "usdt_to_fiat" ? +(x.amount_send / x.rate).toFixed(2) : +(x.amount_send * x.rate).toFixed(d.operation === "fiat_to_usdt" ? 6 : 2) }))}>
          Рассчитать получение по курсу
        </Btn>
      )}
      <Field label="Срок внесения сумм" type="date" value={f.deadline} onChange={set("deadline")} />
      <div className="actions">
        {early && <Btn onClick={() => save(true)} busy={busy} disabled={!f.provider_id || !f.amount_send || !f.amount_receive}>{d.status === "invited" ? "Сохранить" : "Отправить в кабинет сделки"}</Btn>}
        {!early && <Btn onClick={() => save(false)} busy={busy}>Сохранить условия</Btn>}
      </div>
      <Field label="Причина (для отмены / отклонения)" value={reason} onChange={setReason} />
      <div className="actions">
        {d.status === "request" && <Btn kind="danger" onClick={() => act("deal_reject", { reason })}>Отклонить запрос</Btn>}
        {d.status !== "request" && <Btn kind="danger" onClick={() => confirm("Отменить сделку? Внесённые суммы будут возвращены.") && act("deal_cancel", { reason })}>Отменить сделку</Btn>}
        {d.status === "dispute" && <Btn kind="ghost" onClick={() => act("dispute_resolve", { note: reason })}>Снять расхождение</Btn>}
      </div>
    </Card>
  );
}

function ProviderRespond({ act }) {
  const [reason, setReason] = useState("");
  return (
    <Card title="Подтвердите запрос" accent>
      <p>PayMaster назначил вас провайдером. Запрос рабочий?</p>
      <div className="actions">
        <Btn onClick={() => act("provider_respond", { accept: true })}>Запрос рабочий</Btn>
      </div>
      <Field label="Причина отказа" value={reason} onChange={setReason} />
      <Btn kind="danger" onClick={() => act("provider_respond", { accept: false, reason })} disabled={!reason}>Отклонить</Btn>
    </Card>
  );
}

const canAddLocked = (v) => v.documents.some((x) => x.kind === "contract" && (x.status === "signed" || x.signatures.length));

function Participants({ v, act }) {
  const [link, setLink] = useState(null);
  const canAdd = !v.documents.some((x) => x.kind === "contract" && (x.status === "signed" || x.signatures.length)) &&
    ["paymaster", "client", "agent"].includes(v.role) && !["completed", "cancelled", "rejected"].includes(v.deal.status);
  const add = async (side) => {
    try { setLink(await act("agent_add", { side })); } catch { /* показано */ }
  };
  const ROLE = { client: "Клиент", provider: "Провайдер", paymaster: "PayMaster", agent: "Агент" };
  const started = !["request", "draft", "invited"].includes(v.deal.status);
  const live = !["completed", "cancelled", "rejected"].includes(v.deal.status);
  return (
    <Card title="Участники">
      {v.participants.map((p) => (
        <div key={p.id} className="part">
          <div>
            <b>{p.name}</b> {p.is_me && <Badge>это вы</Badge>}
            <div className="muted small">{p.role === "agent" ? "" : ROLE[p.role]}</div>
          </div>
          <div className="part-flags">
            <Badge tone={p.joined ? "approved" : "pending"}>{p.joined ? "в сделке" : "приглашён"}</Badge>
            {started && p.joined && <Badge tone={p.nda_signed ? "approved" : "pending"}>NDA</Badge>}
            {started && p.kyc && <Badge tone={p.kyc.ok ? "approved" : "pending"}>KYC</Badge>}
            {v.role === "paymaster" && p.role === "agent" && live && !canAddLocked(v) && <button className="x" title="Удалить агента" onClick={() => confirm("Удалить агента из сделки?") && act("participant_remove", { participant_id: p.id })}>×</button>}
          </div>
          {p.invite_link && <Copy text={p.invite_link} label="Ссылка" />}
        </div>
      ))}
      {canAdd && (
        <div className="actions">
          {v.role === "paymaster" ? (
            <>
              <Btn small kind="ghost" onClick={() => add("client")}>+ Агент стороны клиента</Btn>
              <Btn small kind="ghost" onClick={() => add("paymaster")}>+ Агент стороны PayMaster</Btn>
            </>
          ) : (
            <Btn small kind="ghost" onClick={() => add()}>+ Пригласить агента</Btn>
          )}
        </div>
      )}
      {link && (
        <div className="notice">
          <p>{link.label}: отправьте ссылку. Агент пройдёт регистрацию и KYC в своём кабинете.</p>
          <Copy text={link.invite_link} />
        </div>
      )}
    </Card>
  );
}

function Commissions({ v, act, withOtp }) {
  const staff = v.role === "paymaster";
  const me = v.participants.find((p) => p.is_me);
  const locked = v.documents.some((x) => x.kind === "contract" && (x.status === "signed" || x.signatures.length));
  const [edit, setEdit] = useState(null);
  const agents = v.participants.filter((p) => p.role === "agent");
  const startEdit = () => setEdit(v.commissions.length ? v.commissions.map((c) => ({
    recipient_participant_id: c.recipient_participant_id || "", kind: c.kind, value: c.value, payer: c.payer, client_share_pct: c.client_share_pct,
  })) : [{ recipient_participant_id: "", kind: "percent", value: 1, payer: "client", client_share_pct: 100 }]);
  const setLine = (i, k, val) => setEdit((e) => e.map((l, j) => (j === i ? { ...l, [k]: val } : l)));
  const PAYER = { client: "клиент", provider: "провайдер", split: "поровну / в пропорции" };
  const needAck = v.todo.includes("ack_commissions");
  if (!staff && !v.commissions.length) return null;
  return (
    <Card title="Комиссии">
      {v.commissions.map((c) => (
        <div key={c.id} className="comm">
          <div>
            <b>{c.recipient}</b>
            <div className="muted small">
              {c.kind === "percent" ? `${c.value}% = ` : ""}{fmt(c.total, c.currency)} · платит {c.payer === "split" ? `клиент ${c.client_share_pct}% / провайдер ${100 - c.client_share_pct}%` : PAYER[c.payer]}
            </div>
          </div>
          {v.role === "client" && <b>{fmt(c.client_part, c.currency)}</b>}
          {v.role === "provider" && <b>{fmt(c.provider_part, c.currency)}</b>}
        </div>
      ))}
      {me && v.participants.find((p) => p.is_me)?.commission_acked && <p className="ok small">Вы подтвердили комиссии</p>}
      {needAck && (
        <Btn onClick={() => withOtp("Подтверждение комиссий", "ack:" + v.deal.id, (otp) => call("commissions_ack", { id: v.deal.id, otp }),
          "Подтверждая, вы соглашаетесь с комиссиями, которые вы платите или получаете в этой сделке.")}>Подтвердить комиссии</Btn>)}
      {staff && !locked && !edit && <Btn small kind="ghost" onClick={startEdit}>Изменить комиссии</Btn>}
      {staff && edit && (
        <div className="edit">
          {edit.map((l, i) => (
            <div key={i} className="comm-edit">
              <Select label="Получатель" value={l.recipient_participant_id} onChange={(x) => setLine(i, "recipient_participant_id", x)}
                options={[["", "PayMaster"], ...agents.map((a) => [a.id, a.label])]} />
              <div className="grid2">
                <Select label="Тип" value={l.kind} onChange={(x) => setLine(i, "kind", x)} options={[["percent", "%"], ["fixed", "Фикс. сумма"]]} />
                <Field label="Размер" value={l.value} onChange={(x) => setLine(i, "value", x)} inputMode="decimal" />
              </div>
              <Select label="Кто платит" value={l.payer} onChange={(x) => setLine(i, "payer", x)} options={[["client", "Клиент"], ["provider", "Провайдер"], ["split", "Обе стороны"]]} />
              {l.payer === "split" && <Field label="Доля клиента, %" value={l.client_share_pct} onChange={(x) => setLine(i, "client_share_pct", x)} inputMode="decimal" />}
              <Btn small kind="ghost" onClick={() => setEdit((e) => e.filter((_, j) => j !== i))}>Удалить строку</Btn>
            </div>
          ))}
          <div className="actions">
            <Btn small kind="ghost" onClick={() => setEdit((e) => [...e, { recipient_participant_id: "", kind: "percent", value: 0.5, payer: "client", client_share_pct: 100 }])}>+ Строка</Btn>
            <Btn small onClick={async () => { try { await act("commissions_set", { lines: edit }); setEdit(null); } catch { /* показано */ } }}>Сохранить</Btn>
            <Btn small kind="ghost" onClick={() => setEdit(null)}>Отмена</Btn>
          </div>
          <p className="muted small">После изменения все стороны подтверждают комиссии заново.</p>
        </div>
      )}
    </Card>
  );
}

function Kyc({ v, act, reload }) {
  const [err, setErr] = useState(null);
  const [busyKind, setBusyKind] = useState(null);
  const [preview, setPreview] = useState(null);
  const me = v.participants.find((p) => p.is_me);
  const client = v.participants.find((p) => p.role === "client");
  const reviewer = v.role === "paymaster" || v.role === "provider";
  const upload = async (kind, file, forParticipant) => {
    if (!file) return;
    setBusyKind(kind); setErr(null);
    try {
      await call("file_upload", { deal_id: v.deal.id, kind, name: file.name, data: await fileToBase64(file), for_participant_id: forParticipant });
      await reload();
    } catch (e) { setErr(e); }
    setBusyKind(null);
  };
  const view = async (f) => {
    try {
      const r = await call("file_view", { file_id: f.id });
      const bytes = Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: r.mime }));
      setPreview({ url, mime: r.mime, name: r.name || KIND[f.kind], f });
    } catch (e) { setErr(e); }
  };
  const review = async (f, status) => {
    const comment = status === "rejected" ? prompt("Причина отклонения") : null;
    if (status === "rejected" && comment === null) return;
    try { await act("file_review", { file_id: f.id, status, comment }); setPreview(null); } catch { /* показано */ }
  };
  const showUpload = (p) => p && p.kyc && !["completed", "cancelled", "rejected"].includes(v.deal.status) && v.deal.status !== "request";
  const canUploadForClient = me?.role === "agent" && me.side === "client" && client?.joined;
  const hasUploads = showUpload(me) || (canUploadForClient && client.kyc);
  if (!hasUploads && !v.files.length) return null;
  return (
    <Card title="Документы KYC">
      <p className="muted small">Файлы шифруются до записи в хранилище. Открыть их может только тот, кому они нужны для проверки. Каждый просмотр записывается.</p>
      {showUpload(me) && (
        <Uploads title="Ваши документы" kyc={me.kyc} busyKind={busyKind} onUpload={(k, f) => upload(k, f)} />
      )}
      {canUploadForClient && client.kyc && <Uploads title="Документы клиента" kyc={client.kyc} busyKind={busyKind} onUpload={(k, f) => upload(k, f, client.id)} />}
      {me?.role === "agent" && me.kyc?.missing.includes("payout") && <p className="warn">Укажите реквизиты для вознаграждения в профиле.</p>}
      {v.files.length > 0 && (
        <div className="files">
          {v.files.map((f) => (
            <div key={f.id} className="file">
              <div>
                <b>{KIND[f.kind]}</b>
                <div className="muted small">{reviewer ? f.owner + " · " : ""}{f.original_name} · {dt(f.uploaded_at)}</div>
                {f.review_comment && <div className="warn small">{f.review_comment}</div>}
              </div>
              <div className="part-flags">
                <Badge tone={f.status}>{FILE_STATUS[f.status]}</Badge>
                <Btn small kind="ghost" onClick={() => view(f)}>Открыть</Btn>
              </div>
            </div>
          ))}
        </div>
      )}
      <Err e={err} />
      {preview && (
        <Modal title={preview.name} onClose={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}>
          {preview.mime === "application/pdf"
            ? <iframe className="doc-frame" src={preview.url} title="doc" />
            : <img className="doc-img" src={preview.url} alt="" />}
          {reviewer && preview.f.status === "pending" && (
            <div className="actions">
              <Btn onClick={() => review(preview.f, "approved")}>Одобрить</Btn>
              <Btn kind="danger" onClick={() => review(preview.f, "rejected")}>Отклонить</Btn>
            </div>
          )}
        </Modal>
      )}
    </Card>
  );
}

function Uploads({ title, kyc, onUpload, busyKind }) {
  return (
    <div className="uploads">
      <h4>{title}</h4>
      {kyc.need.map((k) => {
        const missing = kyc.missing.includes(k);
        const pending = kyc.pending.includes(k);
        return (
          <div key={k} className="upl">
            <span>{KIND[k]}</span>
            {missing ? (
              <label className="btn small">
                {busyKind === k ? "..." : "Загрузить"}
                <input type="file" accept="application/pdf,image/jpeg,image/png" hidden onChange={(e) => onUpload(k, e.target.files[0])} />
              </label>
            ) : (
              <Badge tone={pending ? "pending" : "approved"}>{pending ? "на проверке" : "одобрен"}</Badge>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Window({ v, act, withOtp }) {
  const d = v.deal;
  const escrow = d.mode === "escrow";
  return (
    <Card title={escrow ? "Окно сделки - эскроу PayMaster" : "Окно сделки - прямые платежи"} accent>
      <p className="muted small">
        {escrow
          ? "Обе суммы вносятся на эскроу PayMaster и блокируются. Обмен происходит, когда обе стороны подтвердят."
          : "Стороны платят друг другу напрямую. Каждый получатель подтверждает поступление."}
      </p>
      <div className="legs">
        {v.legs.map((l) => <Leg key={l.id} l={l} v={v} act={act} />)}
      </div>
      {escrow && ["exchange", "releasing", "completed"].includes(d.status) && (
        <div className="confirm-row">
          <Badge tone={v.confirmations.client ? "approved" : "pending"}>Клиент {v.confirmations.client ? "подтвердил" : "ждём"}</Badge>
          <Badge tone={v.confirmations.provider ? "approved" : "pending"}>Провайдер {v.confirmations.provider ? "подтвердил" : "ждём"}</Badge>
        </div>
      )}
      {v.todo.includes("confirm_exchange") && (
        <Btn onClick={() => withOtp("Подтверждение обмена", "exchange:" + d.id, (otp) => call("exchange_confirm", { id: d.id, otp }),
          "После подтверждения обеими сторонами PayMaster отправит каждой стороне её сумму. Отменить будет нельзя.")}>Подтверждаю обмен</Btn>
      )}
    </Card>
  );
}

function Leg({ l, v, act }) {
  const [ref, setRef] = useState("");
  const [amount, setAmount] = useState("");
  const [tx, setTx] = useState("");
  const [msg, setMsg] = useState(null);
  const d = v.deal;
  const escrow = d.mode === "escrow";
  const mine = v.role === l.payer_role;
  const receiver = escrow ? v.role === "paymaster" : (l.payer_role === "client" ? v.role === "provider" : v.role === "client") || v.role === "paymaster";
  const who = l.payer_role === "client" ? "Клиент" : "Провайдер";
  const open = ["waiting", "sent", "received"].includes(l.status) && ["funding", "dispute"].includes(d.status);
  return (
    <div className={"leg " + l.status}>
      <div className="leg-head">
        <b>{l.asset === "usdt" ? "USDT" : "Фиат"} · {who} вносит</b>
        <Badge tone={l.status}>{LEG_STATUS[l.status]}</Badge>
      </div>
      <div className="leg-amount">{fmt(l.expected_amount, l.currency)}</div>
      {l.received_amount != null && <Row k="Поступило" v={fmt(l.received_amount, l.currency)} />}
      {l.deposit_ref && <Row k="Платёж" v={<span className="mono">{l.deposit_ref}</span>} />}
      {mine && l.status === "waiting" && (
        <>
          <p className="small">Куда платить:</p>
          <Pay to={l.pay_to} />
          <Row k="Назначение платежа" v={l.reference} />
          {l.asset === "usdt" && escrow && <p className="warn small">Отправьте точную сумму до последнего знака: по ней платформа автоматически узнаёт ваш платёж.</p>}
          <Field label={l.asset === "usdt" ? "Хэш транзакции" : "Номер платежа / SWIFT"} value={ref} onChange={setRef} />
          <Btn small onClick={() => act("leg_mark_sent", { leg_id: l.id, ref }).catch(() => {})}>Я отправил</Btn>
        </>
      )}
      {open && l.asset === "usdt" && l.network === "TRC20" && (mine || receiver) && (
        <div className="inline">
          <Field label="Проверить по хэшу (необязательно)" value={tx} onChange={setTx} />
          <Btn small kind="ghost" onClick={async () => { try { const r = await act("leg_check", { leg_id: l.id, tx_hash: tx || undefined }); setMsg(r.found ? "Поступление найдено" : "Пока не найдено в блокчейне"); } catch { /* показано */ } }}>Проверить в блокчейне</Btn>
          {msg && <p className="muted small">{msg}</p>}
        </div>
      )}
      {open && receiver && (
        <div className="inline">
          <Field label="Сумма поступления" value={amount} onChange={setAmount} inputMode="decimal" placeholder={String(l.expected_amount)} />
          <Field label="Номер / референс" value={ref} onChange={setRef} />
          <Btn small onClick={() => confirm("Подтвердить поступление? Это видят все стороны.") && act("leg_mark_received", { leg_id: l.id, amount: amount || undefined, ref }).catch(() => {})}>Поступление подтверждено</Btn>
        </div>
      )}
    </div>
  );
}

function Payouts({ v, act }) {
  const staff = v.role === "paymaster";
  const [refs, setRefs] = useState({});
  const P = { principal: "Основная сумма", commission: "Вознаграждение", refund: "Возврат" };
  return (
    <Card title="Выплаты">
      {v.payouts.map((p) => (
        <div key={p.id} className="payout">
          <div className="leg-head">
            <b>{P[p.purpose]} · {p.to}</b>
            <Badge tone={p.status === "sent" ? "approved" : "pending"}>{p.status === "sent" ? "отправлено" : "ожидает"}</Badge>
          </div>
          <div className="leg-amount">{fmt(p.amount, p.currency)}</div>
          {staff && p.destination && <Pay to={p.destination.kind === "unset" ? null : p.destination} />}
          {staff && p.destination?.kind === "unset" && <p className="warn small">Агент не указал реквизиты</p>}
          {p.ref && <Row k="Платёж" v={<span className="mono">{p.ref}</span>} />}
          {staff && p.status === "pending" && (
            <div className="inline">
              <Field label={p.asset === "usdt" ? "Хэш транзакции" : "Номер платежа"} value={refs[p.id]} onChange={(x) => setRefs((r) => ({ ...r, [p.id]: x }))} />
              <Btn small onClick={() => act("payout_mark_sent", { payout_id: p.id, ref: refs[p.id] }).catch(() => {})} disabled={!refs[p.id]}>Отправлено</Btn>
            </div>
          )}
        </div>
      ))}
    </Card>
  );
}

function Docs({ v, withOtp }) {
  const [open, setOpen] = useState(null);
  if (!v.documents.length) return null;
  return (
    <Card title="Документы">
      {v.documents.map((x) => (
        <div key={x.id} className="doc">
          <div className="leg-head">
            <b>{x.kind === "nda" ? "NDA / non-circumvention" : "Контракт"} v{x.version}</b>
            <Badge tone={x.status === "signed" ? "approved" : "pending"}>{x.status === "signed" ? "подписан" : "подписание"}</Badge>
          </div>
          <div className="signers">
            {x.signers.map((s, i) => <Badge key={i} tone={s.signed ? "approved" : "pending"}>{s.name}</Badge>)}
          </div>
          <div className="actions">
            <Btn small kind="ghost" onClick={() => setOpen(x)}>Читать</Btn>
            {x.i_must_sign && (
              <Btn small onClick={() => withOtp(`Подписать: ${x.kind === "nda" ? "NDA" : "контракт"}`, "sign:" + x.id,
                (otp) => call("doc_sign", { doc_id: x.id, otp }), "Подпись кнопкой и кодом из Telegram - электронная подпись (eIDAS). Фиксируются дата, время, IP и хэш документа.")}>Подписать</Btn>
            )}
          </div>
        </div>
      ))}
      {open && (
        <Modal title={open.kind === "nda" ? "NDA" : "Контракт"} onClose={() => setOpen(null)}>
          <pre className="doc-text">{open.body}</pre>
          <p className="muted small mono">SHA-256: {open.sha256}</p>
          {open.signatures.map((s, i) => <Row key={i} k={s.participant} v={dt(s.signed_at)} />)}
        </Modal>
      )}
    </Card>
  );
}

function History({ v }) {
  const [all, setAll] = useState(false);
  const ev = all ? v.events : v.events.slice(0, 8);
  if (!v.events?.length) return null;
  return (
    <Card title="История">
      {ev.map((e) => (
        <div key={e.id} className="ev">
          <span className="muted small">{dt(e.created_at)}</span>
          <span>{EVENT[e.type] || e.type}{e.type === "status" && e.payload?.to ? `: ${STATUS[e.payload.to] || e.payload.to}` : ""}{e.payload?.amount ? ` ${fmt(e.payload.amount, e.payload.currency)}` : ""}</span>
        </div>
      ))}
      {v.events.length > 8 && <Btn small kind="ghost" onClick={() => setAll(!all)}>{all ? "Свернуть" : "Показать всё"}</Btn>}
    </Card>
  );
}

export { errText };
