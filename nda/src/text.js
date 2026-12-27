// Общий модуль сайта и сервера: роли, право и постоянный текст NDA на трёх языках.
export const LANGS = { ru: 'Русский', en: 'English', fr: 'Français' };
export const ROLES = {
  seller: { ru: 'Продавец', en: 'Seller', fr: 'Vendeur' },
  buyer: { ru: 'Покупатель', en: 'Buyer', fr: 'Acheteur' },
  sellerAgent: { ru: 'Агент продавца', en: 'Seller’s agent', fr: 'Agent du vendeur', agent: true },
  buyerAgent: { ru: 'Агент покупателя', en: 'Buyer’s agent', fr: 'Agent de l’acheteur', agent: true },
  investor: { ru: 'Инвестор', en: 'Investor', fr: 'Investisseur' },
  customer: { ru: 'Заказчик', en: 'Client', fr: 'Client' },
  contractor: { ru: 'Исполнитель', en: 'Contractor', fr: 'Prestataire' },
};
export const LAWS = {
  fr: { name: 'Франция', law: { ru: 'право Франции', en: 'the laws of France', fr: 'le droit français' }, forum: { ru: 'компетентные суды Франции', en: 'the competent courts of France', fr: 'les tribunaux français compétents' } },
  uk: { name: 'Англия', law: { ru: 'право Англии и Уэльса', en: 'the laws of England and Wales', fr: 'le droit de l’Angleterre et du pays de Galles' }, forum: { ru: 'суды Англии и Уэльса', en: 'the courts of England and Wales', fr: 'les tribunaux d’Angleterre et du pays de Galles' } },
  ch: { name: 'Швейцария', law: { ru: 'право Швейцарии', en: 'the laws of Switzerland', fr: 'le droit suisse' }, forum: { ru: 'компетентные суды Швейцарии', en: 'the competent courts of Switzerland', fr: 'les tribunaux suisses compétents' } },
  ae: { name: 'ОАЭ (DIFC)', law: { ru: 'право DIFC (Дубай, ОАЭ)', en: 'the laws of the DIFC (Dubai, UAE)', fr: 'le droit du DIFC (Dubaï, EAU)' }, forum: { ru: 'суды DIFC', en: 'the DIFC Courts', fr: 'les tribunaux du DIFC' } },
};
export const HEADING = {
  ru: 'Соглашение о конфиденциальности и запрете обхода посредников',
  en: 'Non-Disclosure and Non-Circumvention Agreement',
  fr: 'Accord de confidentialité et de non-contournement',
};
export const WORDS = {
  ru: { parties: 'Стороны', operator: 'Оператор', awaiting: 'ожидаем', signed: 'подписал(а)', essence: 'Предмет сделки', sheet: 'Лист сторон и подписей', log: 'Журнал подписания', represented: 'в лице', hash: 'Контрольная сумма текста', reg: 'рег. номер' },
  en: { parties: 'Parties', operator: 'Operator', awaiting: 'pending', signed: 'signed', essence: 'Transaction', sheet: 'Parties and signatures', log: 'Signing record', represented: 'represented by', hash: 'Text fingerprint', reg: 'reg. no.' },
  fr: { parties: 'Parties', operator: 'Opérateur', awaiting: 'en attente', signed: 'signé', essence: 'Opération', sheet: 'Parties et signatures', log: 'Journal de signature', represented: 'représentée par', hash: 'Empreinte du texte', reg: 'n° d’immatriculation' },
};
const LANGNAME = {
  ru: { ru: 'русском', en: 'английском', fr: 'французском' },
  en: { ru: 'Russian', en: 'English', fr: 'French' },
  fr: { ru: 'russe', en: 'anglais', fr: 'français' },
};
const PREVAIL = {
  ru: { ru: 'русская', en: 'английская', fr: 'французская' }, en: LANGNAME.en, fr: LANGNAME.fr,
};
const yearsRu = n => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'год' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'года' : 'лет');
const dot = s => /[.!?…]$/.test(s) ? s : s + '.';

