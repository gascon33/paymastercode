# PayMasterCode Platform

Веб-платформа и PWA-приложение для сделок фиат <-> USDT и переводов между банками:
режимы "Эскроу" и "Прямая купля-продажа", KYC с шифрованием файлов, NDA и контракт с подписью кодом из Telegram,
комиссии с выбором плательщика, агенты с обеих сторон, окно сделки с двумя суммами.

- Фронтенд: React + Vite (`src/`), деплой на Vercel.
- Сервер: Supabase Edge Function `platform` (`supabase/functions/platform`), база - таблицы `pf_*` (`supabase/migrations`).

Запуск локально: `npm install && npm run dev`.
