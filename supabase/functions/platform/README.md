# platform (Supabase Edge Function)

Код лежит в `main.ts` и `lib.ts`. В Supabase выкладывается маленький `index.ts`,
который импортирует `main.ts` из этого репозитория по зафиксированному коммиту:

    import "https://raw.githubusercontent.com/gascon33/paymastercode/<SHA>/supabase/functions/platform/main.ts";

Секреты функции: TELEGRAM_BOT_TOKEN (уже есть), PF_FILE_KEY (ключ шифрования файлов, 32 байта base64),
необязательно TRONGRID_API_KEY, PF_ALLOWED_ORIGINS.
