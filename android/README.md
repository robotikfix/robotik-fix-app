# Android apps (Trusted Web Activity)

Each folder is the Android wrapper for one web app, made with Bubblewrap. The app opens the live web app full screen;
the web app itself is not copied into it, so web updates reach Android users with no new release.

| Folder | App | Package (permanent) | Opens |
| --- | --- | --- | --- |
| motami | MotaMi | com.robotikfix.mygarage | https://mygarage.robotikfix.com/ |
| wakafleet | WakaFleet | com.robotikfix.fleet | https://app.robotikfix.com/fleet/ |
| aikibridge | AikiBridge | com.robotikfix.partner | https://app.robotikfix.com/partner/ |
| aikipro | AikiPro | com.robotikfix.garage | https://app.robotikfix.com/garage/ |
| aikibridgesme | AikiBridge SME | com.robotikfix.sme | https://app.robotikfix.com/sme/ |
| wakafleetglobal | WakaFleet Global | com.robotikfix.fleetglobal | https://app.robotikfix.com/fleet-global/ |
| coolkampe | CoolKampe | com.robotikfix.ac | https://app.robotikfix.com/ac/ |

- GitHub Actions (`.github/workflows/android.yml`) builds an UNSIGNED `.aab` for each and puts them on the
  `android-builds` branch. They are signed with the Robotik upload key off GitHub (the key is never in this repo).
- Digital Asset Links: `/.well-known/assetlinks.json` here (app.robotikfix.com) and in the mygarage repo. After the
  Play Console account exists, add Google's **app signing key** SHA-256 (Play Console > Test and release > App
  integrity) to each file next to the upload key, or the apps show a browser bar.
- New release: raise `versionCode` and `versionName` in `app/build.gradle` and `twa-manifest.json`.
- CI also builds an unsigned test APK per app and copies Google's `apksigner.jar` to the `android-builds` branch, so the
  APKs can be signed off GitHub with the Robotik key. A test APK is for sideloading on test phones only: uninstall it
  before installing the same app from Google Play (Play signs with Google's key).
- `tests/android/validate.py` (SIMLAB Android check) runs first in CI and fails the build on a wrong ID, target API,
  version or links file. Its report is `SIMLAB-android-report.md` on the `android-builds` branch.
