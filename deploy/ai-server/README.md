# Robotik AI gateway and server, v1.1 (Ollama on the Robotik VPS)

One server answers every Robotik app: workshop, Partner Garage, Garage Manager, Fleet Manager, AC Gauge Doctor and MyGarage, on computers and phones.

```
phone / computer ──HTTPS──▶ Caddy (certificate) ──▶ Robotik gateway ──▶ Ollama (private, no public port)
```

The **gateway** (`gateway.py`, Python standard library only) is the only way in:
- **v1.1: it requires a signed-in Robotik account.** The app sends the user's Supabase access token, and the gateway checks it with that project's auth server (`SUPABASE_PROJECTS`). Each account has its own quota (`USER_LIMIT_PER_*`);
- it answers only the apps' web address (`ALLOWED_ORIGINS`);
- it passes on only `/api/chat`, `/api/embed` and `/api/tags`, and only for the approved models. Model downloads, deletes and streaming are blocked;
- it limits each account (10 a minute and 100 a day) and each network address (30 a minute and 600 a day), answers 2 at a time, and caps answers at 900 tokens and 6,000 characters (settings are in `.env`);
- it never writes questions, records, photos or answers to disk or to a log. Only the counts at `/health` are kept.

## Server size

| Server | Text answers and manuals | Photo checks |
|---|---|---|
| 4 vCPU, 8 GB memory | yes, slow (up to a minute) | no (not enough memory) |
| **8 vCPU, 16 GB memory, 80 GB disk (recommended start)** | yes, a few seconds to ~30 s | yes, slow (1–3 min) |
| with a graphics card (16 GB+ video memory) | fast | fast |

Use Ubuntu 22.04 or 24.04. The models take about 9 GB of disk.

## Install (once)

1. Rent the VPS. In your domain's DNS, add an **A record** such as `ai.yourdomain.com` pointing to the VPS IP address.
2. Copy this folder to the VPS. Run `cp .env.example .env` and set `SUPABASE_PROJECTS` to the MyGarage project URL and its **public** anon key (add the workshop and Fleet Cloud projects separated by `;`). Then run as root: `bash install.sh ai.yourdomain.com`. This installs Docker, gets the HTTPS certificate and downloads the models.
3. Checks:
   - `curl -s -o /dev/null -w '%{http_code}' -H 'Origin: https://robotikfix.github.io' https://ai.yourdomain.com/api/tags` should print **401** (sign-in required);
   - `curl -s https://ai.yourdomain.com:11434` must fail (Ollama is not public);
   - in MyGarage (signed in to the cloud) → Robotik AI → AI settings → **Test connection** shows the three models.

## Connect the apps

Set the same address in two places per app site:
- **robotik-fix-app**: `app/ai-config.js` (`window.RAI_SERVER = 'https://ai.yourdomain.com'`), and add the address to `connect-src` in the security policy of `index.html`, `partner/`, `garage/`, `fleet/` and `fleet-global/`.
- **mygarage**: `config.js` (`aiServer: 'https://ai.yourdomain.com'`), and add it to `connect-src` in `index.html` and in `deploy/vps/`.

The address can't be changed in the app once it is set, so users stay on the company server. Each user still ticks consent each session (and each photo), and must be signed in. The stand-alone AC Gauge Doctor has no sign-in, so it keeps using Ollama on the same computer.

Privacy, logging and retention rules: `PRIVACY_AND_RETENTION.md`. Test suite: `python3 simlab/regression/aigateway.py` (in the MyGarage repo). If the apps move to their own domains, add those addresses to `ALLOWED_ORIGINS` in `.env` and run `docker compose up -d`.

## Look after it

- Updates: `docker compose pull && docker compose up -d`
- Usage counts: `curl https://ai.yourdomain.com/health`
- Busier than expected? Raise `LIMIT_PER_*` or `MAX_PARALLEL` in `.env` on a bigger server, then run `docker compose up -d`.

Licences: Ollama (MIT), phi4-mini (MIT), Qwen2.5-VL 7B and nomic-embed-text (Apache 2.0), and Caddy (Apache 2.0). All allow commercial use.


## MechSabi Technical Centre (gateway 1.3, ROBOTIK 11.16)
`tech.py` adds one address, `POST /tech`. Without its settings the gateway works exactly as before.

**Switch on** (as root, on the server): 1) `sh robotik-migrate.sh apply` puts database update 11 in HQ. 2) `bash setup-techcentre.sh` downloads the two gateway files, makes the keys, starts and tests them, and puts the old gateway back if a test fails. **Switch off:** `bash setup-techcentre.sh off`.

| Setting in /srv/robotik-ai/.env | Meaning |
|---|---|
| TECH_HQ_URL, TECH_HQ_KEY | Address and public key of the HQ database |
| TECH_JWT | The gateway's own database key. Its role can call 11 library functions and read no table. Valid 2 years: run the script again before it ends |
| TECH_SEAL_KEY | Locks page pictures. It is in the encrypted backup. If it is lost, the pictures cannot be opened |
| TECH_PER_MINUTE, TECH_PER_DAY | Requests for each person (40 and 2,500). Explanations and photos also count against the AI limit |

**Who may ask:** active members of the workshop (HQ) or of a garage database on this server, and AikiBridge phones with a garage code that HQ has approved. Codes can search and send repairs, not manage documents.

**Sources:** each source is a small adapter with a fixed address. Only two fetch anything: NHTSA vPIC and NHTSA recalls. A new licensed provider needs a signed contract, a row in `mechsabi.sources` with the contract written in it, and its own adapter in `tech.py`. LEMON is off and locked, and has no adapter.

**After restoring HQ to a new server:** run `robotik-migrate.sh apply` first (it makes the gateway's database role), then `setup-techcentre.sh`.
