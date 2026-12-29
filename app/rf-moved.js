/* (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved. Proprietary - see LICENSE.
   On the old address (robotikfix.github.io) only: tells the person that the app has a new address and opens the page that moves
   the records. A phone with nothing saved here goes straight to the new address. On every other address this file does nothing. */
(function(){
'use strict';
var OLD = 'https://robotikfix.github.io', NEW = 'https://app.robotikfix.com/', PRE = {fleet:'fleet:', 'fleet-global':'fleetg:', partner:'partner:', sme:'partner:', garage:'garage:', ac:'acgd'};
if(location.origin !== OLD) return;
var m = location.pathname.match(/^\/robotik-fix-app\/([a-z-]+)\/(index\.html)?$/), app = m && m[1], pre = app && PRE[app]; if(!pre || window.top !== window) return;
var used = false, moved = ''; try{ for(var i = 0; i < localStorage.length; i++) if(localStorage.key(i).indexOf(pre) === 0) used = true; moved = localStorage['moved:' + app] || ''; }catch(e){ return; }
if(!used){ location.replace(NEW + app + '/' + location.search + location.hash); return; }
function bar(){
  var b = document.createElement('div'); b.id = 'rfMovedBar'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'This app has a new address');
  b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:10040;background:#7c2d12;color:#fff;padding:10px 14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;font:15px/1.4 Arial,sans-serif;box-shadow:0 -4px 14px rgba(0,0,0,.3)';
  var t = document.createElement('span'), a = document.createElement('a'); t.style.cssText = 'flex:1 1 200px';
  t.textContent = moved ? 'Your records were moved on ' + moved + '. This is the old copy. Do not type new records here.' : 'This app has a new address. Move your records so that you keep getting updates.';
  a.href = moved ? NEW + app + '/' : '../move.html?app=' + app; a.textContent = moved ? 'Open the new app' : 'Move my records'; a.style.cssText = 'background:#fff;color:#7c2d12;font-weight:bold;padding:12px 16px;border-radius:10px;text-decoration:none';
  var x = document.createElement('button'); x.type = 'button'; x.id = 'rfMovedLater'; x.textContent = 'Later'; x.style.cssText = 'background:transparent;color:#fff;border:2px solid #fff;font:bold 15px Arial,sans-serif;padding:11px 16px;border-radius:10px;min-height:44px';
  x.onclick = function(){ b.remove(); document.body.style.paddingBottom = ''; };   // it covers the Save and Print buttons of some apps, so it can be put away; it comes back when the app is opened again
  b.appendChild(t); b.appendChild(a); b.appendChild(x); document.body.appendChild(b); document.body.style.paddingBottom = '110px';
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bar); else bar();
})();
