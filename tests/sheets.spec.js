// v10.9 SERVICE SHEETS: brake resurfacing, tyres/balancing/TPMS, 3D alignment and alloy wheel refurbishment —
// results worked out, sheets on the job, printable reports, Workshop → Service sheets and the tyre hotel.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox']});
  const ctx = await browser.newContext({viewport:{width:1280, height:900}}); await ctx.addInitScript(() => { sessionStorage.setItem('rf_co_robotik', '0'); sessionStorage.setItem('rf_start', 'doc'); });
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if(m.type() === 'error' && !/html2pdf|Failed to load resource|ERR_|sw\.js|version\.json|Content Security Policy/i.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept());
  const URL = process.env.RF_URL || 'http://localhost:8080/index.html';
  await page.goto(URL); await page.waitForTimeout(800);
  const step = async (n, fn) => { try{ await fn(); console.log('✓', n); }catch(e){ console.log('✗', n, e.message.split('\n')[0].slice(0, 300)); errors.push(n); } };
  const c = async s => { await page.click(s); await page.waitForTimeout(250); };
  await page.evaluate(() => {
    const t = new Date().toLocaleDateString('en-CA');
    setDocsLocal([{id:'jc9', type:'JOB CARD', docNo:'JC-901', date:t, status:'Sent', custName:'Mr Tayo', custPhone:'0803', vehReg:'LND 901 XY', vehMakeModel:'Lexus RX350', parts:[], labour:[], companyIdx:0, savedAt:new Date().toISOString()}]);
    RF.Store.saveSetting({lowTread:4, maxRunout:0.05});
  });
  await page.reload(); await page.waitForTimeout(900);
  const openJob = async () => { await page.evaluate(() => { loadDoc('jc9'); showTab('doc'); }); await page.waitForTimeout(700); };
  const fill = async (i, k, v) => { const sel = `#rfModal [data-r="${i}"][data-k="${k}"]`; const t = await page.getAttribute(sel, 'type'); if(t === 'checkbox'){ if(v) await page.check(sel); } else if(await page.$eval(sel, e => e.tagName) === 'SELECT') await page.selectOption(sel, v); else await page.fill(sel, String(v)); };

  await step('1. the job status box offers the four sheets', async () => {
    await openJob(); const t = await page.textContent('#wsBox'); if(!/Service sheets/.test(t) || !/Brake resurfacing/.test(t) || !/Tyres/.test(t) || !/3D wheel alignment/.test(t) || !/Alloy wheel refurbishment/.test(t)) throw new Error(t);
  });
  await step('2. brake sheet: below minimum = replace; run-out over the limit flagged; a good disc passes with the cut shown', async () => {
    await c('[data-wsn=brake]');
    await fill(0, 'before', 25.6); await fill(0, 'after', 25.1); await fill(0, 'min', 24); await fill(0, 'roA', 0.02);
    await fill(1, 'before', 24.4); await fill(1, 'after', 23.8); await fill(1, 'min', 24);
    await fill(2, 'before', 10.5); await fill(2, 'after', 10.2); await fill(2, 'min', 9); await fill(2, 'roA', 0.09);
    const r = await page.$$eval('#rfModal .ws-res', a => a.map(x => x.textContent));
    if(!/Pass \(−0\.5 mm\)/.test(r[0]) || !/Below minimum — replace/.test(r[1]) || !/Run-out above 0\.05 mm/.test(r[2]) || r[3] !== '') throw new Error(JSON.stringify(r));
    await c('#rfModal #wsAdd'); const rows = await page.$$eval('#rfModal [data-lbl]', a => a.length); if(rows !== 5) throw new Error('rows ' + rows);
    await page.fill('#rfModal [data-lbl="4"]', 'Partner disc A'); await c('#wsS');
    const s = await page.evaluate(() => RF.Store.list('wsheet')[0]); if(s.type !== 'brake' || s.bad !== 2 || s.rows.length !== 3 || s.rootId !== 'jc9' || s.vehReg !== 'LND 901 XY') throw new Error(JSON.stringify(s).slice(0, 300));
  });
  await step('3. tyre sheet: low tread, old DOT and a weak TPMS battery are advised; tyre hotel recorded', async () => {
    await c('[data-wsn=tyre]');
    await fill(0, 'brand', 'Michelin'); await fill(0, 'size', '235/55R19'); await fill(0, 'dot', '0218'); await fill(0, 'tread', 3); await fill(0, 'batt', 'Low battery');
    await fill(1, 'brand', 'Michelin'); await fill(1, 'dot', '1225'); await fill(1, 'tread', 7); await fill(1, 'act', 'Fitted + balanced'); await fill(1, 'wIn', 25); await fill(1, 'wOut', 15);
    const r = await page.$$eval('#rfModal .ws-res', a => a.map(x => x.textContent));
    if(!/tread 3 mm \(below 4\)/.test(r[0]) || !/years old/.test(r[0]) || !/TPMS low battery/.test(r[0]) || r[1] !== 'OK') throw new Error(JSON.stringify(r));
    await page.selectOption('#rfModal [data-x=stored]', 'Yes'); await page.fill('#rfModal [data-x=rack]', 'Rack B2'); await page.fill('#rfModal [data-x=storedQty]', '4'); await c('#wsS');
  });
  await step('4. alignment sheet: out of specification after is flagged, in specification passes', async () => {
    await c('[data-wsn=align]');
    for(const [k, v] of [['cMin', -1.2], ['cMax', 0.2], ['tMin', -0.05], ['tMax', 0.15]]) await page.fill(`#rfModal [data-x=${k}]`, String(v));
    await fill(0, 'cB', -1.8); await fill(0, 'cA', -0.6); await fill(0, 'tB', 0.4); await fill(0, 'tA', 0.05);
    await fill(1, 'cB', -0.2); await fill(1, 'cA', 0.5); await fill(1, 'tB', -0.3); await fill(1, 'tA', 0.1);
    await page.selectOption('#rfModal [data-x=centred]', 'Yes');
    const r = await page.$$eval('#rfModal .ws-res', a => a.map(x => x.textContent));
    if(r[0] !== 'In specification' || !/Out of specification after: camber/.test(r[1])) throw new Error(JSON.stringify(r));
    await c('#wsS');
  });
  await step('5. wheel sheet: a crack not welded is flagged; save & print gives the report', async () => {
    await c('[data-wsn=wheel]');
    await fill(0, 'size', '18 × 8'); await fill(0, 'damage', 'Bend'); await fill(0, 'str', true); await fill(0, 'roA', 0.3); await fill(0, 'qc', 'Pass');
    await fill(1, 'damage', 'Crack'); await fill(1, 'str', true);
    const r = await page.$$eval('#rfModal .ws-res', a => a.map(x => x.textContent)); if(r[0] !== 'Pass' || r[1] !== 'Crack not welded') throw new Error(JSON.stringify(r));
    await page.evaluate(() => { window.__p = ''; window.open = () => ({document:{write(h){ window.__p += h; }, close(){}}, print(){}, focus(){}}); });
    await c('#wsP'); await page.waitForTimeout(300); const p = await page.evaluate(() => window.__p);
    if(!/ALLOY WHEEL REFURBISHMENT REPORT/.test(p) || !/LND 901 XY/.test(p) || !/Crack not welded/.test(p) || !/18 × 8/.test(p)) throw new Error(p.slice(0, 300));
  });
  await step('6. the job shows its four sheets with what to advise; a sheet reopens with its readings', async () => {
    await openJob(); const t = await page.textContent('#wsBox'); if((t.match(/to advise/g) || []).length !== 4 || !/2 to advise/.test(t)) throw new Error(t);
    const n = await page.$$eval('#wsBox [data-wse]', a => a.length); if(n !== 4) throw new Error('sheets ' + n);
    await page.click('#wsBox [data-wse]'); await page.waitForTimeout(300); const v = await page.inputValue('#rfModal [data-r="0"][data-k="before"]'); if(v !== '25.6') throw new Error(v); await c('#wsX');
  });
  await step('7. Workshop → Service sheets: month figures, tyre hotel and the list', async () => {
    await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(300); await c('[data-seg=workshop][data-k=sheets]');
    const t = (await page.textContent('#wsBody')).replace(/\s+/g, ' ');
    if(!/Discs \/ drums this month ?3/.test(t) || !/Below minimum \(replace\) ?1/.test(t) || !/Alignments this month ?1/.test(t) || !/Wheels refurbished ?2/.test(t) || !/Tyre hotel ?4/.test(t) || !/Rack B2/.test(t)) throw new Error(t.slice(0, 600));
    await page.selectOption('#wsT', 'align'); await page.waitForTimeout(300); const n = await page.$$eval('#wsBody [data-wsp]', a => a.length); if(n !== 1) throw new Error('filter ' + n);
  });
  await step('8. AC sheet: vent above 10 °C after is flagged; refrigerant charged counts in the month figures', async () => {
    await openJob(); await c('[data-wsn=ac]'); await fill(0, 'vent', 22); await fill(1, 'lp', 35); await fill(1, 'hp', 220); await fill(1, 'vent', 14);
    await page.selectOption('#rfModal [data-x=gas]', 'R134a'); await page.fill('#rfModal [data-x=charged]', '0.65');
    const r = await page.$$eval('#rfModal .ws-res', a => a.map(x => x.textContent)); if(r[0] !== 'Recorded' || !/Vent 14 °C — above 10 °C/.test(r[1])) throw new Error(JSON.stringify(r));
    await c('#wsS'); await page.evaluate(() => showTab('workshop')); await page.waitForTimeout(300); await c('[data-seg=workshop][data-k=sheets]');
    if(!/Refrigerant charged \(kg\)\s*0\.65/.test(await page.textContent('#wsBody'))) throw new Error('kg');
  });
  await step('9. paint sheet: outsourced painting without a cost is flagged', async () => {
    await openJob(); await c('[data-wsn=paint]'); await fill(0, 'damage', 'Dent'); await fill(0, 'work', 'Repair + paint');
    await page.selectOption('#rfModal [data-x=outsourced]', 'Yes'); await page.dispatchEvent('#rfModal [data-x=outsourced]', 'change');
    let r = await page.$$eval('#rfModal .ws-res', a => a.map(x => x.textContent)); if(!/Outsourced — enter the cost/.test(r[0])) throw new Error(JSON.stringify(r));
    await page.fill('#rfModal [data-x=outCost]', '45000'); await fill(0, 'done', true); r = await page.$$eval('#rfModal .ws-res', a => a.map(x => x.textContent)); if(r[0] !== 'Done') throw new Error(JSON.stringify(r)); await c('#wsS');
  });
  await step('10. aligner CSV export is read into the alignment sheet (before and after, per wheel)', async () => {
    await openJob(); await c('[data-wsn=align]');
    const csv = 'Robotik test aligner export\nWheel;Camber initial;Camber final;Toe initial;Toe final\nFL;-1,80;-0,55;0,40;0,05\nFront Right;-0.20;-0.50;-0.30;0.08\nRR;-1.1;-1.0;0.2;0.1\n';
    await page.setInputFiles('#wsFile', {name:'aligner.csv', mimeType:'text/csv', buffer:Buffer.from(csv)}); await page.waitForTimeout(500);
    const v = await page.evaluate(() => [...['cB', 'cA', 'tB', 'tA']].map(k => document.querySelector(`#rfModal [data-r="0"][data-k="${k}"]`).value).concat([document.querySelector('#rfModal [data-r="3"][data-k="cA"]').value, document.querySelector('#rfModal #wsFiles').textContent]));
    if(v.slice(0, 5).join('|') !== '-1.80|-0.55|0.40|0.05|-1.0' || !/aligner\.csv/.test(v[5])) throw new Error(JSON.stringify(v));
    await c('#wsS'); const f = await page.evaluate(() => RF.Store.list('wsheet').find(x => x.type === 'align' && (x.files || []).length).files[0]); if(!/Camber initial/.test(f.text)) throw new Error('raw text not kept');
  });
  await step('11. a photo of a machine printout is attached (kept on this device without the cloud) and listed on the report', async () => {
    await openJob(); await c('[data-wsn=tyre]'); await fill(0, 'brand', 'Bridgestone');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await page.setInputFiles('#wsFile', {name:'balancer.png', mimeType:'image/png', buffer:png}); await page.waitForTimeout(500);
    await page.evaluate(() => { window.__p = ''; window.open = () => ({document:{write(h){ window.__p += h; }, close(){}}, print(){}, focus(){}}); }); await c('#wsP'); await page.waitForTimeout(300);
    const r = await page.evaluate(() => [window.__p, (RF.Store.list('wsheet').find(x => (x.files || []).some(f => f.name === 'balancer.png')) || {}).files]);
    if(!/Machine report attached:.*balancer\.png/.test(r[0]) || !/^data:image\/png/.test(r[1][0].data)) throw new Error(JSON.stringify(r).slice(0, 200));
  });
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'NO ERRORS');
  await browser.close(); process.exit(errors.length ? 1 : 0);
})();
