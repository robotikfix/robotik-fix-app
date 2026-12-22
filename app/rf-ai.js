/* (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved. Proprietary - see LICENSE. */
/* ===================== ROBOTIK AI v10.7 — upgraded assistant for every edition =====================
   Loaded after rf-ops (and ai-core.js). Replaces the v10.1 assistant window, keeping all of its rules:
     • managers and admins only; built-in analysis stays the default and works offline on any device;
     • the local AI (Ollama on this computer) is used only after the user ticks the consent box for the session;
     • answers show the records, manual passages and photo they came from; drafts are copy-only.
   New (adapted from awesome-llm-apps, all running on the local AI):
     📷 Photo check   — warning lights, tyres, worn parts, gauges, leaks, body damage (vision model)
     📚 Manuals        — service manuals, wiring notes, price lists and policies kept on this computer; answers cite them
     🔊 Read aloud     — the device's own voice reads the answer
     ⚙ AI settings    — models and a connection test */
(function(){
  if(typeof RAI === 'undefined') return;
  // online AI (MechSabi AI server): the signed-in team account's token (HQ, Partner or Fleet Cloud); without a sign-in the server is not used
  RAI.setAuth(async () => { try{ const C = window.RF && window.RF.Cloud; return C && C.sess ? await C.token() : null; }catch(e){ return null; } });
  let X = null;   // the app's own helpers, handed over by rf-ops each time the assistant opens
  const modal = h => X.modal(h), closeModal = () => X.closeModal(), esc = s => X.esc(s), can = l => X.can(l);
  const libAdmin = () => can('admin');
  const ICON = s => '<span aria-hidden="true">' + s + '</span> ';

  function settings(back){
    const c = RAI.cfg(), box = modal(`<h2 style="margin-top:0">⚙ MechSabi AI settings</h2>
      ${RAI.fixed ? `<p class="rf-note">This app uses the <b>MechSabi AI server</b> run by Robotik Fix (${esc(c.server)}). Nothing to install.</p>` : `<p class="rf-note">Ollama runs on this computer. Install it from ollama.com, then in a terminal run the three lines below once. Set OLLAMA_ORIGINS to this app's address (see the AI setup guide).</p>
      <pre style="white-space:pre-wrap;background:#0b1220;color:#e2e8f0;padding:10px;border-radius:10px;font-size:13px">ollama pull ${esc(c.chat)}\nollama pull ${esc(c.vision)}\nollama pull ${esc(c.embed)}</pre>`}
      <div class="field"><label for="raiSrv">AI address</label><input id="raiSrv" value="${esc(c.server)}" maxlength="120"${RAI.fixed ? ' readonly' : ''}></div>
      <div class="grid2"><div class="field"><label for="raiChat">Text model</label><input id="raiChat" value="${esc(c.chat)}" maxlength="80"></div>
      <div class="field"><label for="raiVis">Photo model</label><input id="raiVis" value="${esc(c.vision)}" maxlength="80"></div></div>
      <div class="field"><label for="raiEmb">Manuals search model</label><input id="raiEmb" value="${esc(c.embed)}" maxlength="80"></div>
      <div class="rf-tools"><button class="rf-btn green" id="raiSave">Save</button><button class="rf-btn grey" id="raiTest">Test connection</button><button class="rf-btn grey" id="raiDef">Use defaults</button><button class="rf-btn grey" id="raiBack">Back</button></div>
      <p id="raiSt" class="rf-note" role="status"></p>`);
    const q = s => box.querySelector(s), st = q('#raiSt');
    const vals = () => ({server:q('#raiSrv').value.trim(), chat:q('#raiChat').value.trim(), vision:q('#raiVis').value.trim(), embed:q('#raiEmb').value.trim()});
    q('#raiSave').onclick = () => { try{ RAI.setCfg(vals()); st.textContent = 'Saved.'; }catch(e){ st.textContent = e.message; } };
    q('#raiDef').onclick = () => { q('#raiSrv').value = RAI.DEF.server; q('#raiChat').value = RAI.DEF.chat; q('#raiVis').value = RAI.DEF.vision; q('#raiEmb').value = RAI.DEF.embed; };
    q('#raiTest').onclick = async () => { try{ RAI.setCfg(vals()); }catch(e){ st.textContent = e.message; return; } st.textContent = 'Checking…';
      const s = await RAI.status(); if(!box.isConnected) return;
      st.textContent = !s.ok ? 'Not reachable: ' + s.error + (RAI.remote() ? '. Check your internet connection, or try again later.' : '. Is Ollama running, and is this app allowed in OLLAMA_ORIGINS?') :
        'Connected. Text model ' + (s.chat ? 'ready' : 'missing') + ' · photo model ' + (s.vision ? 'ready' : 'missing') + ' · manuals model ' + (s.embed ? 'ready' : 'missing (keyword search still works)') + '.'; };
    q('#raiBack').onclick = () => back ? back() : closeModal();
  }

  async function library(back){
    const box = modal(`<h2 style="margin-top:0">📚 Manuals library</h2>
      <p class="rf-note">Service manuals, wiring notes, fluid tables, price lists or company policies. Kept on this device only and searched when you ask a question. PDFs with a text layer, or .txt / .md / .csv files.${libAdmin() ? '' : ' Only an admin can add or remove documents.'}</p>
      ${libAdmin() ? '<div class="rf-tools"><label class="rf-btn green" style="cursor:pointer">＋ Add documents<input id="raiFile" type="file" multiple accept=".pdf,.txt,.md,.csv,application/pdf,text/plain" style="display:none"></label></div>' : ''}
      <p id="raiLibSt" class="rf-note" role="status"></p><div id="raiLibList"></div>
      <div class="rf-tools"><button class="rf-btn grey" id="raiLibBack">Back</button></div>`);
    const q = s => box.querySelector(s), st = q('#raiLibSt');
    async function draw(){ let L = []; try{ L = await RAI.lib.list(); }catch(e){ st.textContent = e.message; }
      if(!box.isConnected) return;
      q('#raiLibList').innerHTML = L.map(d => `<div class="rf-row"><div class="t"><span>${esc(d.name)}</span><span class="rf-badge ${d.semantic ? 'green' : ''}">${d.semantic ? 'smart search' : 'keyword search'}</span></div>
        <div class="m">${d.chunks} passages · added ${esc(String(d.added).slice(0, 10))}${libAdmin() ? ` · <button class="rf-btn grey sm" data-rm="${esc(d.id)}">Remove</button>` : ''}</div></div>`).join('') || '<p class="rf-note">No documents yet.</p>';
      box.querySelectorAll('[data-rm]').forEach(b => b.onclick = async () => { if(!confirm('Remove this document from the library on this device?')) return; await RAI.lib.remove(b.dataset.rm); draw(); }); }
    if(q('#raiFile')) q('#raiFile').onchange = async e => {
      for(const f of [...e.target.files]){ st.textContent = 'Adding ' + f.name + '…';
        try{ const r = await RAI.lib.add(f, m => { if(box.isConnected) st.textContent = f.name + ': ' + m; });
          st.textContent = r.name + ' added — ' + r.passages + ' passages' + (r.semantic ? '.' : ' (keyword search only: the manuals model was not reachable).'); }
        catch(err){ st.textContent = f.name + ': ' + (err.message || err); } await draw(); }
      e.target.value = ''; };
    q('#raiLibBack').onclick = () => back ? back() : closeModal();
    draw();
  }

  function open(ctx){
    X = ctx; const {FLEET, tabAllowed, activeCoIdx, rfAiAllowed, rfAiTopics, rfAiRun, rfAiAnswer} = X, rfAiOpen = X.reopen;
    if(!rfAiAllowed()) return;
    RAI.init({ns:String(X.EDITION || 'rf')});
    try{ const old = localStorage.getItem(X.AI_MODEL_KEY); if(old && !localStorage.getItem('rai_' + X.EDITION + '_cfg')) RAI.setCfg({chat:old}); }catch(e){}
    const tech = !FLEET && tabAllowed('tech');
    const box = modal(`<h2 style="margin-top:0">✦ MechSabi AI</h2>
      <p class="rf-note">Answers come from your own records, your manuals library and your photos. Check before you act — the assistant drafts, it never saves, sends or changes anything.</p>
      <div class="field"><label for="rfAiMode">How to answer</label><select id="rfAiMode"><option value="rules">Built-in analysis — any device, nothing leaves it</option><option value="ollama">${esc(RAI.remote() ? 'MechSabi AI server (online)' : 'Local AI on this computer (Ollama)')}</option></select></div>
      <div id="rfAiLocal" style="display:none">
        <label class="chk" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="rfAiConsent" style="width:20px;height:20px;margin-top:2px"> <span>${RAI.remote() ? 'Send the records I can see, my question and any photo to the MechSabi AI server run by Robotik Fix, for this session. They are used only to answer and are not stored on the server. Your manuals library stays on this device; only the passages that match your question are sent.' : 'Let the local AI on this computer read the records I can see, for this session. Nothing is sent outside this computer.'}</span></label>
        <div class="rf-tools" style="align-items:center"><label class="rf-btn grey sm" style="cursor:pointer">${ICON('📷')}Photo check<input id="rfAiPhoto" type="file" accept="image/*" capture="environment" style="display:none"></label>
          <span id="rfAiPhotoInfo" class="rf-note"></span></div>
        <img id="rfAiThumb" alt="Photo to check" style="display:none;max-width:160px;max-height:120px;border-radius:10px;margin:4px 0">
      </div>
      <label class="chk" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="rfAiLib" style="width:20px;height:20px"> <span id="rfAiLibL">Search the manuals library</span></label>
      <div id="rfAiTopics" class="rf-tools"></div>
      <textarea id="rfAiInput" maxlength="2000" rows="3" placeholder="Ask a question, ask for a summary or a draft, or add a photo and ask what it shows" style="width:100%"></textarea>
      <div class="rf-tools"><button class="rf-btn green" id="rfAiAsk">Ask</button><button class="rf-btn grey" id="rfAiStop">Stop</button><button class="rf-btn grey" id="rfAiCopy">Copy answer</button>${RAI.canSpeak() ? '<button class="rf-btn grey" id="rfAiSpeak">🔊 Read aloud</button>' : ''}</div>
      <div class="rf-tools"><button class="rf-btn grey sm" id="rfAiLibBtn">📚 Manuals library</button><button class="rf-btn grey sm" id="rfAiSet">⚙ AI settings</button>${tech ? '<button class="rf-btn grey sm" id="rfAiTech">🔧 Technical assistant</button>' : ''}<button class="rf-btn grey sm" id="rfAiClose">Close</button></div>
      <p id="rfAiStatus" class="rf-note" role="status"></p><pre id="rfAiOutput" aria-live="polite" style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:0"></pre>`);
    const q = s => box.querySelector(s), input = q('#rfAiInput'), out = q('#rfAiOutput'), status = q('#rfAiStatus'), askB = q('#rfAiAsk'), modeEl = q('#rfAiMode'), consent = q('#rfAiConsent'), libEl = q('#rfAiLib');
    let history = [], busy = false, ctl = null, scope = null, photo = null;
    const sess = () => { const me = X.me(); return JSON.stringify([X.mode(), me && me.id, activeCoIdx(), rfAiTopics().map(x => x[0])]); };
    const live = () => rfAiAllowed() && scope === sess() && out.isConnected;
    const stop = () => { if(ctl) ctl.abort(); ctl = null; history = []; RAI.stopSpeak(); };
    const clearPhoto = () => { photo = null; q('#rfAiThumb').style.display = 'none'; q('#rfAiPhotoInfo').innerHTML = ''; };
    RAI.lib.size().then(n => { if(!box.isConnected) return; libEl.checked = n > 0; q('#rfAiLibL').textContent = 'Search the manuals library (' + n + ' document' + (n === 1 ? '' : 's') + ')'; }).catch(() => { libEl.disabled = true; });
    modeEl.onchange = () => { stop(); consent.checked = false; clearPhoto(); q('#rfAiLocal').style.display = modeEl.value === 'ollama' ? '' : 'none'; out.textContent = ''; status.textContent = ''; };
    consent.onchange = () => { if(!consent.checked) stop(); };
    q('#rfAiPhoto').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if(!f) return;
      try{ photo = await RAI.shrinkImage(f); const t = q('#rfAiThumb'); t.src = photo.dataUrl; t.style.display = '';
        q('#rfAiPhotoInfo').innerHTML = 'Photo added · <button class="rf-btn grey sm" id="rfAiNoPhoto">Remove</button>'; q('#rfAiNoPhoto').onclick = clearPhoto;
        if(!input.value.trim()) input.value = 'What does this photo show, and what should we do?'; }
      catch(err){ clearPhoto(); status.textContent = err.message || String(err); } };

    async function manuals(text, signal, semantic){ if(!libEl.checked) return []; try{ return await RAI.lib.search(text, {k:5, signal, semantic}); }catch(e){ if(e.name === 'AbortError') throw e; return []; } }

    async function ask(text){
      text = String(text || '').trim(); if(!text || busy || !rfAiAllowed()) return;
      busy = true; askB.disabled = true; scope = sess(); out.textContent = ''; status.textContent = 'Working…'; RAI.stopSpeak();
      try{
        if(modeEl.value === 'rules'){
          const hits = await manuals(text, null, false); if(!live()) return;
          let a = rfAiAnswer(text); const general = /^Pick one of the topics/.test(a);
          if(hits.length) a = (general ? '' : a + '\n\n') + 'From your manuals (keyword match — check the page):\n\n' + RAI.citeView(hits.slice(0, 3));
          { const sf = RAI.safety(text, a); out.textContent = a + (sf ? '\n\n' + sf.text : ''); } status.textContent = 'Built-in analysis · from your records' + (hits.length ? ' and manuals' : ''); return;
        }
        if(!consent.checked) throw new Error('Tick the box to let the local AI read your records.');
        ctl = new AbortController(); const timer = setTimeout(() => ctl && ctl.abort(), 300000), prior = history.slice(-4);
        try{
          status.textContent = libEl.checked ? 'Searching your manuals…' : 'Working…';
          const hits = await manuals(text, ctl.signal); if(!live()) return;
          const manualBlock = hits.length ? '\n\nManual passages:\n' + RAI.cite(hits) : '';
          let ans, evidence = [];
          if(photo){
            status.textContent = 'Looking at the photo…';
            ans = await RAI.chat({images:[photo.b64], signal:ctl.signal, maxTokens:500, onToken:t => { if(live()) out.textContent = t; }, messages:[{role:'system', content:RAI.PHOTO + (hits.length ? ' ' + RAI.MANUAL.replace('only ', 'also ') : '')},
              {role:'user', content:'Question: ' + text + manualBlock}]});
          } else {
            const tools = Object.fromEntries(rfAiTopics());
            if(Object.keys(tools).length){
              const plan = await RAI.chat({signal:ctl.signal, messages:[{role:'system', content:'Choose which read-only tools answer the question. Reply ONLY with a JSON array of tool ids (at most 4), or [] if none apply. Tools: ' + JSON.stringify(tools)}, ...prior, {role:'user', content:text}]});
              if(!live()) return;
              let pick = []; try{ const m = plan.match(/\[[\s\S]*?\]/); const arr = JSON.parse(m ? m[0] : '[]'); if(Array.isArray(arr)) pick = [...new Set(arr.filter(x => typeof x === 'string' && Object.prototype.hasOwnProperty.call(tools, x)))].slice(0, 4); }catch(e){}
              evidence = pick.map(k => ({tool:k, result:String(rfAiRun(k, text)).slice(0, 3500)}));
            }
            status.textContent = 'Writing the answer…';
            ans = await RAI.chat({signal:ctl.signal, maxTokens:500, onToken:t => { if(live()) out.textContent = t; }, messages:[{role:'system', content:'You are MechSabi AI, an assistant for vehicle workshops and fleets. Use ONLY the tool evidence for any business fact, figure or total. ' + (hits.length ? 'For technical facts use the numbered manual passages and cite them like [1]; if they do not cover it, say so. ' : '') + RAI.RULES + ' Be concise.'},
              ...prior, {role:'user', content:JSON.stringify({question:text, toolEvidence:evidence}) + manualBlock}]});
          }
          if(!live()) return;
          const src = [photo ? '📷 Your photo' : '', evidence.map(x => x.tool + ':\n' + x.result).join('\n\n'), hits.length ? '📚 Manuals:\n' + RAI.sources(hits) : ''].filter(Boolean).join('\n\n');
          { const sf = RAI.safety(text, ans); out.textContent = (sf ? sf.text + '\n\n' : '') + ans + '\n\n— Sources —\n' + (src || 'None (general answer).'); }
          history.push({role:'user', content:text}, {role:'assistant', content:ans.slice(0, 2500)}); history = history.slice(-4);
          status.textContent = RAI.where() + ' (' + (photo ? RAI.cfg().vision : RAI.cfg().chat) + ') · check before use';
        } finally { clearTimeout(timer); ctl = null; }
      }catch(e){ if(out.isConnected){ status.textContent = (e.name === 'AbortError' ? 'Stopped' : RAI.where() + ' not reachable: ' + (e.message || e)) + (photo ? '' : ' — built-in answer shown.');
          try{ out.textContent = photo ? '' : rfAiAnswer(text); }catch(_){ out.textContent = ''; } } }
      finally{ busy = false; askB.disabled = false; }
    }
    rfAiTopics().forEach(([k, label]) => { const b = document.createElement('button'); b.className = 'rf-btn grey sm'; b.textContent = label; b.onclick = () => { input.value = label; ask(label); }; q('#rfAiTopics').appendChild(b); });
    askB.onclick = () => ask(input.value);
    q('#rfAiStop').onclick = () => { stop(); status.textContent = 'Stopped'; };
    q('#rfAiClose').onclick = () => { stop(); closeModal(); };
    q('#rfAiCopy').onclick = async () => { try{ await navigator.clipboard.writeText(out.textContent); status.textContent = 'Copied'; }catch(e){ status.textContent = 'Select the answer and copy it by hand.'; } };
    if(q('#rfAiSpeak')) q('#rfAiSpeak').onclick = () => { try{ RAI.speak(out.textContent.split('\n— Sources —')[0]); }catch(e){ status.textContent = e.message; } };
    q('#rfAiLibBtn').onclick = () => { stop(); library(rfAiOpen); };
    q('#rfAiSet').onclick = () => { stop(); settings(rfAiOpen); };
    if(q('#rfAiTech')) q('#rfAiTech').onclick = () => { stop(); closeModal(); X.openTech(); };
    return box;
  }
  window.RFAI = {open, library:b => library(b), settings:b => settings(b)};
})();
