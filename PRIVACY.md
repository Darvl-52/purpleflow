# Privacy / Конфиденциальность

PurpleFlow is a desktop app. It runs on your computer and has no AI model of its own. This document describes what leaves your machine and where.

## What PurpleFlow sends

**Your code and prompts** go only to the AI agent you choose (Claude Code, Codex, OpenCode, Antigravity CLI) and that agent's model provider, under the agent's own terms. If you use PurpleSchool credits instead of your own subscription, agent requests pass through the PurpleSchool AI proxy on their way to the provider. PurpleFlow itself does not upload your repositories anywhere.

**Error reports.** When the app crashes or hits an error, it sends a report to our error tracker (GlitchTip, `errors.purplecode.ru`): error type, stack trace, app and OS versions. Code, task texts, file paths and keys are removed before sending. Nothing is sent before first-run setup is finished.

**Usage statistics.** To see where things break, the app sends step events: how first-run setup went, which stages tasks pass, the mode, preset, executor agent and model, decisions at the approval and acceptance gates, check results, how a run ended and the category of a failure (for example, auth, balance, rate limit, network — not the error text), when a chat or design turn starts and how it ended (agent, model, whether it is a design session or tied to a project), commits, pull requests and tasks made from a chat, which PurpleSchool balance and sign-in prompts were shown or clicked and where, whether a task result was merged, sign-in or sign-up (not the email), turning the PurpleSchool proxy on or off and claiming the starter balance, app and OS versions. They are tied to a random installation ID; if you signed in with a PurpleSchool account, the server also links them to that account. Code, task and message texts, chat titles, error texts, file paths and keys are never sent.

**Both switches** — error reports and statistics — are turned off with one toggle in Settings → App. Builds made with `PURPLEFLOW_ACCOUNT=off` send no statistics at all.

**PurpleSchool account** (optional). If you sign in, your email and account token are used to sign you in, show your credit balance and route requests through the AI proxy. The token is stored encrypted with the OS keychain (`safeStorage`). The app works without an account on your own subscriptions.

**Other network requests:** update checks against GitHub Releases, and, if you turn on voice input, a one-time download of the speech model from Hugging Face. Speech recognition itself runs locally.

## Your data

Projects, chats, runs and settings are stored locally in the app's data folder. Deleting the app's data folder removes them. The PurpleSchool privacy policy (https://purpleschool.ru/privacy-policy.pdf) covers the account and the AI proxy.

Questions: open an issue at https://github.com/PurpleSchool/purpleflow/issues.

---

## Кратко по-русски

- Код и запросы получает только выбранный вами агент и его провайдер моделей; с кредитами PurpleSchool они идут через наш AI-прокси.
- Отчёты об ошибках (GlitchTip) и статистика шагов не содержат кода, текстов задач и сообщений, названий чатов, текстов ошибок, путей и ключей. Из чата и «Дизайна» уходит только начало и конец хода (агент, модель, чем кончился, категория сбоя), коммиты, PR и задачи из чата, а также какие подсказки о балансе и входе PurpleSchool показаны или нажаты, влит ли результат задачи, вход или регистрация (без почты), включение и выключение работы через PurpleSchool и получение стартового баланса. Статистика привязана к случайному идентификатору установки, а при входе через PurpleSchool — и к аккаунту.
- Всё это отключается одним выключателем в настройках на вкладке «Приложение».
- Ещё приложение проверяет обновления на GitHub и по желанию скачивает модель распознавания речи с Hugging Face; сама речь распознаётся на компьютере.
- Проекты, чаты и прогоны хранятся локально.
