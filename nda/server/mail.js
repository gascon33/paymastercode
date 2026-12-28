import { extend, DUE } from './mail2.js';
import { extend3 } from './mail3.js';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// [тема, текст, кнопка, примечание]. {r} - роль участника.
const own = { en: 'This link is personal, please do not forward it.', ru: 'Ссылка личная, не пересылайте её.', fr: 'Ce lien est personnel, merci de ne pas le transférer.', es: 'Este enlace es personal, no lo reenvíe.', de: 'Dieser Link ist persönlich, bitte nicht weiterleiten.', zh: '此链接仅供您本人使用，请勿转发。', ar: 'هذا الرابط شخصي، يُرجى عدم إعادة توجيهه.' };
const need = { en: 'You will need your details and a photo of your passport. ', ru: 'Понадобятся ваши данные и фото паспорта. ', fr: 'Vous aurez besoin de vos informations et d’une photo de votre passeport. ', es: 'Necesitará sus datos y una foto de su pasaporte. ', de: 'Sie benötigen Ihre Angaben und ein Foto Ihres Reisepasses. ', zh: '您需要准备个人信息和护照照片。', ar: 'ستحتاج إلى بياناتك وصورة من جواز سفرك. ' };
const cab = { en: 'Open the account', ru: 'Открыть кабинет', fr: 'Ouvrir l’espace', es: 'Abrir el panel', de: 'Konto öffnen', zh: '打开后台', ar: 'فتح لوحة التحكم' };
const read = { en: 'Read and sign', ru: 'Прочитать и подписать', fr: 'Lire et signer', es: 'Leer y firmar', de: 'Lesen und unterzeichnen', zh: '阅读并签署', ar: 'قراءة وتوقيع' };
const M = {
  en: {
    invite: ['NDA for signature', 'You have received a non-disclosure agreement (NDA) to sign. Your role: {r}.', read.en, need.en + own.en],
    remind: ['NDA awaiting your signature', 'The agreement has not yet been signed on your side. Your role: {r}.', read.en, own.en],
    done: ['NDA signed by all parties', 'All parties have signed the agreement. Use your link to download the PDF and enter your payment details.', 'Open the agreement', own.en],
    sent: ['NDA sent to the participants', 'Each participant has been sent a personal link.', cab.en], signed: ['A participant has signed', 'Signed by: {r}.', cab.en], all: ['NDA signed by all parties', 'All participants have signed. The PDF is ready in the account.', cab.en],
    issue: ['A participant reports a mistake', 'Participant: {r}.', cab.en], failed: ['An email was not sent', 'The email to this participant could not be sent: {r}. Check the address or send the link yourself.', cab.en],
    pm_invite: ['PayMasterCode: your access', 'You have been invited to PayMasterCode as PayMaster. Create a password, enter the company details and sign once.', 'Create a password', 'The link works for 7 days and only once. ' + own.en],
    pm_ready: ['PayMaster has joined and signed', 'The company’s signature will now be placed on every new NDA.', cab.en], company_changed: ['Company details changed: your signature is needed', 'The administrator has changed the company details. Check them and sign again. Until then only test deals can be created.', cab.en],
    reset: ['New password', 'Use the button to set a new password. If you did not request this, ignore this email.', 'Set a password', 'The link works for one hour.'],
  },
  ru: {
    invite: ['NDA на подпись', 'Вам направлено соглашение о конфиденциальности (NDA) для подписи. Ваша роль: {r}.', read.ru, need.ru + own.ru],
    remind: ['NDA ждёт вашей подписи', 'Соглашение ещё не подписано с вашей стороны. Ваша роль: {r}.', read.ru, own.ru],
    done: ['NDA подписан всеми', 'Все стороны подписали соглашение. По вашей ссылке можно скачать PDF и внести реквизиты для выплат.', 'Открыть соглашение', own.ru],
    sent: ['NDA отправлен участникам', 'Каждому участнику отправлена личная ссылка.', cab.ru], signed: ['Участник подписал NDA', 'Подписал: {r}.', cab.ru], all: ['NDA подписан всеми', 'Подписали все участники. PDF готов в кабинете.', cab.ru],
    issue: ['Участник сообщает об ошибке', 'Участник: {r}.', cab.ru], failed: ['Письмо не ушло', 'Не удалось отправить письмо участнику: {r}. Проверьте почту или отправьте ссылку сами.', cab.ru],
    pm_invite: ['PayMasterCode: ваш доступ', 'Вас пригласили в PayMasterCode как PayMaster. Создайте пароль, впишите данные компании и один раз распишитесь.', 'Создать пароль', 'Ссылка действует 7 дней и срабатывает один раз. ' + own.ru],
    pm_ready: ['PayMaster вошёл и расписался', 'Теперь подпись компании ставится в каждый новый NDA.', cab.ru], company_changed: ['Данные компании изменены, нужна ваша подпись', 'Администратор изменил данные компании. Проверьте их и распишитесь заново. До этого можно создавать только тестовые сделки.', cab.ru],
    reset: ['Новый пароль', 'Нажмите кнопку, чтобы задать новый пароль. Если вы этого не просили, ничего делать не нужно.', 'Задать пароль', 'Ссылка действует один час.'],
  },
  fr: {
    invite: ['NDA à signer', 'Vous avez reçu un accord de confidentialité (NDA) à signer. Votre rôle : {r}.', read.fr, need.fr + own.fr],
    remind: ['NDA en attente de votre signature', 'L’accord n’est pas encore signé de votre côté. Votre rôle : {r}.', read.fr, own.fr],
    done: ['NDA signé par toutes les parties', 'Toutes les parties ont signé l’accord. Votre lien permet de télécharger le PDF et de saisir vos coordonnées de paiement.', 'Ouvrir l’accord', own.fr],
    sent: ['NDA envoyé aux participants', 'Chaque participant a reçu un lien personnel.', cab.fr], signed: ['Un participant a signé', 'Signé par : {r}.', cab.fr], all: ['NDA signé par toutes les parties', 'Tous les participants ont signé. Le PDF est prêt dans votre espace.', cab.fr],
    issue: ['Un participant signale une erreur', 'Participant : {r}.', cab.fr], failed: ['Un e-mail n’est pas parti', 'Impossible d’envoyer l’e-mail à ce participant : {r}. Vérifiez l’adresse ou envoyez le lien vous-même.', cab.fr],
    pm_invite: ['PayMasterCode : votre accès', 'Vous êtes invité sur PayMasterCode en tant que PayMaster. Créez un mot de passe, indiquez les données de la société et signez une seule fois.', 'Créer un mot de passe', 'Le lien est valable 7 jours et une seule fois. ' + own.fr],
    pm_ready: ['PayMaster est connecté et a signé', 'La signature de la société figurera désormais sur chaque nouveau NDA.', cab.fr], company_changed: ['Données de la société modifiées : votre signature est requise', 'L’administrateur a modifié les données de la société. Vérifiez-les et signez à nouveau. D’ici là, seules des opérations de test peuvent être créées.', cab.fr],
    reset: ['Nouveau mot de passe', 'Utilisez le bouton pour définir un nouveau mot de passe. Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail.', 'Définir un mot de passe', 'Le lien est valable une heure.'],
  },
  es: {
    invite: ['NDA para firmar', 'Ha recibido un acuerdo de confidencialidad (NDA) para firmar. Su rol: {r}.', read.es, need.es + own.es],
    remind: ['NDA pendiente de su firma', 'Usted aún no ha firmado el acuerdo. Su rol: {r}.', read.es, own.es],
    done: ['NDA firmado por todas las partes', 'Todas las partes han firmado el acuerdo. Con su enlace puede descargar el PDF e indicar sus datos de pago.', 'Abrir el acuerdo', own.es],
    sent: ['NDA enviado a los participantes', 'Se ha enviado un enlace personal a cada participante.', cab.es], signed: ['Un participante ha firmado', 'Ha firmado: {r}.', cab.es], all: ['NDA firmado por todas las partes', 'Todos los participantes han firmado. El PDF está listo en el panel.', cab.es],
    issue: ['Un participante señala un error', 'Participante: {r}.', cab.es], failed: ['Un correo no se ha enviado', 'No se pudo enviar el correo a este participante: {r}. Compruebe la dirección o envíe el enlace usted mismo.', cab.es],
    pm_invite: ['PayMasterCode: su acceso', 'Le han invitado a PayMasterCode como PayMaster. Cree una contraseña, indique los datos de la empresa y firme una sola vez.', 'Crear una contraseña', 'El enlace es válido durante 7 días y una sola vez. ' + own.es],
    pm_ready: ['PayMaster ha entrado y ha firmado', 'La firma de la empresa aparecerá ahora en cada NDA nuevo.', cab.es], company_changed: ['Datos de la empresa modificados: se necesita su firma', 'El administrador ha modificado los datos de la empresa. Compruébelos y firme de nuevo. Hasta entonces solo se pueden crear operaciones de prueba.', cab.es],
    reset: ['Contraseña nueva', 'Use el botón para establecer una contraseña nueva. Si no lo ha solicitado, ignore este correo.', 'Establecer contraseña', 'El enlace es válido durante una hora.'],
  },
  de: {
    invite: ['NDA zur Unterschrift', 'Sie haben eine Vertraulichkeitsvereinbarung (NDA) zur Unterschrift erhalten. Ihre Rolle: {r}.', read.de, need.de + own.de],
    remind: ['NDA wartet auf Ihre Unterschrift', 'Ihre Unterschrift unter der Vereinbarung fehlt noch. Ihre Rolle: {r}.', read.de, own.de],
    done: ['NDA von allen unterzeichnet', 'Alle Parteien haben die Vereinbarung unterzeichnet. Über Ihren Link können Sie das PDF herunterladen und Ihre Zahlungsdaten eingeben.', 'Vereinbarung öffnen', own.de],
    sent: ['NDA an die Teilnehmer gesendet', 'Jeder Teilnehmer hat einen persönlichen Link erhalten.', cab.de], signed: ['Ein Teilnehmer hat unterzeichnet', 'Unterzeichnet: {r}.', cab.de], all: ['NDA von allen unterzeichnet', 'Alle Teilnehmer haben unterzeichnet. Das PDF liegt im Konto bereit.', cab.de],
    issue: ['Ein Teilnehmer meldet einen Fehler', 'Teilnehmer: {r}.', cab.de], failed: ['Eine E-Mail wurde nicht gesendet', 'Die E-Mail an diesen Teilnehmer konnte nicht gesendet werden: {r}. Prüfen Sie die Adresse oder senden Sie den Link selbst.', cab.de],
    pm_invite: ['PayMasterCode: Ihr Zugang', 'Sie wurden als PayMaster zu PayMasterCode eingeladen. Legen Sie ein Passwort fest, geben Sie die Unternehmensdaten ein und unterschreiben Sie einmal.', 'Passwort festlegen', 'Der Link gilt 7 Tage und nur einmal. ' + own.de],
    pm_ready: ['PayMaster ist angemeldet und hat unterschrieben', 'Die Unterschrift des Unternehmens erscheint nun in jedem neuen NDA.', cab.de], company_changed: ['Unternehmensdaten geändert: Ihre Unterschrift ist nötig', 'Der Administrator hat die Unternehmensdaten geändert. Bitte prüfen und erneut unterschreiben. Bis dahin können nur Testgeschäfte erstellt werden.', cab.de],
    reset: ['Neues Passwort', 'Über die Schaltfläche legen Sie ein neues Passwort fest. Falls Sie das nicht angefordert haben, ignorieren Sie diese E-Mail.', 'Passwort festlegen', 'Der Link gilt eine Stunde.'],
  },
  zh: {
    invite: ['NDA待签署', '您收到一份需要签署的保密协议（NDA）。您的角色：{r}。', read.zh, need.zh + own.zh],
    remind: ['NDA等待您签署', '您尚未签署该协议。您的角色：{r}。', read.zh, own.zh],
    done: ['各方均已签署NDA', '各方均已签署协议。您可以通过您的链接下载PDF并填写收款信息。', '打开协议', own.zh],
    sent: ['NDA已发送给参与方', '已向每位参与方发送个人链接。', cab.zh], signed: ['一位参与方已签署', '已签署：{r}。', cab.zh], all: ['各方均已签署NDA', '所有参与方均已签署，PDF已在后台生成。', cab.zh],
    issue: ['参与方报告错误', '参与方：{r}。', cab.zh], failed: ['邮件未能发出', '未能向该参与方发送邮件：{r}。请检查邮箱地址，或自行发送链接。', cab.zh],
    pm_invite: ['PayMasterCode：您的访问权限', '您被邀请以PayMaster身份加入PayMasterCode。请设置密码、填写公司信息并签名一次。', '设置密码', '链接7天内有效，仅可使用一次。' + own.zh],
    pm_ready: ['PayMaster已加入并签名', '公司签名今后将出现在每一份新的NDA中。', cab.zh], company_changed: ['公司信息已更改，需要您签名', '管理员更改了公司信息。请核对并重新签名。在此之前只能创建测试交易。', cab.zh],
    reset: ['新密码', '请点击按钮设置新密码。如果不是您本人申请，请忽略此邮件。', '设置密码', '链接一小时内有效。'],
  },
  ar: {
    invite: ['اتفاقية سرية بانتظار توقيعك', 'وصلتك اتفاقية سرية (NDA) للتوقيع. دورك: {r}.', read.ar, need.ar + own.ar],
    remind: ['الاتفاقية بانتظار توقيعك', 'لم توقّع الاتفاقية بعد. دورك: {r}.', read.ar, own.ar],
    done: ['وقّع الجميع الاتفاقية', 'وقّعت جميع الأطراف الاتفاقية. يمكنك عبر رابطك تنزيل ملف PDF وإدخال بيانات الدفع.', 'فتح الاتفاقية', own.ar],
    sent: ['أُرسلت الاتفاقية إلى المشاركين', 'أُرسل رابط شخصي إلى كل مشارك.', cab.ar], signed: ['وقّع أحد المشاركين', 'وقّع: {r}.', cab.ar], all: ['وقّع الجميع الاتفاقية', 'وقّع جميع المشاركين. ملف PDF جاهز في لوحة التحكم.', cab.ar],
    issue: ['أحد المشاركين يبلّغ عن خطأ', 'المشارك: {r}.', cab.ar], failed: ['لم تُرسل إحدى الرسائل', 'تعذّر إرسال الرسالة إلى هذا المشارك: {r}. تحقّق من البريد أو أرسل الرابط بنفسك.', cab.ar],
    pm_invite: ['PayMasterCode: دخولك إلى النظام', 'تمت دعوتك إلى PayMasterCode بصفة PayMaster. أنشئ كلمة مرور، وأدخل بيانات الشركة، ووقّع مرة واحدة.', 'إنشاء كلمة مرور', 'الرابط صالح لمدة 7 أيام ولمرة واحدة. ' + own.ar],
    pm_ready: ['انضم PayMaster ووقّع', 'سيظهر توقيع الشركة الآن في كل اتفاقية جديدة.', cab.ar], company_changed: ['تغيّرت بيانات الشركة ويلزم توقيعك', 'غيّر المسؤول بيانات الشركة. يُرجى مراجعتها والتوقيع من جديد. وحتى ذلك الحين لا يمكن إنشاء سوى صفقات اختبارية.', cab.ar],
    reset: ['كلمة مرور جديدة', 'استخدم الزر لتعيين كلمة مرور جديدة. إذا لم تطلب ذلك فتجاهل هذه الرسالة.', 'تعيين كلمة مرور', 'الرابط صالح لمدة ساعة واحدة.'],
  },
};
extend(M, { read, cab, own }); extend3(M);
// Короткий вид для пуша: событие и номер, без имён, сумм и названия сделки.
export const brief = (type, m, lang) => { const l = M[lang] ? lang : 'en', [h, t] = M[l][m.deal && M[l][type + '2'] ? type + '2' : type]; return { title: (m.test ? '[TEST] ' : '') + h, body: m.number || (/\{r\}/.test(t) ? '' : t) } };
const COPY = { en: 'Copy', ru: 'Копия', fr: 'Copie', es: 'Copia', de: 'Kopie', zh: '副本', ar: 'نسخة' };
export function render(type, m) {
  const langs = m.langs.filter(l => M[l]), title = l => m.title ? m.title[l] || m.title.en || Object.values(m.title)[0] : '', role = l => m.role ? m.role[l] || m.role.en || Object.values(m.role)[0] : '';
  const parts = l => { const [h, t, b, n = ''] = M[l][m.deal && M[l][type + '2'] ? type + '2' : type]; return { h: (m.test ? `[TEST${m.role ? ' · ' + role(l) : ''}] ` : '') + h, t: t.replace('{r}', role(l)) + (m.due ? ' ' + DUE[l].replace('{d}', new Date(m.due).toISOString().slice(0, 16).replace('T', ' ')) : ''), b, n } };
  const block = l => { const { h, t, b, n } = parts(l), dir = l === 'ar' ? 'rtl' : 'ltr', al = l === 'ar' ? 'right' : 'left'; return `<div dir="${dir}" lang="${l}" style="text-align:${al}"><h2 style="margin:0 0 10px;font-size:19px;color:#12181b">${esc(h)}</h2>${m.number ? `<p style="margin:0 0 6px"><b>${esc(title(l))}</b> · ${esc(m.number)}</p>` : ''}<p style="margin:0 0 16px">${esc(t)}${m.note ? `<br><br>«${esc(m.note)}»` : ''}</p>${m.code ? `<p dir="ltr" style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:7px;color:#0b7f76">${esc(m.code)}</p>` : ''}<p style="margin:0 0 14px${m.code ? ';display:none' : ''}"><a href="${esc(m.link)}" style="display:inline-block;background:#0b7f76;color:#fff;text-decoration:none;padding:13px 22px;border-radius:10px;font-weight:600">${esc(b)}</a></p><p style="margin:0;font-size:13px;color:#5b676c">${esc(n)}</p></div>` };
  return {
    subject: (m.copy ? COPY[langs[0]] + ' · ' : '') + langs.map(l => parts(l).h).join(' / ') + (m.number ? ' · ' + m.number : ''),
    html: `<div style="background:#eef1f2;padding:24px 12px;font:15px/1.5 Arial,sans-serif;color:#2b353a"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;overflow:hidden"><div style="background:#101416;color:#dfe6e8;padding:16px 24px;font-size:17px;font-weight:700">PayMaster<span style="color:#7fe3d6">Code</span></div><div style="padding:24px">${langs.map(block).join('<hr style="border:0;border-top:1px solid #dde3e5;margin:24px 0">')}</div></div></div>`,
    text: langs.map(l => { const { h, t, b, n } = parts(l); return [h, m.number ? `${title(l)} · ${m.number}` : '', t, m.note || '', m.code || `${b}: ${m.link}`, n].filter(Boolean).join('\n') }).join('\n\n----\n\n'),
  };
}
export const mailer = (key, from) => async (type, m) => {
  if (!key || !from) return false; const r = render(type, m);
  const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [m.to], ...r }) });
  if (!res.ok) throw Error('resend ' + res.status); return true;
};
