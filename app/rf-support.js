/* (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved. Proprietary software - see https://robotikfix.github.io/robotik-fix-app/legal/licence.html */
/* ROBOTIK SUPPORT: the help-and-support playbook shared by every Robotik app. Works offline; sends nothing by itself.
   RFSupport.open({app:'fleet', version:'11.7.1', lang:'en', legal:'../legal/', info:() => [['Mode', 'Fleet Cloud']], topic:'sync', staff:false, onLog:fn})
   The same file is copied into MotaMi (mygarage). Keep the response times equal to legal/support.html. */
(function(){
'use strict';
var WA = '2348032516258', TEL = '0803 251 6258';
var NAMES = {hq:'Robotik Fix workshop app', garage:'AikiPro', partner:'AikiBridge', sme:'AikiBridge SME', fleet:'WakaFleet', 'fleet-global':'WakaFleet Global', ac:'CoolKampe', motami:'MotaMi'};
var PRI = [
  ['P1', 'Critical', 'Nobody can work, records cannot be saved, or information may have leaked', '1 hour, every day 7am–10pm', '4 hours'],
  ['P2', 'High', 'A main job fails for many people and there is no other way to do it', '4 working hours', '2 working days'],
  ['P3', 'Normal', 'Something is wrong but you can still work, or only one person is affected', '1 working day', 'Next app update'],
  ['P4', 'Question', 'How do I…, training, prices, refunds or an idea', '2 working days', 'Agreed with you']];
var PRI_PCM = {P1:'Everything stop, or person details don leak', P2:'Big wahala: plenty people no fit work', P3:'Something no correct but work dey go', P4:'I get question or I want refund'};
/* topics: id, apps ('*' = all), title, steps by app, priority, search words, Pidgin [title, steps] */
var A = 'hq garage partner sme fleet fleet-global', CL = A + ' motami';
var T = [
 ['update', '*', 'The app is old, blank or will not open', {
   def:['Check that the phone has internet, then close the app fully and open it again.', 'Open Setup, then under “Install the app” press “Refresh & update app”. Your records stay on the phone.', 'Still blank? Open the same address in Chrome (Android) or Safari (iPhone).', 'Do not clear the browser\'s data or remove the app until you have a backup. That can erase records kept only on this phone.'],
   ac:['Check that the phone has internet, then close CoolKampe and open it again.', 'Still old? Open the same address in Chrome (Android) or Safari (iPhone).', 'If you are in the middle of a job, share or copy the report before you clear anything.'],
   motami:['Check that the phone has internet, then close MotaMi fully and open it again.', 'If “Update ready” shows, press it.', 'Do not clear the browser\'s data or remove the app until you have a backup. That can erase your records.']}, 'P2', 'white screen crash stuck loading version install',
   ['App old, blank or e no gree open', ['Check say data dey your phone. Close the app well well, open am again.', 'Go Setup, press “Refresh & update app”. Your records go still dey.', 'No clear browser data and no delete the app if you never save backup. Your records fit loss.']]],
 ['signin', CL, 'I cannot sign in or I forgot my password', {
   def:['Check the email address for spaces and spelling. Passwords count capital letters.', 'Press “Forgot password?” under the sign-in button. We email you a link to choose a new one. Look in Spam too.', 'If it says you are waiting for approval, ask your company\'s admin to open Team, then Users, and switch you on.', 'If your company uses two-step sign-in, use the six-digit code from your authenticator app. If you lost that phone, contact support.', 'We never ask for your password or code. Do not send them to anyone, including us.'],
   motami:['The PIN opens the app on this phone. The email and password are for the cloud. They are different.', 'Forgot the cloud password? Press “Forgot password?” on the sign-in screen and follow the emailed link.', 'Forgot the backup password? Use your recovery code. We cannot open your backup for you.', 'Forgot the PIN? The only way in is to erase that profile and restore it from a backup. Try every PIN you may have used first.', 'We never ask for your password, PIN or code.']}, 'P2', 'login password pin code locked approval two-step mfa',
   ['I no fit sign in / I forget password', ['Check your email well: no space, spelling correct.', 'Press “Forgot password?”. We go send link to your email. Check Spam too.', 'No give anybody your password or code. We no go ever ask you.']]],
 ['sync', CL, 'Records are missing or not showing on another phone', {
   def:['Check the internet on both phones, then open the app on each one and wait a minute.', 'Open Setup and look at “Sync check”. It says how many changes are waiting to send.', 'If changes are waiting, stay online with the app open until it says everything is sent. Do not sign out.', 'Check that both people are signed in to the same company and branch, and that no filter or date is hiding the record.', 'If the app is not connected to a team database, records stay on the phone where they were typed.'],
   motami:['MotaMi keeps records on the phone where you typed them. They do not appear on another phone by themselves.', 'To move them, back up on the old phone and restore on the new one, or turn on cloud backup.', 'Check that you are in the right profile and looking at the right vehicle.']}, 'P2', 'sync lost data disappeared another phone waiting branch',
   ['Records lost or e no show for other phone', ['Put data on for the two phones, open the app, wait small.', 'Go Setup, check “Sync check”. If something dey wait, leave the app open with data.', 'No sign out until e say everything don send.']]],
 ['backup', CL, 'Save a backup or move to a new phone', {
   def:['Do this every week if your records are kept only on this phone.', 'In WakaFleet and AikiBridge open Setup, then Privacy & data, then “Download everything”. In AikiPro and the workshop app open “Change Log & Sync”, then Backup.', 'Send the file to yourself or save it on a computer. It holds customer details, so keep it private.', 'On the new phone, open the app and restore the file from the same place, or sign in to your team database.'],
   motami:['Press “Back up now”, or turn on cloud backup.', 'Keep the backup password and recovery code somewhere safe, not on the same phone.', 'On the new phone, install MotaMi and restore the file, or sign in and restore from the cloud.']}, 'P3', 'export restore new phone download excel',
   ['How to save my records / change phone', ['Do am every week. Go Setup, enter Privacy & data, press “Download everything”.', 'Send the file to yourself. Customer details dey inside, so keep am private.', 'For new phone, open the app and bring back the file.']]],
 ['share', '*', 'A PDF, print or WhatsApp message will not go', {
   def:['For WhatsApp, the number must start with 0 or the country code, with no letters.', 'If nothing opens, allow pop-ups for the app in the browser and check that WhatsApp is installed.', 'If the PDF fails, choose Print, then “Save as PDF”.', 'If the text runs off the page, choose A4 paper and 100% scale.']}, 'P3', 'pdf print invoice whatsapp send share popup'],
 ['camera', '*', 'Camera, photo, microphone or location is blocked', {
   def:['Open the phone\'s Settings, then Apps, then your browser or this app, then Permissions.', 'Allow only what you need: Camera, Microphone or Location.', 'Close the app and open it again.', 'You can always type the details instead. The app works without these permissions.']}, 'P3', 'camera microphone gps location permission photo'],
 ['pinlock', 'fleet fleet-global', 'A driver\'s PIN is locked or a driver cannot open the app', {
   def:['Wait a few minutes, then try again. The PIN locks after several wrong tries.', 'An admin can open Setup, then “Audit trail & backups”, find the driver and press Unlock.', 'If the driver has a new phone, sign in once with email and password while online, then set the PIN again.', 'A driver who cannot open the app should still check the vehicle on paper before driving.']}, 'P2', 'driver pin unlock check'],
 ['gps', 'fleet fleet-global', 'GPS positions or trips are missing', {
   def:['Open Setup and check that GPS tracking is on and the vehicle has a tracker or phone linked to it.', 'For phone tracking, the app must stay open with location allowed. Phones pause it to save battery.', 'For a tracker box, check with the tracker company that it is reporting.', 'Drivers must be told in writing before you switch tracking on.']}, 'P3', 'tracking tracker position map'],
 ['fuel', 'fleet fleet-global motami', 'A fuel price or cost looks wrong', {
   def:['Check the litres, the amount and the odometer you typed. One extra zero is the usual cause.', 'Station prices are the last ones reported. The pump price is the right one, so type what you paid.', 'Correct the record. The totals follow it.']}, 'P3', 'fuel price litres diesel petrol station'],
 ['code', 'partner sme', 'My partner code is refused or my order did not reach you', {
   def:['Type the code exactly as we sent it, with the dash. It is personal to your garage.', 'Check the internet, then open the order and check that it was sent.', 'If your credit is paused, a bill is more than 7 days late. Pay it or call us to agree a date.', 'If the car is already on the way, call us as well.']}, 'P2', 'partner code order credit send job',
   ['My garage code no gree / una never see my job', ['Type the code exactly as we send am, with the dash.', 'Check data, then open the job, see whether e don send.', 'If your credit stop, one bill don pass 7 days. Pay am or call us make we talk.', 'If the car don dey road, call us join.']]],
 ['reading', 'ac', 'The diagnosis does not match the car', {
   def:['Check the refrigerant type and the outside temperature you entered. They change every normal range.', 'Check that the gauge hoses are fully connected and the needles rest at zero.', 'Take the readings again with the engine and blower running as the app asks.', 'The result is a guide. Confirm it with the test shown under “How to test” before you buy a part.']}, 'P3', 'gauge pressure reading wrong fault'],
 ['booking', 'motami', 'A booking, delivery or payment has a problem', {
   def:['Look at the booking under My bookings. You can cancel it there while it is Requested or Confirmed.', 'If money left your account but the booking is not marked paid, wait 15 minutes and refresh. Do not pay twice.', 'If you were charged twice, the second charge is refunded automatically.', 'For poor work or a refund, press the button below and give the payment reference.']}, 'P2', 'paystack payment refund booking cancel delivery'],
 ['wrong', A, 'A total, balance or report looks wrong', {
   def:['Check the dates and the branch chosen at the top of the report.', 'Look for a payment recorded twice, or an invoice still marked as a quotation.', 'Open the record and correct it.', 'If it is still wrong, send us the document number and what you expected. Do not send your customers\' details.']}, 'P3', 'report total balance vat invoice profit'],
 ['ai', '*', 'The AI gave a wrong or strange answer', {
   def:['AI can be wrong. Check it with a qualified technician before any repair.', 'Ask again with the make, model, year and the exact fault code.', 'If it said something unsafe or offensive, copy the answer and send it to us.']}, 'P3', 'mechsabi assistant answer wrong'],
 ['refund', '*', 'Refund, billing or cancelling a paid service', {
   def:['Find the receipt or payment reference and the date.', 'Press the button below and say what you paid for, how much, and why you want the money back.', 'We confirm we have it within 2 working days and decide within 5 working days. An approved refund goes back the way you paid within 10 working days.'],
   link:['Payment and refund policy', 'refunds.html']}, 'P4', 'money refund cancel subscription price charge licence',
   ['Refund or bill matter', ['Find your receipt and the date.', 'Press the button below. Tell us wetin you pay for, how much, and why you want am back.', 'We go answer within 2 working days and decide within 5. If e okay, money go enter within 10 working days.']]],
 ['breach', '*', 'Lost phone, stolen login or leaked information', {
   def:['Act now. Do not wait to be sure.', 'Change the password from another phone. If you use a team database, ask the admin to open Team, then Users, and switch that person off.', 'Press “Report it now” below. Say what was lost, when, and whose information was on it.', 'Do not delete anything. We may need it to find out what happened.', 'If it is your company\'s information, your company must decide whether to tell the Nigeria Data Protection Commission within 72 hours. We will help.'],
   motami:['Act now. Do not wait to be sure.', 'From another phone or computer, change your email password and your MotaMi cloud password.', 'If the lost phone had no PIN on MotaMi, treat the papers on it as seen by someone else.', 'Press “Report it now” below and tell us what was lost and when.'],
   link:['Cyber liability and security', 'cyber.html']}, 'P1', 'hacked stolen phone breach leak lost security',
   ['Phone loss, person steal login, or details leak', ['Do am now, no wait.', 'Use another phone change your password.', 'Press “Report am now”. Tell us wetin loss, when, and who get the details.', 'No delete anything.']]],
 ['delete', '*', 'Delete my account, or see or correct my information', {
   def:['To delete your account, open “Delete my account or my information” below and follow the steps. You do not need to reinstall anything.', 'If a company or garage uses this app and holds your details, ask them first. They decide.', 'For what Robotik Fix holds, press the button below and say: see, correct or delete.', 'It is free and we answer within 30 days.', 'To erase what is on this phone, save a backup first.'],
   link:['Delete my account or my information', 'delete-account.html']}, 'P4', 'privacy delete account data rights copy close remove']
];
/* Robotik staff only (workshop app): how to run the support desk */
var STAFF = [
 ['1. Answer and sort (first 5 minutes)', ['Reply with the reference number, your name and the time you will come back.', 'Give it a priority: P1 nobody can work or data may have leaked; P2 a main job fails for many; P3 there is another way; P4 question, price or refund.', 'Log it with the button below, so the next person can continue.', 'If two or more customers report the same thing within an hour, treat it as P1.']],
 ['2. Find the cause', ['Ask: which app and version, which screen, what they expected, what happened, one phone or all, since when.', 'Try the steps in this playbook on your own phone first. Ask for a screenshot with customer details covered.', 'Check that app.robotikfix.com and mygarage.robotikfix.com open. If none opens, it is the server: P1.', 'Never ask for a password, PIN, code or card number. Never open a company\'s records without its written permission.']],
 ['3. Solve or pass on', ['Solved: say what was wrong and what you did in one or two lines, and ask them to confirm. Then close the log.', 'Not solved in half the target time: pass it to the technical lead with everything you know. The customer should not repeat it.', 'P1 not solved in 2 hours: call the owner. Tell the customers what still works (the apps work offline).', 'Update the customer at least once a day (P1: every hour), even if there is no news.']],
 ['4. Suspected data breach (first hour)', ['Write down the time you learned of it. The 72-hour clock to the Data Protection Commission starts when we become aware.', 'Contain it: switch off the account, sign it out everywhere, change the exposed key or password. Do not delete logs.', 'Call the owner at once. Only the owner speaks to regulators, clients and the press.', 'Within 48 hours of confirming it, tell every client affected: what happened, whose information, what we did, what they should do.', 'Report cyber attacks to ngCERT (cert.gov.ng) within 72 hours as well. Record everything in the incident log.']],
 ['5. Refund request', ['Find the payment. Check the amount, date, customer and what was delivered.', 'Charged twice, or not delivered: refund in full. Cancelled before work started: refund less only the real cost already spent, and show the figure.', 'One person asks, another approves. Never approve your own request. Pay back the same way it was paid.', 'Answer within 2 working days, decide within 5, pay within 10. Never answer “no refund after payment”: Nigerian courts have ruled that unlawful.']],
 ['6. Privacy request', ['Check who is asking: call back on the number we already have.', 'If the information belongs to a garage or fleet, send the person to that company and tell the company.', 'If it is ours: see, correct or delete it within 30 days, free. Keep only what tax law requires.']]
];
var R = [
 ['First reply', 'Hello {name}, this is {me} from Robotik support. I have your message, reference {ref}. I am looking at it now and will come back to you by {time}. If anything changes, reply here.'],
 ['Solved', 'Hello {name}, reference {ref} is fixed. The cause was {cause}. Please open the app again and tell me if it is working for you. Thank you for telling us.'],
 ['Service problem', 'Hello, some users cannot reach {app} online right now. We started work on it at {time}. You can keep working: the app saves on your phone and sends when the service returns. Next update by {next}.'],
 ['Refund decision', 'Hello {name}, about your refund request {ref}: we have approved ₦{amount}. It will return the way you paid within 10 working days. If it has not arrived by {date}, reply here.']
];
var UI = {en:{h:'Help & support', find:'What is the problem?', none:'No answer here for that. Press Contact support and we will help.', contact:'Contact support', report:'Report it now', leak:'Report a lost phone or leak', still:'Not solved? Contact support', msg:'What happened?', ph:'Which screen, what you expected, what happened', how:'How serious is it?', inc:'Add app details (helps us fix it faster)', see:'This is what will be sent:', use:'We use this only to answer you and fix the problem. Nothing is sent until you press send yourself. Do not include passwords, card numbers or your customers\' details.', wa:'Send on WhatsApp', em:'Share another way', cp:'Copy', copied:'Copied.', need:'Tell us what happened first.', times:'How fast we answer', esc:'Not happy with our answer?', close:'Close', back:'‹ All topics', call:'Or call'},
 pcm:{h:'Help', find:'Wetin be the wahala?', none:'We no get answer for that one here. Press Contact support, we go help you.', contact:'Contact support', report:'Report am now', leak:'Phone loss or details leak', still:'E never work? Contact support', msg:'Wetin happen?', ph:'Which page, wetin you want do, wetin happen', how:'How serious e be?', inc:'Add app details (e go help us fix am quick)', see:'Na this we go receive:', use:'We go use am only to answer you and fix the wahala. Nothing go until you press send yourself. No put password, card number or your customer details.', wa:'Send am for WhatsApp', em:'Share another way', cp:'Copy', copied:'E don copy.', need:'First tell us wetin happen.', times:'How quick we dey answer', esc:'Our answer no sweet you?', close:'Close', back:'‹ All topics', call:'Or call'}};
var CSS = '#rfSup{border:0;padding:0;width:min(640px,100%);max-width:100%;max-height:100%;height:100%;margin:auto;background:#fff;color:#1f2533;font:16px/1.5 -apple-system,"Segoe UI",Roboto,Arial,sans-serif;color-scheme:light;overflow:auto;overscroll-behavior:contain;text-align:left}@media(min-width:660px){#rfSup{height:auto;max-height:92vh;border-radius:14px}}#rfSup::backdrop{background:rgba(15,23,42,.55)}#rfSup *{box-sizing:border-box;letter-spacing:normal;text-transform:none}' +
 '#rfSup .sh{position:sticky;top:0;z-index:2;background:#1F3864;color:#fff;display:flex;align-items:center;gap:10px;padding:10px 14px;padding-top:max(10px,env(safe-area-inset-top))}#rfSup .sh h2{margin:0;font-size:20px;line-height:1.25;flex:1;color:#fff;background:none;border:0;padding:0}#rfSup .sb{padding:14px 14px calc(28px + env(safe-area-inset-bottom))}' +
 '#rfSup h3{font-size:17px;color:#1F3864;margin:22px 0 8px;background:none;border:0;padding:0}#rfSup p{margin:0 0 10px;font-size:16px;color:inherit}#rfSup p.n,#rfSup .n{font-size:14px;color:#4b5563}#rfSup a{color:#1b4fae;text-decoration:underline}' +
 '#rfSup button{font:inherit;font-weight:600;min-height:46px;border-radius:10px;border:1px solid #1F3864;background:#fff;color:#1F3864;padding:9px 14px;cursor:pointer;width:auto;margin:0}#rfSup button.p{background:#1F3864;color:#fff}#rfSup button.w{background:#0b6b34;border-color:#0b6b34;color:#fff}#rfSup button.r{background:#a61b1b;border-color:#a61b1b;color:#fff}#rfSup .sh button{background:#1F3864;border-color:#fff;color:#fff}' +
 '#rfSup .bt{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}#rfSup .bt button{flex:1 1 150px}#rfSup label{display:block;font-weight:600;margin:14px 0 4px;font-size:16px;color:#1f2533}#rfSup input[type=search],#rfSup textarea{width:100%;font:inherit;font-size:16px;padding:10px 12px;border:1px solid #6b7280;border-radius:10px;background:#fff;color:#1f2533;margin:0}#rfSup textarea{min-height:96px;resize:vertical}#rfSup ::placeholder{color:#5b6475;opacity:1}' +
 '#rfSup details{border:1px solid #d5dbe6;border-radius:10px;margin:0 0 8px;background:#fff}#rfSup summary{cursor:pointer;padding:12px 14px;font-weight:600;color:#1f2533;min-height:46px}#rfSup details>div{padding:0 14px 12px}#rfSup ol,#rfSup ul{margin:0 0 10px;padding-left:22px}#rfSup li{margin:6px 0}' +
 '#rfSup .o{display:flex;gap:10px;align-items:flex-start;font-weight:400;margin:0;padding:10px 0;border-bottom:1px solid #e5e7eb;min-height:44px}#rfSup .o input{width:20px;height:20px;margin:2px 0 0;flex:none}#rfSup .o b{display:block}#rfSup fieldset{border:0;padding:0;margin:14px 0 0}#rfSup legend{font-weight:600;padding:0}#rfSup pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f5f9;border-radius:10px;padding:10px 12px;font-size:14px;line-height:1.5;font-family:inherit;margin:0 0 10px;color:#1f2533}' +
 '#rfSup :focus-visible{outline:3px solid #1d4ed8;outline-offset:2px}#rfSup .sh :focus-visible{outline-color:#fff}#rfSup [hidden]{display:none!important}#rfSup .msg{min-height:22px;font-weight:600;color:#0b6b34}#rfSup .msg.e{color:#a61b1b}';
var d = null, O = {}, L = 'en', ref = '', opener = null;
function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){ return {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]; }); }
function t(k){ return (UI[L] || UI.en)[k] || UI.en[k]; }
function lnk(f, x){ return '<a href="' + esc((O.legal || 'https://app.robotikfix.com/legal/') + f) + '" target="_blank" rel="noopener">' + esc(x) + '</a>'; }
function newRef(){ var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = new Uint8Array(4), x = new Date(); crypto.getRandomValues(b);
  return 'RS-' + String(x.getFullYear()).slice(2) + ('0' + (x.getMonth() + 1)).slice(-2) + ('0' + x.getDate()).slice(-2) + '-' + [].map.call(b, function(v){ return abc[v % abc.length]; }).join(''); }
