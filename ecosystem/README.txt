ROBOTIK ECOSYSTEM WEBSITE V3.0 — static website (21 December 2026)
Upload the contents of this folder to the document root of ecosystem.robotikfix.com (not the corporate website root).
index.html is the home page; every product has its own page (motami.html, wakafleet.html, … coolkampe.html) and
plans.html explains what is free and what is paid. No database, build step, cookies, tracking or third-party requests.
Fonts: Barlow and Barlow Condensed (SIL Open Font Licence 1.1), bundled. Logo: the original Robotik Fix logo.
The pages are generated from one product list: dev/website-v3/gen.py in the app source (edit it and run it to change text).
Product names are provisional and subject to brand clearance; statuses on the site must stay honest: nothing is shown as
working until it is (fuel card partnerships and digital AC gauges are marked as planned).
Recommended server headers (a <meta> cannot set them): Content-Security-Policy frame-ancestors 'none'; X-Content-Type-Options nosniff;
Strict-Transport-Security max-age=31536000.
