# Robotik AI server (MechSabi by Robotik) — privacy, logging and retention policy (v1.3, December 2026)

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
| Account ID, project and network address | In memory only, as timestamps for the rate limits (at most 24 hours). Lost on restart. Never written to disk. |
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

## Access and account isolation (v1.2)
- Production always checks sign-in with the project's own auth server; the gateway will not start without it.
- For a company database, only **active members** may use the AI (`rf_ai_allowed`, which also honours two-step sign-in); a person who signs up but is not approved gets nothing.
- Quotas: per network address (default 30 a minute, 600 a day), per account (10 a minute, 100 a day) and per company project (3,000 a day), so one company cannot use up the server for others. Failed sign-in checks are limited per address (30 a minute).
- Each account is identified as project + user ID; nothing of one account is kept or shown to another (no history is kept at all).
- A token stays accepted for at most 5 minutes after the account is switched off (cache), then it is checked again.

## Retention summary
Content: none. Token hashes: 5 minutes. Rate-limit timestamps: 24 hours, in memory. Counts: until restart.


## MechSabi Technical Centre (v1.3)
**What reaches the server:** make, model, year, engine, gearbox, drive, market and month built; fault codes; the question; readings; and a photo of a meter if the user adds one. The app never sends the customer's name, phone, plate or the last 6 characters of the VIN. The gateway also removes phone numbers, plates, emails and full VINs typed in a question.

**What leaves the server:** the first 11 characters of a VIN, and make, model and year, to the US government's public vehicle services (NHTSA). Nothing else.

| Item | Kept where | How long |
|---|---|---|
| Document text | HQ database, one organisation cannot read another's | Until an administrator deletes it, or its "delete after" date |
| Page pictures | HQ database, locked with AES-256-GCM. The key is only on the AI server | Same as the document |
| Repairs (cases) | HQ database. Texts with phone numbers, plates, VINs or emails are refused | Until deleted |
| Access log: who searched, which page was opened, which document was changed. Not the question itself | HQ database | 1 year |
| Public recall and VIN answers | HQ database | 7 to 180 days, then refreshed |
| Questions, AI answers, photos | Nowhere | Not kept |

The document text itself is protected by access rules and by the encrypted backups, not by its own encryption, because it must be searchable.
