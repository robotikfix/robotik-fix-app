// Runs a suite as if today were a fixed mid-month day, in node and in every page it opens.
// For suites that check "this month", "last month" or "this year" totals: near the start of a month their sample
// records fall into the month before and the check fails although the app is right.
// Use: first line of the suite, require('./fixed-date.js')('2026-12-16T09:00:00Z');
const { chromium } = require('playwright');
module.exports = iso => {
  const src = `(() => { const D = Date, o = ${Date.parse(iso)} - ${Date.now()}; class F extends D { constructor(...a){ if(a.length) super(...a); else super(D.now() + o); } static now(){ return D.now() + o; } } globalThis.Date = F; })()`;
  eval(src);
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (...a) => {
    const b = await launch(...a), nc = b.newContext.bind(b);
    b.newContext = async (...x) => { const c = await nc(...x); await c.addInitScript(src); return c; };
    b.newPage = async (...x) => (await b.newContext(...x)).newPage();
    return b;
  };
};
