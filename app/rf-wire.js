/* (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved. Proprietary - see LICENSE. */
/* v11.12: the pages carry no code of their own. A button names an action (data-onclick="...") and only the actions listed here can run;
   the browser refuses every other script written into a page, so text that slipped into a record can never run as code.
   New button action? Add it to this list, then run: python3 tests/security/policy.py */
(function(){
'use strict';
const ACT = {
  "addPaymentEntry()": function(event){ addPaymentEntry() },
  "addRow('labour')": function(event){ addRow('labour') },
  "addRow('parts')": function(event){ addRow('parts') },
  "applyCompany(this.value)": function(event){ applyCompany(this.value) },
  "autofillCustomer()": function(event){ autofillCustomer() },
  "autofillVehicle()": function(event){ autofillVehicle() },
  "calcAll()": function(event){ calcAll() },
  "clearDamageMarks()": function(event){ clearDamageMarks() },
  "closeModal()": function(event){ closeModal() },
  "connectSheets()": function(event){ connectSheets() },
  "convertTo('INVOICE')": function(event){ convertTo('INVOICE') },
  "disconnectSheets()": function(event){ disconnectSheets() },
  "doPrint()": function(event){ doPrint() },
  "document.getElementById(\"backupFileInput\").click()": function(event){ document.getElementById("backupFileInput").click() },
  "document.getElementById('rfModal').classList.remove('on')": function(event){ document.getElementById('rfModal').classList.remove('on') },
  "document.getElementById('rpPhotoInput').click()": function(event){ document.getElementById('rpPhotoInput').click() },
  "exportFullBackup()": function(event){ exportFullBackup() },
  "exportRecordsCSV()": function(event){ exportRecordsCSV() },
  "generateCustomerStatement()": function(event){ generateCustomerStatement() },
  "importFullBackup(event)": function(event){ importFullBackup(event) },
  "manualRefresh()": function(event){ manualRefresh() },
  "markDamage(event)": function(event){ markDamage(event) },
  "navigator.clipboard&&navigator.clipboard.writeText(this.closest('.box').querySelector('input').value);toast('Copied.')": function(event){ navigator.clipboard&&navigator.clipboard.writeText(this.closest('.box').querySelector('input').value);toast('Copied.') },
  "navigator.clipboard&&navigator.clipboard.writeText(this.closest('.box').querySelector('textarea').value);toast('Copied.')": function(event){ navigator.clipboard&&navigator.clipboard.writeText(this.closest('.box').querySelector('textarea').value);toast('Copied.') },
  "newDocument()": function(event){ newDocument() },
  "onDocTypeChange()": function(event){ onDocTypeChange() },
  "promptInstall()": function(event){ promptInstall() },
  "renderRecords()": function(event){ renderRecords() },
  "return false": function(event){ return false },
  "rpAddComplaint()": function(event){ rpAddComplaint() },
  "rpAddDtc()": function(event){ rpAddDtc() },
  "rpAddPhotos(event)": function(event){ rpAddPhotos(event) },
  "rpAddRec()": function(event){ rpAddRec() },
  "rpApplySections()": function(event){ rpApplySections() },
  "rpMarkAllUnset('OK')": function(event){ rpMarkAllUnset('OK') },
  "rpSplitConcern()": function(event){ rpSplitConcern() },
  "saveRecord()": function(event){ saveRecord() },
  "setAdminPin()": function(event){ setAdminPin() },
  "sharePdf()": function(event){ sharePdf() },
  "showTab('doc')": function(event){ showTab('doc') },
  "showTab('search')": function(event){ showTab('search') },
  "showTab('sync')": function(event){ showTab('sync') },
  "showVehicleHistory()": function(event){ showVehicleHistory() },
  "this.closest('tr').remove()": function(event){ this.closest('tr').remove() },
  "this.closest('tr').remove();": function(event){ this.closest('tr').remove(); },
  "this.dataset.v=this.value": function(event){ this.dataset.v=this.value },
  "this.select()": function(event){ this.select() },
  'print()': function(){ window.print(); }
};
const ONE = {
  showTab: a => window.showTab(a), loadDoc: a => window.loadDoc(a)
};
function find(code){
  if(Object.prototype.hasOwnProperty.call(ACT, code)) return ACT[code];
  let m = /^(showTab|loadDoc)\('([^'\\]{1,120})'\)$/.exec(code); if(m) return () => ONE[m[1]](m[2]);
  m = /^removeRow\(this,'([\w-]{1,40})'\)$/.exec(code); if(m) return function(){ window.removeRow(this, m[1]); };
  console.warn('Robotik: unknown button action'); return null;
}
const KINDS = ['click', 'change', 'input', 'submit'], SEL = KINDS.map(k => '[data-on' + k + ']').join(',');
function one(e){ for(const k of KINDS){ const c = e.getAttribute('data-on' + k); if(c && !e['on' + k]){ const f = find(c); if(f) e['on' + k] = f; } } }
function wire(root){ if(root.matches && root.matches(SEL)) one(root); if(root.querySelectorAll) root.querySelectorAll(SEL).forEach(one); }
new MutationObserver(list => { for(const r of list) for(const n of r.addedNodes) if(n.nodeType === 1) wire(n); }).observe(document, {childList:true, subtree:true});
document.addEventListener('DOMContentLoaded', () => wire(document));
window.rfWire = wire;
// a print window opened by the app: its Print button and automatic printing are run from here
window.rfPop = w => { try{ w.document.querySelectorAll('[data-onclick="print()"]').forEach(b => { b.onclick = () => w.print(); }); if(w.document.querySelector('[data-autoprint]')) setTimeout(() => { try{ w.print(); }catch(e){} }, 500); }catch(e){} };
})();
