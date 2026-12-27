// Общий доступ к AI Gateway. Доступ по OIDC проекта, отдельного ключа нет.
// Бесплатный кредит Vercel действует не для всех моделей: берём первую доступную и запоминаем её.
export const MODELS = ['google/gemini-2.5-flash', 'mistral/mistral-large-3', 'openai/gpt-4.1-mini', 'google/gemini-2.5-flash-lite', 'openai/gpt-oss-120b', 'google/gemma-4-31b-it'];
let good = '';
export const models = () => good ? [good, ...MODELS.filter(m => m !== good)] : MODELS, best = m => good = m;
export async function ask(model, messages, key, max_tokens = 9000, ms = 40000) {
  const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', { method: 'POST', signal: AbortSignal.timeout(ms), headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, max_tokens, messages, ...(model.includes('gemini-2.5') ? { reasoning: { effort: 'none' } } : {}), providerOptions: { gateway: { disallowPromptTraining: true } } }) });
  if (!r.ok) { console.warn('skip', model, r.status, (await r.text()).slice(0, 160)); return null }
  return (await r.json()).choices?.[0]?.message?.content || '';
}
export const nda = (session, body) => fetch(process.env.NDA_API || 'https://uozgyvdaaximztbrtgmp.supabase.co/functions/v1/nda', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Session': session }, body: JSON.stringify(body) });
export const keyOf = req => req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN;
