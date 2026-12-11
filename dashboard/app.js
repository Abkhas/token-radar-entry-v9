/* Token Radar v34 — the page. No framework, no network, no build step:
   every number below is recomputed from dashboard/data.js in this browser and checked against
   the build's, so the screenshots show arithmetic you can rerun by opening the file. */
(function () {
  'use strict';
  var R = window.RADAR;
  var F = R.farm;

  // ---------------------------------------------------------------- the four arithmetic helpers
  var r2 = function (x) { return Math.round(x * 100) / 100; };
  var r4 = function (x) { return Math.round(x * 10000) / 10000; };
  var OFFSET = {};
  R.value.offsets.forEach(function (o) { OFFSET[o[0]] = o[1]; });
  var GAS = F.gas, GAS_FALLBACK = 1.24;

  function farm(row, drop) {
    var chain = row[3], tvl = row[4], age = row[6], implied = row[10];
    var gas = GAS[chain] === undefined ? GAS_FALLBACK : GAS[chain];
    var hold = age === null ? 30 : age < 180 ? 60 : age < 365 ? 45 : 30;
    var carry = r2(F.ticket * F.tbill * hold / 365);
    var exposure = Math.round(F.ticket * implied / Math.max(tvl, R.floor));
    var gross = Math.round(exposure * drop);
    var net = gross - gas - carry;
    return {
      chain: chain, gas: gas, hold: hold, carry: carry, exposure: exposure, gross: gross, net: net,
      be: exposure > 0 ? r4((gas + carry) / exposure) : 0,
      perhour: r2(net / (100 / 60)),
      tier: net > carry ? 'farm' : net > 0 ? 'marginal' : 'skip',
      strict: net > 1.5 * carry
    };
  }
  var valueOf = function (row) {
    return Math.round(Math.exp(R.value.a + R.value.b * Math.log(row[4] + 1) + (OFFSET[row[2]] || 0)));
  };

  // ---------------------------------------------------------------- formatting
  function usd(n) {
    var a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e7) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e5) return '$' + Math.round(n / 1e3) + 'K';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function money(n) { return (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); }
  function signed(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2); }
  function chg(n) { return n === null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function esc(t) {
    return String(t).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function el(id) { return document.getElementById(id); }
  function html(id, s) { el(id).innerHTML = s; }

  var rows = R.rows.map(function (row, i) { return { row: row, i: i, slug: row[0], f: farm(row, F.drop) }; });
  var bySlug = {};
  rows.forEach(function (x) { bySlug[x.slug] = x; });

  // ---------------------------------------------------------------- the browser's own audit
  var checks = [];
  (function audit() {
    var vOk = 0, iOk = 0, watch = 0, tiers = { farm: 0, marginal: 0, skip: 0 };
    rows.forEach(function (x) {
      if (valueOf(x.row) === x.row[8]) vOk++;
      if (Math.round(x.row[8] * x.row[9]) === x.row[10]) iOk++;
      tiers[x.f.tier]++;
      if (x.row[7] === 0) watch++;
    });
    var tierOk = tiers.farm === R.tiers.farm && tiers.marginal === R.tiers.marginal && tiers.skip === R.tiers.skip;
    var text = rows.map(function (x) { return x.row[0] + '\t' + x.row[8] + '\t' + x.row[9] + '\t' + x.row[10]; }).join('\n');
    var h = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    var sum = (h >>> 0).toString(16).padStart(8, '0').toUpperCase();
    checks = [
      ['values recompute', vOk + '/' + rows.length, vOk === rows.length],
      ['implied = value × odds', iOk + '/' + rows.length, iOk === rows.length],
      ['tiers match the build', tierOk ? 'farm ' + tiers.farm + ' · marginal ' + tiers.marginal + ' · skip ' + tiers.skip : 'mismatch', tierOk],
      ['watchlist rows on the board', watch + '/' + R.counts.watch, watch === R.counts.watch],
      ['board checksum', sum + (sum === R.checks.sum ? ' ✓' : ' ≠ ' + R.checks.sum), sum === R.checks.sum]
    ];
  })();

  // ---------------------------------------------------------------- chrome
  el('meta').innerHTML =
    'snapshot <b>' + R.as_of + '</b> · floor <b>' + usd(R.floor) + '</b><br>' +
    '<b>' + R.counts.ledger + '</b> protocols · <b>' + R.counts.ranked + '</b> ranked · <b>' +
    R.counts.live + '</b> live-token · <b>' + R.counts.aside + '</b> set aside';
  html('f-floor', usd(R.floor));
  html('provenance', 'sealed DeFiLlama extract ' + R.as_of + ' · no live calls · recomputed in this browser');
  html('f-prov', 'board checksum ' + R.checks.sum + ' · ledger ' + R.checks.ledger);
  html('sum', R.checks.sum);
  html('ledger', R.checks.ledger);

  // ---------------------------------------------------------------- categories, chains, pills
  var cats = [], chains = [], cWho = {};
  rows.forEach(function (x) {
    if (cats.indexOf(x.row[2]) < 0) cats.push(x.row[2]);
    if (chains.indexOf(x.row[3]) < 0) chains.push(x.row[3]);
  });
  cats.sort(); chains.sort();
  var catSel = el('cat'), chainSel = el('chain'), fchain = el('fchain');
  catSel.innerHTML = '<option value="">every category</option>' + cats.map(function (c) {
    var n = rows.filter(function (x) { return x.row[2] === c; }).length;
    return '<option value="' + esc(c) + '">' + esc(c) + ' (' + n + ')</option>';
  }).join('');
  var chainOpts = '<option value="">every chain</option>' + chains.map(function (c) {
    var n = rows.filter(function (x) { return x.row[3] === c; }).length;
    return '<option value="' + esc(c) + '">' + esc(c) + ' (' + n + ')</option>';
  }).join('');
  chainSel.innerHTML = chainOpts;
  fchain.innerHTML = chainOpts;

  var tierCount = { all: rows.length, farm: 0, marginal: 0, skip: 0 };
  rows.forEach(function (x) { tierCount[x.f.tier]++; });
  html('c-all', tierCount.all); html('c-farm', tierCount.farm);
  html('c-marginal', tierCount.marginal); html('c-skip', tierCount.skip);
  html('s-farm', R.tiers.farm); html('s-marg', R.tiers.marginal); html('s-skip', R.tiers.skip);
  html('s-strict', R.tiers.strict);

  var ledger = [
    ['on the board', R.counts.ranked, '#15181b'],
    ['live token, priced', R.counts.live, '#a8431f'],
    ['set aside', R.counts.aside, '#c9c2ae']
  ];
  el('ledgerbar').innerHTML = ledger.map(function (l) {
    return '<i style="width:' + (l[1] / R.counts.ledger * 100).toFixed(2) + '%;background:' + l[2] + '"></i>';
  }).join('');
  html('legend', ledger.map(function (l) {
    return '<span>' + l[0] + '</span><em>' + l[1] + '</em>';
  }).join('') + '<span><b>total</b></span><em><b>' + R.counts.ledger + '</b></em>');
  html('checks', checks.map(function (c) {
    return '<div class="check' + (c[2] ? ' done' : '') + '"><span>' + c[0] + '</span><em>' + (c[2] ? '✓ ' : '') + c[1] + '</em></div>';
  }).join(''));

  // ---------------------------------------------------------------- board table
  var PAGE = 14;
  var state = { q: '', cat: '', chain: '', tier: 'all', minnet: -100, minhr: -100, sort: 'rank', dir: 1, page: 0 };
  var sortKey = {
    rank: function (x) { return x.i; },
    name: function (x) { return x.row[1].toLowerCase(); },
    tvl: function (x) { return x.row[4]; },
    chg: function (x) { return x.row[5] === null ? -1e9 : x.row[5]; },
    value: function (x) { return x.row[8]; },
    odds: function (x) { return x.row[9]; },
    implied: function (x) { return x.row[10]; },
    net: function (x) { return x.f.net; },
    perhour: function (x) { return x.f.perhour; },
    tier: function (x) { return ({ farm: 0, marginal: 1, skip: 2 })[x.f.tier]; },
    band: function (x) { return x.row[11]; }
  };

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (x) {
      if (state.tier !== 'all' && x.f.tier !== state.tier) return false;
      if (state.cat && x.row[2] !== state.cat) return false;
      if (state.chain && x.row[3] !== state.chain) return false;
      if (x.f.net < state.minnet || x.f.perhour < state.minhr) return false;
      if (q) {
        var hay = (x.row[1] + ' ' + x.row[2] + ' ' + x.row[3] + ' ' + x.row[0]).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function pills(id, tier) {
    Array.prototype.forEach.call(el(id).children, function (b) {
      b.classList.toggle('on', b.getAttribute('data-tier') === tier);
    });
  }

  function tierChip(t, strict) {
    return '<span class="verdict v-' + t + '">' + t.toUpperCase() + (strict ? ' ★' : '') + '</span>';
  }

  function renderBoard() {
    var list = filtered();
    var key = sortKey[state.sort];
    list.sort(function (a, b) {
      var ka = key(a), kb = key(b);
      if (ka < kb) return -state.dir;
      if (ka > kb) return state.dir;
      return a.i - b.i;
    });
    var pages = Math.max(1, Math.ceil(list.length / PAGE));
    if (state.page >= pages) state.page = 0;
    var from = state.page * PAGE;
    var shown = list.slice(from, from + PAGE);
    html('pinfo', 'showing <b>' + (list.length ? from + 1 : 0) + '–' + Math.min(list.length, from + PAGE) + '</b> of <b>' + list.length + '</b> rows · page ' + (state.page + 1) + ' of ' + pages);
    html('rows', shown.map(function (x) {
      return '<tr data-slug="' + x.slug + '">' +
        '<td class="rank">' + (x.i + 1) + '</td>' +
        '<td class="proto"><b>' + esc(x.row[1]) + '</b><span>' + esc(x.row[2]) + ' · ' + esc(x.row[3]) +
          (x.row[7] === 0 ? ' · <span class="badge">WATCHLIST</span>' : x.row[7] === 2 ? ' · <span class="badge">EARLY</span>' : '') + '</span></td>' +
        '<td class="num">' + usd(x.row[4]) + '</td>' +
        '<td class="num">' + chg(x.row[5]) + '</td>' +
        '<td class="num">' + usd(x.row[8]) + '</td>' +
        '<td class="num">' + x.row[9].toFixed(4) + '</td>' +
        '<td class="num">' + usd(x.row[10]) + '</td>' +
        '<td class="num">' + signed(x.f.net) + '</td>' +
        '<td class="num">' + signed(x.f.perhour) + '</td>' +
        '<td>' + tierChip(x.f.tier, x.f.strict) + '</td>' +
        '<td class="num range">' + x.row[11] + '–' + x.row[12] + '</td>' +
        '</tr>';
    }).join(''));
    el('noRows').hidden = list.length > 0;
    Array.prototype.forEach.call(el('rows').children, function (tr) {
      tr.onclick = function () { go('#detail/' + tr.getAttribute('data-slug')); };
    });
  }

  function renderScatter() {
    var cv = el('scatter');
    if (!cv || !cv.getContext) return;
    var ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height, L = 44, RT = W - 10, T = 8, B = H - 16;
    var xs = rows.map(function (x) { return Math.log(Math.max(1, x.row[4])); });
    var ys = rows.map(function (x) { return Math.log(Math.max(1, x.row[8])); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var px = function (v) { return L + (v - x0) / (x1 - x0) * (RT - L); };
    var py = function (v) { return B - (v - y0) / (y1 - y0) * (B - T); };
    var ax = function (v) { return v >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : v >= 1e6 ? Math.round(v / 1e6) + 'M' : Math.round(v / 1e3) + 'K'; };
    var ticks = function (lo, hi) {
      var out = [], k, m, v, mul = [1, 2, 5];
      for (k = 6; k <= 10; k++) for (var j = 0; j < 3; j++) {
        v = mul[j] * Math.pow(10, k);
        if (Math.log(v) > lo && Math.log(v) < hi) out.push(v);
      }
      if (out.length > 4) {
        var step = Math.ceil(out.length / 4), thin = [];
        for (m = 0; m < out.length; m += step) thin.push(out[m]);
        out = thin;
      }
      if (!out.length) out = [Math.exp((lo + hi) / 2)];
      return out;
    };
    ctx.clearRect(0, 0, W, H);
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillStyle = '#8a8478';
    ctx.strokeStyle = '#ddd7c7';
    ctx.lineWidth = 1;
    ticks(x0, x1).forEach(function (v) {
      var x = Math.round(px(Math.log(v))) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, T); ctx.lineTo(x, B); ctx.stroke();
      ctx.fillText(ax(v), x - 12, H - 4);
    });
    ticks(y0, y1).forEach(function (v) {
      var y = Math.round(py(Math.log(v))) + 0.5;
      ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(RT, y); ctx.stroke();
      ctx.fillText(ax(v), 12, y + 3);
    });
    ctx.strokeStyle = '#b7b0a0';
    ctx.beginPath(); ctx.moveTo(L, T); ctx.lineTo(L, B); ctx.lineTo(RT, B); ctx.stroke();
    var mid = Math.round(py(Math.log(R.value.a + R.value.b * ((x0 + x1) / 2))));
    ctx.strokeStyle = '#c9b39a';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(L, mid); ctx.lineTo(RT, mid); ctx.stroke();
    ctx.setLineDash([]);
    rows.forEach(function (x, i) {
      var r = x.i === 0 ? 3.4 : 2.1;
      ctx.fillStyle = x.i === 0 ? '#a8431f' : x.f.tier === 'farm' ? 'rgba(13,107,88,.72)' : x.f.tier === 'marginal' ? 'rgba(138,100,8,.6)' : 'rgba(84,80,70,.38)';
      ctx.beginPath(); ctx.arc(px(xs[i]), py(ys[i]), r, 0, 6.2832); ctx.fill();
    });
    ctx.fillStyle = '#a8431f';
    var lx = px(xs[0]) + 6;
    if (lx > RT - 90) lx = px(xs[0]) - 6 - ctx.measureText('#' + (rows[0].i + 1) + ' ' + rows[0].row[1]).width;
    ctx.fillText('#' + (rows[0].i + 1) + ' ' + rows[0].row[1], lx, py(ys[0]) + 9);
    html('lg-farm', R.tiers.farm);
    html('lg-marg', R.tiers.marginal);
    html('lg-skip', R.tiers.skip);
  }

  function renderMarginals() {
    var list = rows.filter(function (x) { return x.f.net > 0; })
      .sort(function (a, b) { return Math.abs(a.f.net - a.f.carry) - Math.abs(b.f.net - b.f.carry); })
      .slice(0, 3);
    html('marginals', list.map(function (x) {
      return '<div class="marg-row" data-slug="' + x.slug + '"><div><b>' + esc(x.row[1]) + '</b><br><span>' +
        esc(x.row[2]) + ' · net ' + signed(x.f.net) + ' vs carry ' + signed(x.f.carry) + '</span></div>' +
        '<div class="d">' + signed(r2(x.f.net - x.f.carry)) + '</div></div>';
    }).join('') + '<div class="mini" style="margin-top:6px">Net against the carry line — the three smallest gaps above it. A dollar of drop share moves these verdicts.</div>');
    Array.prototype.forEach.call(el('marginals').querySelectorAll('.marg-row'), function (d) {
      d.onclick = function () { go('#detail/' + d.getAttribute('data-slug')); };
    });
  }

  // ---------------------------------------------------------------- CSV / JSON
  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  function table() {
    var head = ['rank', 'slug', 'name', 'category', 'chain', 'tvl_usd', 'change_7d', 'age_days', 'badge',
      'value_usd', 'launch_odds', 'implied_value_usd', 'exposure_usd', 'gross_usd', 'gas_usd', 'carry_usd',
      'net_usd', 'per_hour_usd', 'break_even_share', 'tier', 'strict', 'rank_p10', 'rank_p90'];
    var body = filtered().map(function (x) {
      var b = ['WATCHLIST', 'OFF-LIST', 'EARLY'][x.row[7]];
      return [x.i + 1, x.slug, '"' + x.row[1] + '"', '"' + x.row[2] + '"', '"' + x.row[3] + '"', x.row[4],
        x.row[5] === null ? '' : x.row[5], x.row[6] === null ? '' : x.row[6], b, x.row[8], x.row[9], x.row[10],
        x.f.exposure, x.f.gross, x.f.gas, x.f.carry, x.f.net, x.f.perhour, x.f.be, x.f.tier, x.f.strict,
        x.row[11], x.row[12]].join(',');
    });
    return [head.join(','), body.join('\n')].join('\n') + '\n';
  }
  el('csv').onclick = function () { download('token-radar-board.csv', table(), 'text/csv'); };
  el('json').onclick = function () {
    var out = filtered().map(function (x) {
      return {
        rank: x.i + 1, slug: x.slug, name: x.row[1], category: x.row[2], chain: x.row[3], tvl_usd: x.row[4],
        value_usd: x.row[8], launch_odds: x.row[9], implied_value_usd: x.row[10],
        farm: { exposure_usd: x.f.exposure, gas_usd: x.f.gas, carry_usd: x.f.carry, net_usd: x.f.net, tier: x.f.tier, strict: x.f.strict },
        rank_p10: x.row[11], rank_p90: x.row[12]
      };
    });
    download('token-radar-board.json', JSON.stringify({ as_of: R.as_of, rows: out }, null, 1), 'application/json');
  };

  // ---------------------------------------------------------------- detail
  function fill(tpl, x) {
    var f = x.f, t = {
      name: x.row[1], cat: x.row[2], chain: f.chain, ticket: F.ticket.toLocaleString('en-US'),
      carry: f.carry.toFixed(2), be2: (f.be * 200).toFixed(2) + '%', hold: String(f.hold),
      weeks: String(Math.max(1, Math.round(f.hold / 7))), gross: f.gross.toFixed(2), net: f.net.toFixed(2)
    };
    return tpl.replace(/%(\w+)%/g, function (_, k) { return t[k] === undefined ? '' : t[k]; });
  }

  function renderDetail(slug) {
    var x = bySlug[slug] || rows[0];
    var f = x.f, r = x.row;
    var off = OFFSET[r[2]] || 0;
    var lnT = Math.log(r[4] + 1);
    var run = R.value.a + R.value.b * lnT + off;
    var badge = ['WATCHLIST', 'OFF-LIST', 'EARLY'][r[7]];

    html('d-crumb', '#' + (x.i + 1) + ' ' + esc(r[1].toUpperCase()));
    html('d-rank', '#' + (x.i + 1) + ' OF ' + rows.length);
    html('d-name', esc(r[1]));
    html('d-sub', esc(r[2]) + ' · ' + esc(r[3]) + ' · ' + badge.toLowerCase() + ' row');
    html('d-meta', 'TVL <b>' + usd(r[4]) + '</b> · 7d <b>' + chg(r[5]) + '</b><br>' +
      'age <b>' + (r[6] === null ? 'undated' : r[6] + 'd') + '</b> · rank range <b>' + r[11] + '–' + r[12] + '</b>');
    html('d-tiles',
      tile('Value from TVL', usd(r[8]), 'exp(a + b·ln TVL + offset)') +
      tile('Launch odds', r[9].toFixed(4), 'full-population fit') +
      tile('Implied value', usd(r[10]), 'value × odds') +
      tile('Exposure', money(f.exposure), 'one $' + F.ticket.toLocaleString('en-US') + ' ticket') +
      tile('Net after carry', signed(f.net), 'gross ' + money(f.gross) + ' − gas − carry', f.tier === 'farm' ? 'good' : f.tier === 'skip' ? 'bad' : 'warn') +
      tile('Break-even share', (f.be * 100).toFixed(2) + '%', 'gas + carry over exposure'));

    var cum = 0;
    html('p-steps', R.tpl.map(function (tpl, i) {
      var gas = r2(f.gas * F.tx[i] / F.gas_tx);
      cum = r2(cum + gas);
      var hurdle = i >= 6 ? f.carry : 0;
      var be = f.exposure > 0 ? r4((cum + hurdle) / f.exposure) : 0;
      return '<tr><td class="step"><i>' + (i + 1) + '</i>' + esc(fill(tpl, x)) + '</td>' +
        '<td class="num">$' + gas.toFixed(2) + '</td>' +
        '<td class="num">' + (hurdle ? '$' + hurdle.toFixed(2) : '—') + '</td>' +
        '<td class="num">' + (be * 100).toFixed(2) + '%</td>' +
        '<td class="num">$' + cum.toFixed(2) + '</td>' +
        '<td class="num">' + F.min[i] + '</td></tr>';
    }).join(''));
    html('p-sum', 'ON ' + esc(f.chain).toUpperCase() + ' · ' + F.tx.reduce(function (a, b) { return a + b; }, 0) +
      ' TRANSACTIONS · $' + f.gas.toFixed(2) + ' GAS · ' + (F.min.reduce(function (a, b) { return a + b; }, 0) / 60).toFixed(1) + ' H HANDS-ON');

    var triggers = [
      ['hard exit', 'Day ' + f.hold + ' at the latest, or as soon as the realised drop share reaches ' + (f.be * 200).toFixed(2) + '% — twice the printed break-even, where the position has paid for itself twice over.'],
      ['soft exit', 'TVL down 30% from entry inside 24 hours, or the position down 35%: withdraw, claim, swap back to USDC, in that order, once.'],
      ['kill rule', 'Exit even at a loss and revoke every approval. Never average down, never add a second ticket, never sign a contract you did not verify from the project\'s own documentation.'],
      ['review', 'One weekly check of TVL, ' + esc(r[2]).toLowerCase() + ' flows and these triggers — ' + Math.max(1, Math.round(f.hold / 7)) + ' checks over the ' + f.hold + '-day hold, about ten minutes each.']
    ];
    html('p-exits', triggers.map(function (t) {
      return '<li><b>' + t[0] + '</b><span>' + t[1] + '</span></li>';
    }).join(''));

    var steps = [
      ['TVL', usd(r[4]) + ' → ln ' + lnT.toFixed(4)],
      ['× b', R.value.b + ' → ' + (R.value.b * lnT).toFixed(4)],
      ['+ a', R.value.a + ' → ' + (R.value.a + R.value.b * lnT).toFixed(4)],
      ['+ ' + esc(r[2]) + ' offset', (off >= 0 ? '+' : '') + off.toFixed(4) + ' (n=' + (R.value.offsets.filter(function (o) { return o[0] === r[2]; })[0] || [0, 0, 0])[2] + ')'],
      ['= log value → exp', run.toFixed(4) + ' → ' + usd(r[8])],
      ['× odds', r[9].toFixed(6) + ' → ' + usd(r[10])],
      ['then the farm', 'exp ' + money(f.exposure) + ' → net ' + signed(f.net)]
    ];
    html('d-fig', '<tr><td class="term">term</td><td class="term">reading</td></tr>' + steps.map(function (s, i) {
      return '<tr' + (i === 4 ? ' class="tot"' : '') + '><td class="term">' + s[0] + '</td><td class="num" style="text-align:right">' + s[1] + '</td></tr>';
    }).join(''));

    html('d-chain', '<div>TVL <b>' + money(r[4]) + '</b> → ln ' + lnT.toFixed(4) + '</div>' +
      '<div><span>×</span> b ' + R.value.b + ' <em>+</em> a ' + R.value.a + ' <span>→</span> ' + (R.value.a + R.value.b * lnT).toFixed(4) + '</div>' +
      '<div><span>+</span> ' + esc(r[2]) + ' ' + (off >= 0 ? '+' : '') + off.toFixed(4) + ' <span>→</span> ' + run.toFixed(4) + '</div>' +
      '<div><span>exp</span> → <b>' + money(r[8]) + '</b> value · <span>×</span> ' + r[9].toFixed(6) + ' → <b>' + money(r[10]) + '</b> implied</div>' +
      '<div><span>rank</span> #' + (x.i + 1) + ' of ' + rows.length + ' · <span>range</span> ' + r[11] + '–' + r[12] + '</div>');
    html('f-run-note', 'left to right, no rounding until the end');

    var peers = R.peers.filter(function (p) { return p[0] !== r[0]; })
      .sort(function (a, b) { return Math.abs(Math.log(a[2] + 1) - lnT) - Math.abs(Math.log(b[2] + 1) - lnT) || (a[0] < b[0] ? -1 : 1); })
      .slice(0, 3);
    html('d-peers', '<thead><tr><th>peer</th><th class="num">TVL</th><th class="num">actual</th><th class="num">held-out</th><th class="num">miss</th></tr></thead>' +
      '<tbody>' + peers.map(function (p) {
        var miss = p[4] / p[3];
        return '<tr><td>' + esc(p[1]) + '</td><td class="num">' + usd(p[2]) + '</td><td class="num">' + usd(p[3]) +
          '</td><td class="num">' + usd(p[4]) + '</td><td class="num">' + (miss >= 1 ? '+' : '') + (miss * 100 - 100).toFixed(0) + '%</td></tr>';
      }).join('') + '</tbody>');

    var B = R.odds.B, A = R.odds.A;
    html('d-quote', '<div class="quote"><div class="n">' + B.brier.toFixed(4) + '</div>' +
      '<p>Out-of-fold Brier on the blocked fold, n=' + B.n + ', AUC ' + B.auc.toFixed(4) + '. The bar was 0.19: <b>not met</b>. ' +
      'The wider fold gives ' + A.brier.toFixed(4) + ' on n=' + A.n + ' (AUC ' + A.auc.toFixed(4) + '); both held out, neither sold as the other.</p>' +
      '<p class="mini" style="margin-top:4px">v33 quoted ' + R.odds.prior.toFixed(4) + ' from an eight-fold audit of the ranked rows. That audit cannot be rerun from this snapshot — every ranked row lacks a token, so it has no positive class — so the older number stays recorded and unquoted.</p></div>');

    html('d-foot', 'Value ' + R.value.a + ' + ' + R.value.b + '·ln TVL + offset, Huber δ=' + R.value.delta + ', κ=' + R.value.kappa +
      ', n=' + R.value.n + ' · two-fold RMSE ' + R.value.two + ' log points · odds L2 ' + R.odds.l2 + ', ' + R.odds.k + '-neighbour rate, ' + R.odds.cols + ' columns');
  }

  function tile(h, v, n, cls) {
    return '<div class="tile"><h4>' + h + '</h4><div class="v ' + (cls || '') + '">' + v + '</div><div class="n">' + n + '</div></div>';
  }

  // ---------------------------------------------------------------- farm view
  var fs = { tier: 'farm', chain: '', drop: 0.10, sort: 'net', strict: false, who: null };
  var fkeys = {
    net: function (x) { return x.f2.net; },
    perhour: function (x) { return x.f2.perhour; },
    implied: function (x) { return x.row[10]; },
    gas: function (x) { return x.f2.gas; }
  };

  function recalc() {
    rows.forEach(function (x) { x.f2 = farm(x.row, fs.drop); });
  }

  function renderFarm() {
    recalc();
    var pool = rows.filter(function (x) { return x.f2.tier === fs.tier; });
    var list = pool.filter(function (x) {
      if (fs.chain && x.row[3] !== fs.chain) return false;
      if (fs.strict && !x.f2.strict) return false;
      return true;
    });
    list.sort(function (a, b) { return fkeys[fs.sort](b) - fkeys[fs.sort](a) || a.i - b.i; });
    var top = list.slice(0, 20);

    html('s-strict', rows.filter(function (x) { return x.f2.strict; }).length);
    html('s-farm', rows.filter(function (x) { return x.f2.tier === 'farm'; }).length);
    html('s-marg', rows.filter(function (x) { return x.f2.tier === 'marginal'; }).length);
    html('s-skip', rows.filter(function (x) { return x.f2.tier === 'skip'; }).length);
    html('f-farm', rows.filter(function (x) { return x.f2.tier === 'farm'; }).length);
    html('f-marginal', rows.filter(function (x) { return x.f2.tier === 'marginal'; }).length);
    html('f-skip', rows.filter(function (x) { return x.f2.tier === 'skip'; }).length);
    html('best-note', list.length + ' row' + (list.length === 1 ? '' : 's') + ' at ' + (fs.drop * 100).toFixed(0) + '% drop · top ' + top.length + ' by ' + fs.sort);

    html('f-rows', top.map(function (x) {
      return '<tr data-slug="' + x.slug + '">' +
        '<td class="rank">' + (x.i + 1) + '</td>' +
        '<td class="proto"><b>' + esc(x.row[1]) + '</b><span>' + esc(x.row[3]) + ' · ' + (x.row[6] === null ? 'undated' : x.row[6] + 'd') + '</span></td>' +
        '<td class="num">' + money(x.f2.exposure) + '</td>' +
        '<td class="num">$' + x.f2.gas.toFixed(2) + '</td>' +
        '<td class="num">$' + x.f2.carry.toFixed(2) + '</td>' +
        '<td class="num"><b>' + signed(x.f2.net) + '</b></td>' +
        '<td class="num">' + signed(x.f2.perhour) + '</td>' +
        '<td>' + tierChip(x.f2.tier, x.f2.strict) + '</td></tr>';
    }).join(''));
    Array.prototype.forEach.call(el('f-rows').children, function (tr) {
      tr.onclick = function () { fs.who = tr.getAttribute('data-slug'); renderSens(); };
    });

    if (!fs.who || !bySlug[fs.who]) fs.who = top.length ? top[0].slug : list.length ? list[0].slug : rows[0].slug;
    renderSens();
  }

  function renderSens() {
    var x = bySlug[fs.who] || rows[0];
    var f = x.f2;
    html('sens-who', esc(x.row[1]).toUpperCase() + ' · EXPOSURE ' + money(f.exposure) + ' · GAS $' + f.gas.toFixed(2));
    var drops = [0.05, 0.10, 0.15], holds = [30, 45, 60];
    var head = '<tr><th>drop / hold</th>' + holds.map(function (h) { return '<th>' + h + 'd</th>'; }).join('') + '</tr>';
    var body = drops.map(function (d) {
      return '<tr><td>' + (d * 100).toFixed(0) + '%</td>' + holds.map(function (h) {
        var net = Math.round(f.exposure * d - f.gas - r2(F.ticket * F.tbill * h / 365));
        var cur = Math.abs(d - fs.drop) < 1e-9 && h === f.hold;
        return '<td class="' + (net >= 0 ? 'pos' : 'neg') + (cur ? ' cur' : '') + '">' + signed(net) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    html('d-sens', head + body);

    html('f-exits', [
      ['hard exit', 'Day ' + f.hold + ', or at a realised drop of ' + (f.be * 200).toFixed(2) + '% — break-even ' + (f.be * 100).toFixed(2) + '% doubled.'],
      ['soft exit', 'TVL down 30% in 24 hours or the position down 35%: withdraw and swap back once, in that order.'],
      ['kill rule', 'Exit at a loss and revoke approvals; never average down or add a second ticket.']
    ].map(function (t) { return '<li><b>' + t[0] + '</b><span>' + t[1] + '</span></li>'; }).join(''));
  }

  // ---------------------------------------------------------------- routing
  function go(hash) {
    location.hash = hash;
  }
  function route() {
    var h = location.hash.replace(/^#/, '') || 'board';
    var name = h.split('/')[0];
    var views = { board: 'view-board', detail: 'view-detail', farm: 'view-farm' };
    var which = views[name] ? name : 'board';
    Object.keys(views).forEach(function (k) { el(views[k]).hidden = k !== which; });
    document.querySelectorAll('nav a').forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === which); });
    if (which === 'board') { renderBoard(); renderMarginals(); renderScatter(); }
    if (which === 'detail') renderDetail(h.split('/')[1] || 'bitfi-basis');
    if (which === 'farm') { pills('fpills', fs.tier); renderFarm(); }
    window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------- controls wiring
  el('q').oninput = function (e) { state.q = e.target.value; state.page = 0; renderBoard(); };
  catSel.onchange = function (e) { state.cat = e.target.value; state.page = 0; renderBoard(); };
  chainSel.onchange = function (e) { state.chain = e.target.value; state.page = 0; renderBoard(); };
  el('pprev').onclick = function () { state.page = Math.max(0, state.page - 1); renderBoard(); };
  el('pnext').onclick = function () { state.page = state.page + 1; renderBoard(); };
  el('pills').onclick = function (e) {
    var b = e.target.closest('button'); if (!b) return;
    state.tier = b.getAttribute('data-tier'); pills('pills', state.tier); renderBoard();
  };
  el('minnet').oninput = function (e) {
    state.minnet = Number(e.target.value);
    el('minnet-v').textContent = (state.minnet < 0 ? '-$' : '$') + Math.abs(state.minnet);
    renderBoard();
  };
  el('minhr').oninput = function (e) {
    state.minhr = Number(e.target.value);
    el('minhr-v').textContent = (state.minhr < 0 ? '-$' : '$') + Math.abs(state.minhr);
    renderBoard();
  };
  el('to-farm').onclick = function () { go('#farm'); };
  el('to-board').onclick = function () { go('#board'); };
  el('fpills').onclick = function (e) {
    var b = e.target.closest('button'); if (!b) return;
    fs.tier = b.getAttribute('data-tier'); pills('fpills', fs.tier); renderFarm();
  };
  fchain.onchange = function (e) { fs.chain = e.target.value; renderFarm(); };
  el('fdrop').onchange = function (e) { fs.drop = Number(e.target.value); renderFarm(); };
  el('fsort').onchange = function (e) { fs.sort = e.target.value; renderFarm(); };
  el('strict').onclick = function () {
    fs.strict = !fs.strict;
    el('strict').textContent = fs.strict ? 'STRICT ONLY: ON' : 'STRICT ONLY: NET > 1.5× CARRY';
    renderFarm();
  };
  document.querySelectorAll('thead th[data-sort]').forEach(function (th) {
    th.onclick = function () {
      var k = th.getAttribute('data-sort');
      state.dir = state.sort === k ? -state.dir : (k === 'rank' || k === 'name' || k === 'tier' ? 1 : -1);
      state.sort = k; renderBoard();
    };
  });
  window.onhashchange = route;

  // the board data is the build's; say so if it is not
  if (R.counts.ranked !== R.rows.length) {
    document.body.insertAdjacentHTML('afterbegin', '<div style="padding:8px 26px;background:#a8431f;color:#fff">data.js carries ' +
      R.rows.length + ' rows, the build says ' + R.counts.ranked + '</div>');
  }
  route();
})();
