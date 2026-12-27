const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const M = {
  invite: {
    ru: ['NDA на подпись', r => `Вам направлено соглашение о конфиденциальности (NDA) для подписи. Ваша роль: ${r}.`, 'Прочитать и подписать', 'Понадобятся ваши данные и фото паспорта. Ссылка личная, не пересылайте её.'],
    en: ['NDA for signature', r => `You have received a non-disclosure agreement (NDA) to sign. Your role: ${r}.`, 'Read and sign', 'You will need your details and a photo of your passport. This link is personal, please do not forward it.'],
    fr: ['NDA à signer', r => `Vous avez reçu un accord de confidentialité (NDA) à signer. Votre rôle : ${r}.`, 'Lire et signer', 'Vous aurez besoin de vos informations et d’une photo de votre passeport. Ce lien est personnel, merci de ne pas le transférer.'],
  },
  remind: {
    ru: ['NDA ждёт вашей подписи', r => `Соглашение ещё не подписано с вашей стороны. Ваша роль: ${r}.`, 'Прочитать и подписать', 'Ссылка личная, не пересылайте её.'],
    en: ['NDA awaiting your signature', r => `The agreement has not yet been signed on your side. Your role: ${r}.`, 'Read and sign', 'This link is personal, please do not forward it.'],
    fr: ['NDA en attente de votre signature', r => `L’accord n’est pas encore signé de votre côté. Votre rôle : ${r}.`, 'Lire et signer', 'Ce lien est personnel, merci de ne pas le transférer.'],
  },
  done: {
    ru: ['NDA подписан всеми', () => 'Все стороны подписали соглашение. По вашей ссылке можно скачать PDF и внести реквизиты для выплат.', 'Открыть соглашение', 'Агенты в документе указаны под кодами.'],
    en: ['NDA signed by all parties', () => 'All parties have signed the agreement. Use your link to download the PDF and enter your payment details.', 'Open the agreement', 'Agents are listed in the document under codes.'],
    fr: ['NDA signé par toutes les parties', () => 'Toutes les parties ont signé l’accord. Votre lien permet de télécharger le PDF et de saisir vos coordonnées de paiement.', 'Ouvrir l’accord', 'Les agents figurent dans le document sous un code.'],
  },
  owner_done: { ru: ['NDA подписан всеми', () => 'Все участники подписали соглашение.', 'Открыть кабинет', ''] },
  owner_issue: { ru: ['Участник сообщает об ошибке', r => `Участник: ${r}.`, 'Открыть кабинет', ''] },
};
export function render(type, m) {
  const langs = type.startsWith('owner') ? ['ru'] : m.langs, title = l => m.title[l] || Object.values(m.title)[0];
  const block = l => { const [h, t, b, n] = M[type][l]; const role = m.role?.[l] || Object.values(m.role || {})[0] || ''; return `<h2 style="margin:0 0 10px;font-size:19px;color:#12181b">${h}</h2><p style="margin:0 0 6px"><b>${esc(title(l))}</b> · ${esc(m.number)}</p><p style="margin:0 0 16px">${esc(t(role))}${m.note ? `<br><br>«${esc(m.note)}»` : ''}</p><p style="margin:0 0 14px"><a href="${esc(m.link)}" style="display:inline-block;background:#0b7f76;color:#fff;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:600">${b}</a></p><p style="margin:0;font-size:13px;color:#5b676c">${n}</p>` };
  return {
    subject: langs.map(l => M[type][l][0]).join(' / ') + ' · ' + m.number,
    html: `<div style="background:#eef1f2;padding:24px 12px;font:15px/1.5 Arial,sans-serif;color:#2b353a"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;overflow:hidden"><div style="background:#101416;color:#dfe6e8;padding:16px 24px;font-size:17px;font-weight:700">PayMaster<span style="color:#7fe3d6">Code</span></div><div style="padding:24px">${langs.map(block).join('<hr style="border:0;border-top:1px solid #dde3e5;margin:24px 0">')}</div></div></div>`,
    text: langs.map(l => { const [h, t, b, n] = M[type][l]; return `${h}\n${title(l)} · ${m.number}\n${t(m.role?.[l] || '')}\n${m.note || ''}\n${b}: ${m.link}\n${n}` }).join('\n\n----\n\n'),
  };
}
export const mailer = (key, from) => async (type, m) => {
  if (!key || !from) return false; const r = render(type, m);
  const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [m.to], ...r }) });
  if (!res.ok) throw Error('resend ' + res.status); return true;
};
