'use strict';
/* ROBOTIK Ecosystem V3.0: the signpost and the product filter. No tracking, no cookies, nothing stored. */
(function () {
  var rows = [].slice.call(document.querySelectorAll('.prod'));
  if (!rows.length) return;
  var dests = [].slice.call(document.querySelectorAll('.dest')), chips = [].slice.call(document.querySelectorAll('[data-filter]'));
  var q = document.getElementById('q'), count = document.getElementById('count'), group = 'all';
  function apply() {
    var term = (q.value || '').trim().toLowerCase(), n = 0;
    rows.forEach(function (r) {
      var show = (group === 'all' || r.dataset.group === group) && (!term || r.dataset.search.indexOf(term) >= 0);
      r.hidden = !show; r.classList.toggle('lit', show && group !== 'all'); if (show) n++;
    });
    count.textContent = n ? n + (n === 1 ? ' product' : ' products') : 'No product matches. Try another word, or choose All.';
    chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c.dataset.filter === group)); });
    dests.forEach(function (d) { d.setAttribute('aria-pressed', String(d.dataset.to === group)); });
  }
  function pick(g, scroll) {
    group = g; apply();
    if (scroll) document.getElementById('products').scrollIntoView({ block: 'start' });
  }
  dests.forEach(function (d) { d.addEventListener('click', function () { pick(d.getAttribute('aria-pressed') === 'true' ? 'all' : d.dataset.to, true); }); });
  chips.forEach(function (c) { c.addEventListener('click', function () { pick(c.dataset.filter, false); }); });
  q.addEventListener('input', apply);
  var h = (location.hash.match(/^#for-(me|garage|fleet|inside)$/) || [])[1]; if (h) pick(h, false);
})();
