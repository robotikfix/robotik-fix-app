# Robotik Fleet Manager — daily social flyers (Dec 2026 campaign)

Only the **Robotik Fleet Manager** is promoted.

**Audience:** corporate organisations with company cars and SUVs (staff and pool cars, executive SUVs, vans: banks, oil & gas, telecoms, NGOs, schools, hospitals, manufacturers, embassies) and fleet operators (logistics, haulage, buses, car hire, ride-hailing). Speak to fleet/admin/transport managers and business owners: control, safety, cost, accountability, staff safety, duty of care. Say "vehicles", "company cars", "pool cars", "SUVs" and "trucks" — never trucks alone. All apps are **free**. Contact on every flyer: **WhatsApp 0803 251 6258**.
Link: robotikfix.github.io/robotik-fix-app/fleet — "download and use" (open it in Chrome, then Add to Home screen). Never mention a test drive or trial. Always say the app is 100% FREE (in bold on the flyer) and invite questions on WhatsApp 0803 251 6258.

## Make a day's flyers
1. Write `posts.json` (see the example at the top of `render.js`): 3 posts a day —
   two `portrait` (1080×1350: Facebook, Instagram feed, LinkedIn) and one `story` (1080×1920: Instagram/Facebook Stories, WhatsApp Status).
2. `node marketing/kit/render.js posts.json out/` → one PNG per post. It shrinks the text if anything would not fit.
3. Add the day to `posted.json` (date, ids, kicker, headline) so later days do not repeat an angle.

Screens in `screens/`: dashboard, attention, vehicles, checks, fuel, service, drivers, reports (real app screens, demo fleet).
Icons: check fuel tyre clock chart doc send people truck alert wrench money shield bell phone gauge wa.
Colours: orange blue green purple pink amber cyan red teal indigo violet. Themes: ocean sunset grape forest navy cherry teal indigo.

## Angles to rotate (true features only)
- Fuel: fill-ups over the tank size, km per litre per truck, repeat fills, partial fills counted right, receipt photos.
- Daily checks: pass/fail/N/A per item, driver PIN, failed safety item grounds the vehicle, repairs signed off before it drives.
- Breakdowns & maintenance: service due by km or date per vehicle, per-item plans (oil, belts, battery, tyre rotation), downtime hours.
- Tyres: tyre register by position, pressure and tread history, cost per km, replacement forecast, early-failure flags.
- Drivers: licence and medical expiry alerts, driver scores, driver time clock, breaks, fatigue alerts (long shifts, short rest).
- Money: budgets with 80/90/100% alerts, approval limits for repairs, cost per vehicle, repair-or-replace advice.
- Papers: insurance, roadworthiness and licence expiry reminders.
- Incidents: accident reports with photos, signed vehicle health reports.
- Robotik Fix: send a job from the app — fleet tyre management, brake disc resurfacing with pickup and drop-off, 3D alignment (142 Lekki-Epe Expressway, Ikate, Lekki).
- Team: drivers and managers on their own phones (Robotik Fleet Cloud), each sees only their fleet.
- Tips: a short practical fleet tip (tyre pressure, pre-trip walk-around, fuel logging) that leads to the app.
Never invent numbers, prices, customer names or testimonials.