export function clauses(d, l) {
  const [a, b] = d.langs, y = d.years, e = dot(d.essence[l]), law = d.law[l], forum = d.forum[l], x = (d.extra && d.extra[l] || '').trim();
  const T = {
    ru: [
      ['Предмет соглашения', `Участники обмениваются сведениями, чтобы оценить, подготовить и провести следующую сделку («Сделка»): ${e} Соглашение не обязывает заключать Сделку. Условия самой Сделки, включая цену и вознаграждение, стороны согласуют отдельно.`],
      ['Что считается конфиденциальным', 'Конфиденциальны все непубличные сведения о Сделке и её участниках, полученные до или после подписания в любой форме: сам факт переговоров, имена и контакты, цены и условия, места хранения и поставки, банковские сведения, документы и переписка. Пометка «конфиденциально» не требуется.'],
      ['Обязанности участников', 'Каждый участник использует полученные сведения только для Сделки, бережёт их не хуже собственных и не передаёт третьим лицам без письменного согласия того, кто их раскрыл. Сотрудникам и профессиональным консультантам сведения можно передать, если они нужны им для работы над Сделкой и эти лица обязаны хранить тайну. За их нарушения отвечает участник.'],
      ['Исключения', 'Обязанности не распространяются на сведения, которые, как может подтвердить получатель, были законно известны ему раньше, стали общедоступны без его нарушения, разработаны им самостоятельно или законно получены от третьего лица. Если раскрытия требует закон, суд или государственный орган, участник раскрывает только необходимое и, когда это разрешено, заранее предупреждает владельца сведений.'],
      ['Запрет обхода', `Участник не вправе ни сам, ни через связанных с ним лиц заключать Сделку, её продолжение, повторные поставки или операции того же рода с контрагентами, о которых он узнал благодаря Сделке, в обход PayMaster и агентов, указанных в листе сторон, в том числе под кодами. Исключение возможно только с письменного согласия PayMaster и этих агентов. Запрет не затрагивает деловые отношения, которые, как может подтвердить участник, существовали до Сделки.`],
      ['Коды агентов и раскрытие сторон', 'Агенты подписывают соглашение под кодами. PayMaster хранит соответствие кодов и имён и раскрывает его только для разрешения спора, по требованию закона или с согласия агента. Остальные участники до последней подписи видят только роли друг друга. Сведения о них открываются всем сторонам, когда подписали все. Каждый участник знает об этом порядке и согласен с ним. Подпись под кодом обязывает так же, как подпись под именем.'],
      ['Подтверждения подписанта', 'Подписант подтверждает, что загруженный документ, удостоверяющий личность, принадлежит ему, указанные данные верны и он вправе подписать соглашение за себя или за названную им компанию. За достоверность этих сведений отвечает он сам. Если по Сделке ему причитается выплата, она производится только на кошелёк или счёт, принадлежащий ему либо этой компании.'],
      ['Личные данные', 'Копию документа и платёжные реквизиты получает только PayMaster. Они нужны, чтобы установить подписанта и провести выплаты, хранятся в зашифрованном виде и удаляются после закрытия Сделки. Само соглашение и журнал подписания сохраняются как доказательство. Участник вправе запросить доступ к своим данным и их исправление.'],
      ['Срок', `Обязанности участника о конфиденциальности и запрете обхода действуют с момента его подписи и прекращаются через ${yearsRu(y)} после последней подписи. Если подписали не все и PayMaster отозвал соглашение, сведения, уже полученные участниками, остаются конфиденциальными тот же срок со дня отзыва.`],
      ['Применимое право и споры', `Применяется ${law}. Споры, которые не удалось решить переговорами, рассматривают ${forum}.`],
      ['Подписание и язык', `Соглашение подписывается электронно по личной ссылке. Стороны признают такую подпись и журнал подписания: время, IP-адрес и контрольную сумму текста. Одна подпись относится к обеим языковым версиям. Соглашение составлено на ${LANGNAME.ru[a]} и ${LANGNAME.ru[b]} языках. При расхождениях главной считается ${PREVAIL.ru[d.prevail]} версия.`],
    ],
    en: [
      ['Purpose', `The participants exchange information in order to assess, prepare and carry out the following transaction (the “Transaction”): ${e} This agreement does not oblige anyone to enter into the Transaction. The terms of the Transaction itself, including price and remuneration, are agreed separately.`],
      ['Confidential information', 'All non-public information about the Transaction and its participants is confidential, whether received before or after signing and in any form: the existence of the talks, names and contact details, prices and terms, places of storage and delivery, banking information, documents and correspondence. No “confidential” marking is required.'],
      ['Duties of the participants', 'Each participant uses the information received only for the Transaction, protects it at least as carefully as its own and does not pass it to third parties without the written consent of the participant who disclosed it. Information may be shared with employees and professional advisers who need it to work on the Transaction and are bound by confidentiality. The participant is liable for their breaches.'],
      ['Exceptions', 'These duties do not cover information which the recipient can show was lawfully known to it earlier, became public without its breach, was developed independently or was lawfully obtained from a third party. Where disclosure is required by law, a court or a public authority, the participant discloses only what is necessary and, where permitted, notifies the owner of the information in advance.'],
      ['Non-circumvention', 'No participant may, directly or through affiliated persons, enter into the Transaction, its continuation, repeat deliveries or operations of the same kind with counterparties it learned of through the Transaction while bypassing PayMaster and the agents listed in the parties sheet, including those listed under codes. An exception requires the written consent of PayMaster and those agents. This does not affect business relationships which the participant can show existed before the Transaction.'],
      ['Agent codes and disclosure of the parties', 'Agents sign this agreement under codes. PayMaster keeps the record linking codes to names and discloses it only to resolve a dispute, where required by law or with the agent’s consent. Until the last signature, the other participants see only each other’s roles. Their details are disclosed to all parties once everyone has signed. Each participant is aware of this procedure and agrees to it. A signature under a code is as binding as a signature under a name.'],
      ['Signatory’s confirmations', 'The signatory confirms that the uploaded identity document is their own, that the details given are correct and that they are entitled to sign for themselves or for the company they have named. The signatory is responsible for the accuracy of this information. If a payment is due to the signatory under the Transaction, it is made only to a wallet or account belonging to the signatory or to that company.'],
      ['Personal data', 'Only PayMaster receives the copy of the identity document and the payment details. They are needed to identify the signatory and to make payments, are stored in encrypted form and are deleted after the Transaction is closed. The agreement and the signing record are kept as evidence. Each participant may request access to and correction of their data.'],
      ['Term', `Each participant’s confidentiality and non-circumvention duties apply from the moment they sign and end ${y} year${y === 1 ? '' : 's'} after the last signature. If not everyone has signed and PayMaster withdraws the agreement, information already received remains confidential for the same period from the date of withdrawal.`],
      ['Governing law and disputes', `This agreement is governed by ${law}. Disputes that cannot be settled by negotiation are decided by ${forum}.`],
      ['Signing and language', `This agreement is signed electronically through a personal link. The parties accept such a signature and the signing record: time, IP address and text fingerprint. One signature covers both language versions. The agreement is made in ${LANGNAME.en[a]} and ${LANGNAME.en[b]}. If they differ, the ${PREVAIL.en[d.prevail]} version prevails.`],
    ],
    fr: [
      ['Objet', `Les participants échangent des informations afin d’évaluer, de préparer et de réaliser l’opération suivante (l’« Opération ») : ${e} Le présent accord n’oblige personne à conclure l’Opération. Les conditions de l’Opération, y compris le prix et la rémunération, sont convenues séparément.`],
      ['Informations confidentielles', 'Sont confidentielles toutes les informations non publiques relatives à l’Opération et à ses participants, reçues avant ou après la signature et sous toute forme : l’existence des discussions, les noms et coordonnées, les prix et conditions, les lieux de stockage et de livraison, les informations bancaires, les documents et la correspondance. Aucune mention « confidentiel » n’est requise.'],
      ['Obligations des participants', 'Chaque participant utilise les informations reçues uniquement pour l’Opération, les protège avec au moins autant de soin que les siennes et ne les transmet pas à des tiers sans l’accord écrit de celui qui les a divulguées. Il peut les communiquer à ses salariés et conseils professionnels qui en ont besoin pour l’Opération et sont tenus à la confidentialité. Il répond de leurs manquements.'],
      ['Exceptions', 'Ces obligations ne s’appliquent pas aux informations dont le destinataire peut démontrer qu’il les connaissait déjà licitement, qu’elles sont devenues publiques sans manquement de sa part, qu’il les a développées de manière indépendante ou qu’il les a obtenues licitement d’un tiers. Si la loi, un tribunal ou une autorité publique exige une divulgation, le participant ne divulgue que le strict nécessaire et, lorsque cela est permis, en avertit au préalable le titulaire des informations.'],
      ['Non-contournement', 'Aucun participant ne peut, directement ou par l’intermédiaire de personnes liées, conclure l’Opération, sa poursuite, des livraisons répétées ou des opérations de même nature avec des contreparties dont il a eu connaissance grâce à l’Opération, en contournant PayMaster et les agents figurant dans la liste des parties, y compris sous un code. Toute exception exige l’accord écrit de PayMaster et de ces agents. Cette interdiction ne concerne pas les relations d’affaires dont le participant peut démontrer qu’elles existaient avant l’Opération.'],
      ['Codes des agents et divulgation des parties', 'Les agents signent le présent accord sous un code. PayMaster conserve la correspondance entre codes et noms et ne la divulgue que pour régler un litige, si la loi l’exige ou avec l’accord de l’agent. Jusqu’à la dernière signature, les autres participants ne voient que leurs rôles respectifs. Leurs informations sont communiquées à toutes les parties lorsque tous ont signé. Chaque participant connaît et accepte cette procédure. Une signature sous code engage autant qu’une signature nominative.'],
      ['Déclarations du signataire', 'Le signataire confirme que la pièce d’identité transmise est la sienne, que les informations indiquées sont exactes et qu’il est habilité à signer pour lui-même ou pour la société qu’il a désignée. Il répond de l’exactitude de ces informations. Si un paiement lui est dû au titre de l’Opération, il est effectué uniquement vers un portefeuille ou un compte lui appartenant ou appartenant à cette société.'],
      ['Données personnelles', 'Seul PayMaster reçoit la copie de la pièce d’identité et les coordonnées de paiement. Elles servent à identifier le signataire et à effectuer les paiements, sont conservées sous forme chiffrée et supprimées après la clôture de l’Opération. L’accord et le journal de signature sont conservés à titre de preuve. Chaque participant peut demander l’accès à ses données et leur rectification.'],
      ['Durée', `Les obligations de confidentialité et de non-contournement de chaque participant s’appliquent dès sa signature et prennent fin ${y} an${y === 1 ? '' : 's'} après la dernière signature. Si tous n’ont pas signé et que PayMaster retire l’accord, les informations déjà reçues restent confidentielles pendant la même durée à compter du retrait.`],
      ['Droit applicable et litiges', `Le présent accord est régi par ${law}. Les litiges qui ne peuvent être réglés par la négociation sont tranchés par ${forum}.`],
      ['Signature et langue', `Le présent accord est signé électroniquement au moyen d’un lien personnel. Les parties reconnaissent cette signature et le journal de signature : heure, adresse IP et empreinte du texte. Une seule signature vaut pour les deux versions linguistiques. L’accord est établi en ${LANGNAME.fr[a]} et en ${LANGNAME.fr[b]}. En cas de divergence, la version en ${PREVAIL.fr[d.prevail]} prévaut.`],
    ],
  }[l];
  if (x) T.push([{ ru: 'Дополнительное условие', en: 'Additional term', fr: 'Condition supplémentaire' }[l], dot(x)]);
  return T;
}
// Единый текст, от которого считается контрольная сумма. Личных данных сторон в нём нет.
export function bodyText(d, number) {
  const part = l => [HEADING[l], number, d.title[l], '', WORDS[l].parties + ':', ...d.parties.map((p, i) => `${i + 1}. ${p.label[l]}${p.code ? ' · ' + p.code : ''}`), `${d.parties.length + 1}. PayMaster · ${WORDS[l].operator}`, '', ...clauses(d, l).map(([h, t], i) => `${i + 1}. ${h}\n${t}\n`)].join('\n');
  return d.langs.map(part).join('\n==========\n\n');
}
export function normalize(raw) {
  const need = (ok, m) => { if (!ok) throw Error(m) };
  const clean = (s, min, max, what) => { s = String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().normalize('NFC'); need(s.length >= min, `Заполните: ${what}.`); need(s.length <= max, `Слишком длинно: ${what} (до ${max} знаков).`); return s };
  const langs = raw.langs; need(Array.isArray(langs) && langs.length === 2 && langs[0] !== langs[1] && langs.every(l => Object.hasOwn(LANGS, l)), 'Выберите два языка.');
  const pair = (o, min, max, what) => Object.fromEntries(langs.map(l => [l, clean(o?.[l], min, max, `${what} (${LANGS[l]})`)]));
  const years = Number(raw.years); need(Number.isInteger(years) && years >= 1 && years <= 15, 'Срок - от 1 до 15 лет.');
  need(langs.includes(raw.prevail), 'Выберите главную версию.');
  const preset = Object.hasOwn(LAWS, raw.lawKey) ? LAWS[raw.lawKey] : null; need(preset, 'Выберите применимое право.');
  need(Array.isArray(raw.parties) && raw.parties.length >= 2 && raw.parties.length <= 12, 'Участников должно быть от 2 до 12.');
  const seen = new Set;
  const parties = raw.parties.map((p, i) => {
    const n = `участник ${i + 1}`; need(p.role === 'other' || Object.hasOwn(ROLES, p.role), `Выберите роль: ${n}.`);
    const email = String(p.email || '').trim().toLowerCase(); need(/^[^\s@<>",;:]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) && email.length < 200, `Проверьте почту: ${n}.`);
    need(!seen.has(email), `Одна почта указана дважды: ${email}.`); seen.add(email);
    const agent = p.role === 'other' ? !!p.agent : !!ROLES[p.role].agent;
    const label = p.role === 'other' ? pair(p.label, 2, 60, `роль, ${n}`) : Object.fromEntries(langs.map(l => [l, ROLES[p.role][l]]));
    return { role: p.role, agent, label, email };
  });
  const pick = o => Object.fromEntries(langs.map(l => [l, o[l]]));
  const extra = langs.some(l => (raw.extra?.[l] || '').trim()) ? pair(raw.extra, 3, 1500, 'дополнительное условие') : null;
  return { langs, title: pair(raw.title, 3, 120, 'название'), essence: pair(raw.essence, 10, 1200, 'суть сделки'), extra, years, prevail: raw.prevail, lawKey: raw.lawKey, law: pick(preset.law), forum: pick(preset.forum), parties };
}