function topics(app){ return T.filter(function(x){ return x[1] === '*' || (' ' + x[1] + ' ').indexOf(' ' + app + ' ') >= 0; }); }
function pick(x){ var p = L === 'pcm' && x[6]; return {title:p ? p[0] : x[2], steps:p ? p[1] : (x[3][O.app] || x[3].def), link:x[3].link, pri:x[4], words:x[5] + ' ' + x[2] + (x[6] ? ' ' + x[6][0] : '')}; }
function details(){
  var ua = navigator.userAgent, m = function(re){ return (ua.match(re) || [])[1] || ''; }, os = /iPhone|iPad/.test(ua) ? 'iPhone or iPad' : /Android/.test(ua) ? 'Android ' + m(/Android (\d+)/) : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Other',
    br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\//.test(ua) ? 'Opera' : /Firefox/.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome ' + m(/Chrome\/(\d+)/) : /Safari/.test(ua) ? 'Safari' : 'Other';
  var r = [['App', (NAMES[O.app] || O.app) + (O.version ? ' ' + O.version : '')], ['Device', os.trim() + ', ' + br], ['Internet', navigator.onLine ? 'online' : 'offline']], x = [];
  try{ x = (O.info && O.info()) || []; }catch(e){}
  return r.concat(x.filter(function(i){ return i && i[1] !== '' && i[1] != null; }));
}
function q(s){ return d.querySelector(s); }
function all(s, fn){ [].forEach.call(d.querySelectorAll(s), fn); }
function say(m, bad){ var e = q('#rfSupMsg'); if(e){ e.textContent = m; e.className = 'msg' + (bad ? ' e' : ''); } }
function paint(html, focus){ d.innerHTML = '<div class="sh"><h2 id="rfSupH" tabindex="-1">' + esc(t('h')) + '</h2><button type="button" data-x="1">' + esc(t('close')) + '</button></div><div class="sb">' + html + '</div>';
  d.scrollTop = 0; q('[data-x]').onclick = close; var f = q(focus) || q('#rfSupH'); f.focus({preventScroll:true}); }
