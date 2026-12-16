# Robotik AI server — privacy, logging and retention policy (v1.1, December 2026)

Operator: Robotik Fix Automobile Services Ltd., 142 Lekki-Epe Expressway, Ikate, Lekki, Lagos. Contact: robotikfix@gmail.com.

## What reaches the server
Only after the user ticks consent in the app (each session, with a separate tick for each photo):
- the question;
- the records of the selected vehicle that answer it (or, in the workshop apps, the records the signed-in user may see);
- any photo the user chose to send;
- the passages of the user's manuals that match the question;
- the user's sign-in token, to prove they have an account.

## What the server keeps
| Item | Kept? |
|---|---|
| Questions, records, manual passages, photos, answers | **No.** Processed in memory to answer, then discarded. Not written to disk or logs. Ollama runs with no history and keeps no conversation. |
| Sign-in token | **No.** Only a SHA-256 hash, in memory, for at most 5 minutes, to avoid re-checking every request. |
| Account ID and network address | In memory only, as timestamps for the rate limits (at most 24 hours). Lost on restart. Never written to disk. |
| Counts (answered, refused, busy, errors, unauthorised) | In memory only, at `/health`. No personal data. |
| Web server logs (Caddy) | Turned off (`log { output discard }`). |
| AI models | Stored on the server (public open-source models; no user data). |

## Rules
1. The server is used only to answer the user's question. No training, profiling, sharing or sale.
2. Ollama is never exposed to the internet; only the gateway can reach it.
3. Debugging must never add content logging in production. If a fault must be traced, use the counts and synthetic test data only.
4. Server access is limited to Robotik Fix's administrator with SSH keys (no password log-in). Keep the operating system and containers updated (`docker compose pull && docker compose up -d` monthly).
5. Breaches are handled under the MyGarage incident process: the Nigeria Data Protection Commission (NDPC) is notified within 72 hours where required.
6. The legal basis is the user's consent (Nigeria Data Protection Act 2023). Users can withdraw it at any time by unticking the box or using the built-in assistant.

## Retention summary
Content: none. Token hashes: 5 minutes. Rate-limit timestamps: 24 hours, in memory. Counts: until restart.