function home(focusId){
  var list = topics(O.app);
  var h = '<label for="rfSupQ">' + esc(t('find')) + '</label><input type="search" id="rfSupQ" autocomplete="off"><div id="rfSupL" style="margin-top:12px">' + list.map(function(x){ var p = pick(x), b = x[0] === 'breach';
      return '<details data-t="' + esc(x[0]) + '"' + (focusId === x[0] ? ' open' : '') + '><summary>' + esc(p.title) + '</summary><div><ol>' + p.steps.map(function(s){ return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' + (p.link ? '<p>' + lnk(p.link[1], p.link[0]) + '</p>' : '') +
        '<button type="button" class="' + (b ? 'r' : '') + '" data-c="' + esc(x[0]) + '">' + esc(b ? t('report') : t('still')) + '</button></div></details>'; }).join('') + '</div><p id="rfSupN" role="status" aria-live="polite"></p>' +
    '<div class="bt"><button type="button" class="p" data-c="">' + esc(t('contact')) + '</button><button type="button" class="r" data-c="breach">' + esc(t('leak')) + '</button></div>' +
    '<h3>' + esc(t('times')) + '</h3><ul>' + PRI.map(function(p){ return '<li><b>' + esc(p[1]) + '</b> (' + p[0] + '): ' + esc(p[3]) + '</li>'; }).join('') + '</ul><p class="n">Working hours: Monday to Friday 8am–6pm, Saturday 9am–2pm, Nigerian time, except public holidays. These are our targets. Paid contracts can have firmer ones.</p>' +
    '<h3>' + esc(t('esc')) + '</h3><p>Reply with your reference and ask for the manager. You can also go to the consumer commission (<a href="https://fccpc.gov.ng" target="_blank" rel="noopener">fccpc.gov.ng</a>) or, for your personal information, the data protection commission (<a href="https://ndpc.gov.ng" target="_blank" rel="noopener">ndpc.gov.ng</a>).</p>' +
    (O.staff ? '<h3>For Robotik staff: the support desk</h3>' + STAFF.map(function(s){ return '<details><summary>' + esc(s[0]) + '</summary><div><ol>' + s[1].map(function(i){ return '<li>' + esc(i) + '</li>'; }).join('') + '</ol></div></details>'; }).join('') +
      '<details><summary>Ready-made replies</summary><div>' + R.map(function(r, i){ return '<p style="margin:10px 0 4px"><b>' + esc(r[0]) + '</b></p><pre id="rfSupR' + i + '">' + esc(r[1]) + '</pre><button type="button" data-r="' + i + '">' + esc(t('cp')) + ': ' + esc(r[0].toLowerCase()) + '</button>'; }).join('') + '</div></details>' + (O.onLog ? '<div class="bt"><button type="button" class="p" id="rfSupLog">Log a support request</button></div>' : '') : '') +
    '<div id="rfSupMsg" class="msg" role="status" aria-live="polite"></div>' +
    '<p class="n">' + [lnk('support.html', 'Support policy'), lnk('terms.html', 'Terms of use'), lnk('privacy.html', 'Privacy policy'), lnk('refunds.html', 'Refund policy'), lnk('cyber.html', 'Cyber liability'), lnk('dpa.html', 'Data processing agreement'), lnk('msa.html', 'Master service agreement')].join(' · ') + '</p>';
  paint(h, focusId ? '[data-t="' + focusId + '"] summary' : '#rfSupH');
  var m = focusId && q('[data-t="' + focusId + '"]'); if(m) m.scrollIntoView({block:'center'});
  q('#rfSupQ').oninput = function(){ var w = this.value.toLowerCase().split(/\s+/).filter(function(x){ return x.length > 1; }), n = 0;
    list.forEach(function(x){ var p = pick(x), hay = (p.words + ' ' + p.steps.join(' ')).toLowerCase(), ok = w.every(function(k){ return hay.indexOf(k) >= 0; }); q('[data-t="' + x[0] + '"]').hidden = !ok; if(ok) n++; });
    q('#rfSupN').textContent = n ? (w.length ? n + (n === 1 ? ' topic' : ' topics') : '') : t('none'); };
  all('[data-c]', function(b){ b.onclick = function(){ form(b.getAttribute('data-c')); }; });
  all('[data-r]', function(b){ b.onclick = function(){ copy(q('#rfSupR' + b.getAttribute('data-r')).textContent); }; });
  if(q('#rfSupLog')) q('#rfSupLog').onclick = function(){ var f = O.onLog; close(); f({ref:newRef(), pri:PRI, names:NAMES}); };
}
function text(){
  var a = q('#rfSupT'), v = (a.value || '').trim(), p = (q('[name=rfSupP]:checked') || {}).value || 'P3', tp = a.getAttribute('data-topic'), x = details();
  return 'ROBOTIK SUPPORT ' + ref + '\nPriority: ' + p + (tp ? '\nTopic: ' + tp : '') + '\n\n' + (v || '…') + '\n\n' + (q('#rfSupI').checked ? x : x.slice(0, 1)).map(function(i){ return i[0] + ': ' + i[1]; }).join('\n');
}
function form(id){
  var x = id && T.filter(function(k){ return k[0] === id; })[0], p = x && pick(x); ref = newRef();
  paint('<button type="button" id="rfSupB">' + esc(t('back')) + '</button><h3>' + esc(p ? p.title : t('contact')) + '</h3>' +
    '<label for="rfSupT">' + esc(t('msg')) + '</label><textarea id="rfSupT" maxlength="1500" data-topic="' + esc(x ? x[2] : '') + '" aria-describedby="rfSupU" placeholder="' + esc(t('ph')) + '"></textarea>' +
    '<fieldset><legend>' + esc(t('how')) + '</legend>' + PRI.map(function(r){ return '<label class="o"><input type="radio" name="rfSupP" value="' + r[0] + '"' + (r[0] === (p ? p.pri : 'P3') ? ' checked' : '') + '><span><b>' + esc(r[1]) + '</b>' + esc(L === 'pcm' ? PRI_PCM[r[0]] : r[2]) + '. <span class="n">' + esc(r[3]) + '</span></span></label>'; }).join('') + '</fieldset>' +
    '<label class="o"><input type="checkbox" id="rfSupI" checked><span>' + esc(t('inc')) + '</span></label>' +
    '<p style="margin:14px 0 4px"><b>' + esc(t('see')) + '</b></p><pre id="rfSupV"></pre><p class="n" id="rfSupU">' + esc(t('use')) + ' ' + lnk('privacy.html', 'Privacy policy') + '</p>' +
    '<div id="rfSupMsg" class="msg" role="status" aria-live="polite"></div><div class="bt"><button type="button" class="w" id="rfSupW">' + esc(t('wa')) + '</button>' + (navigator.share ? '<button type="button" id="rfSupE">' + esc(t('em')) + '</button>' : '') + '<button type="button" id="rfSupC">' + esc(t('cp')) + '</button></div><p class="n">' + esc(t('call')) + ' <a href="tel:+' + WA + '">' + TEL + '</a></p>', '#rfSupT');
  var up = function(){ q('#rfSupV').textContent = text(); }; up(); all('.sb', function(b){ b.oninput = up; b.onchange = up; });
  var ok = function(){ if((q('#rfSupT').value || '').trim().length < 3){ say(t('need'), true); q('#rfSupT').focus(); return false; } return true; };
  q('#rfSupB').onclick = function(){ home(id); };
  q('#rfSupW').onclick = function(){ if(ok()) window.open('https://wa.me/' + WA + '?text=' + encodeURIComponent(text()), '_blank', 'noopener'); };
  if(q('#rfSupE')) q('#rfSupE').onclick = function(){ if(ok()) navigator.share({title:'Robotik support ' + ref, text:text()}).catch(function(){}); };
  q('#rfSupC').onclick = function(){ if(ok()) copy(text()); };
}
function copy(s){ var done = function(){ say(t('copied')); }, old = function(){ var a = document.createElement('textarea'); a.value = s; d.appendChild(a); a.select(); try{ document.execCommand('copy'); }catch(e){} a.remove(); done(); };
  if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(s).then(done, old); else old(); }
function close(){ if(d && d.open) d.close(); }
function open(o){
  O = o || {}; L = UI[O.lang] ? O.lang : 'en'; opener = document.activeElement;
  if(!d){ var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st); d = document.createElement('dialog'); d.id = 'rfSup'; d.className = 'no-print'; d.setAttribute('aria-labelledby', 'rfSupH'); document.body.appendChild(d);
    d.addEventListener('close', function(){ d.innerHTML = ''; document.documentElement.style.overflow = ''; if(opener && document.contains(opener)) try{ opener.focus({preventScroll:true}); }catch(e){} });
    ['keydown', 'click', 'input', 'change'].forEach(function(n){ d.addEventListener(n, function(e){ e.stopPropagation(); }); }); }   // keeps the app's own shortcuts out of the panel
  if(!d.open) d.showModal(); document.documentElement.style.overflow = 'hidden';
  if(O.contact) form(O.topic || ''); else home(O.topic);
}
window.RFSupport = {open:open, close:close, topics:T, priorities:PRI, names:NAMES};
})();
