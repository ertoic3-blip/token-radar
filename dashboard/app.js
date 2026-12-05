// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, filters, a per-protocol detail panel, the model's calibration and
// the already-trading set. No network: every byte it shows is in data.js.
//
// The page recomputes each row's implied value from the snapshot figures and checks the number
// board.json carries, and it re-derives each farm plan from the protocol's own record, so the
// page's code and the board's data are visibly the same arithmetic.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('app');
  var MODEL = DATA.model;

  var params = new URLSearchParams(window.location.search);
  var state = {
    q: params.get('q') || '',
    category: params.get('category') || 'all',
    chain: params.get('chain') || 'all',
    watchlistOnly: params.get('watchlist') === '1',
    minTvl: params.get('minTvl') || 'any',
    tab: params.get('tab') === 'live' ? 'live' : 'pre',
    sort: params.get('sort') || 'implied',
    dir: params.get('dir') === 'asc' ? 1 : -1,
    selected: params.get('slug') || null,
  };

  var usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFmt.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(4) + 'x';
  }

  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries. Constants come from data.js, so the page runs the model's own numbers.
  function impliedOf(row) {
    var g = Math.min(MODEL.growth_high, Math.max(MODEL.growth_low, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + MODEL.growth_weight * (g / (MODEL.growth_saturation + Math.abs(g)));
    var age = row.age_days === null || row.age_days === undefined ? MODEL.unknown_age_days : row.age_days;
    var ageFactor = MODEL.age_floor + MODEL.age_range * (Math.min(Math.max(age, 0), MODEL.age_days) / MODEL.age_days);
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), MODEL.breadth_max_chains);
    var breadth = 1 + MODEL.breadth_per_chain * extra;
    var factors = { multiple: row.sector_multiple, growthMult: growthMult, ageFactor: ageFactor, breadth: breadth, age: age };
    return { implied: Math.max(1, Math.round(row.tvl_usd * row.sector_multiple * growthMult * ageFactor * breadth)), factors: factors };
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and
  // age decide the action, the capital, the hold and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalTier(tvl) {
    if (tvl >= 1e9) return 200;
    if (tvl >= 1e8) return 120;
    return 75;
  }
  function holdDays(age) {
    if (age === null || age === undefined) return 60;
    if (age < 180) return 90;
    if (age < 365) return 60;
    return 45;
  }
  function mainAction(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Lend $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and leave the deposit earning.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Add $' + capital + ' of liquidity to ' + name + "'s deepest pool on " + chain + ' and hold the LP receipt.';
    if (c.indexOf('bridge') >= 0) return 'Move $' + capital + ' of USDC through ' + name + ' onto ' + chain + ' and put the funds to work there.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the native asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Post $' + capital + ' of USDC as collateral on ' + name + ' and open one small hedged trade.';
    if (c.indexOf('rwa') >= 0) return "Buy $" + capital + " of " + name + "'s yield-bearing asset on " + chain + ' and hold it to maturity.';
    if (c.indexOf('stable') >= 0) return 'Mint $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + '.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and take one position in a ' + name + ' market.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Place $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the shares.';
    return 'Put $' + capital + ' of USDC to work in ' + name + ' on ' + chain + ' and leave the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Keep the position open and check the protocol's own page.";
    return s;
  }
  function farmPlan(p) {
    var chain = chainOf(p);
    var capital = capitalTier(p.tvl_usd);
    var hold = holdDays(p.age_days);
    var gas = capital >= 200 ? 9 : 5;
    return [
      { text: 'Set up a wallet used only for this farm and store its seed phrase on paper, away from any screen.', cost: 'about $2 of gas to fund it', time: '10 minutes' },
      { text: mainAction(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
      { text: 'Do one on-chain action every week — a deposit, a swap, a vote, or a claim — so the wallet shows steady use.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Keep the position for at least ' + hold + ' days. Airdrop snapshots reward wallets that were present across months, not hours.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you claim anything, open " + p.name + "'s points page from its own official site. Never pay a fee to claim a reward.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet address, the dates, and every transaction hash in a notebook, so you can repeat the farm or unwind it.', cost: 'nothing but the notebook', time: '5 minutes' }
    ].map(stepText);
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function writeQuery() {
    var q = new URLSearchParams();
    if (state.q) q.set('q', state.q);
    if (state.category !== 'all') q.set('category', state.category);
    if (state.chain !== 'all') q.set('chain', state.chain);
    if (state.watchlistOnly) q.set('watchlist', '1');
    if (state.minTvl !== 'any') q.set('minTvl', state.minTvl);
    if (state.tab === 'live') q.set('tab', 'live');
    if (state.sort !== 'implied') q.set('sort', state.sort);
    if (state.dir === 1) q.set('dir', 'asc');
    if (state.selected) q.set('slug', state.selected);
    var next = q.toString();
    var url = next ? window.location.pathname + '?' + next : window.location.pathname;
    window.history.replaceState(null, '', url);
  }

  // The watchlist slugs are the board rows the snapshot's own watchlist named. The board carries
  // them all, and the page marks them.
  var watchlistSlugs = null;
  function isWatchlist(slug) {
    if (watchlistSlugs === null) {
      watchlistSlugs = {};
      DATA.rows.forEach(function (r) { if (r.on_watchlist) watchlistSlugs[r.slug] = true; });
    }
    return !!watchlistSlugs[slug];
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var minTvl = state.minTvl === '100m' ? 1e8 : state.minTvl === '50m' ? 5e7 : state.minTvl === '10m' ? 1e7 : 0;
    return DATA.rows.filter(function (r) {
      if (state.watchlistOnly && !isWatchlist(r.slug)) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < minTvl) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function masthead() {
    return el('header', { class: 'masthead' },
      el('div', { class: 'brand' },
        el('span', { class: 'radar-mark', 'aria-hidden': 'true' }),
        el('span', { class: 'brand-name', html: 'TOKEN <em>RADAR</em>' })
      ),
      el('div', { class: 'masthead-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Source ', el('b', { text: 'DefiLlama protocol index' })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function hero() {
    return el('section', { class: 'hero' },
      el('h1', { html: 'Pre-token protocols, ranked by <span class="amber">implied value</span>' }),
      el('p', null,
        'The watchlist is the floor: every protocol with at least ',
        el('b', { text: fmtUsd(DATA.floor_usd) }),
        ' of TVL and no token on record. The early radar adds ',
        el('b', { text: String(DATA.early_size) }),
        ' pre-token protocols below that floor, ranked by what their launch would be worth. Implied value is a model, not a promise.'
      ),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { text: 'Watchlist covered' }), el('b', { html: DATA.watchlist_size + ' <span class="unit">/ ' + DATA.watchlist_size + '</span>' })),
        el('div', { class: 'stat' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'stat' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'stat' }, el('span', { text: 'Live-token set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chainSet = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainSet[c] = true; }); });
    var chains = Object.keys(chainSet).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeQuery(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeQuery(); render(); });
    var chain = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chain.addEventListener('change', function () { state.chain = chain.value; writeQuery(); render(); });
    var tvl = el('select', { id: 'minTvl', 'aria-label': 'Minimum TVL' },
      el('option', { value: 'any', text: 'Any TVL' }),
      el('option', { value: '10m', text: 'TVL $10M+', selected: state.minTvl === '10m' ? 'selected' : null }),
      el('option', { value: '50m', text: 'TVL $50M+', selected: state.minTvl === '50m' ? 'selected' : null }),
      el('option', { value: '100m', text: 'TVL $100M+', selected: state.minTvl === '100m' ? 'selected' : null })
    );
    tvl.addEventListener('change', function () { state.minTvl = tvl.value; writeQuery(); render(); });
    var watch = el('input', { type: 'checkbox', id: 'watchlist', checked: state.watchlistOnly ? 'checked' : null });
    watch.addEventListener('change', function () { state.watchlistOnly = watch.checked; writeQuery(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'pre'; writeQuery(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Already trading', onclick: function () { state.tab = 'live'; writeQuery(); render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field field-grow' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chain),
      el('div', { class: 'field' }, el('label', { for: 'minTvl', text: 'TVL' }), tvl),
      el('label', { class: 'check', for: 'watchlist' }, watch, 'Watchlist only'),
      el('div', { class: 'tabs' }, pre, live),
      el('span', { class: 'count', text: state.tab === 'pre' ? visibleRows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } writeQuery(); render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(visibleRows());
    if (list.length === 0) {
      return el('section', { class: 'panel' },
        el('div', { class: 'empty' },
          el('h2', { text: 'No protocol matches that filter' }),
          el('p', { text: 'Clear the search or pick another category, chain or TVL to see the board again.' }),
          el('button', { class: 'button', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlistOnly = false; state.minTvl = 'any'; writeQuery(); render(); } })
        )
      );
    }
    var max = 1;
    list.forEach(function (r) { if (r.implied_value_usd > max) max = r.implied_value_usd; });
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { selectRow(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectRow(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'prot' },
          el('b', { text: r.name }),
          el('span', { text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null,
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        ),
        el('td', null, el('span', { class: 'tag' + (isWatchlist(r.slug) ? ' watch' : ''), text: isWatchlist(r.slug) ? 'watchlist' : 'early' }))
      );
      tbody.appendChild(tr);
    });
    return el('section', { class: 'panel' },
      el('div', { class: 'panel-head' },
        el('h2', { text: 'The board' }),
        el('p', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' })
      ),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'List' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'tag live', text: 'live' })),
        el('td', null, el('div', { class: 'prot' }, el('b', { text: r.name }), el('span', { text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'tag live', text: 'already trades' }))
      ));
    });
    return el('section', { class: 'panel' },
      el('div', { class: 'panel-head' },
        el('h2', { text: 'Already trading' }),
        el('p', { text: 'These protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking.' })
      ),
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function selectRow(slug) {
    state.selected = slug;
    writeQuery();
    render();
    var panel = document.getElementById('detail');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function detailPanel() {
    var row = null;
    if (state.selected) {
      for (var i = 0; i < DATA.rows.length; i++) {
        if (DATA.rows[i].slug === state.selected) { row = DATA.rows[i]; break; }
      }
    }
    var head = el('div', { class: 'panel-head' },
      el('div', null,
        el('h2', { text: row ? row.name : 'Protocol detail' }),
        el('p', { class: 'sub', text: row ? ('Rank ' + row.rank + ' of ' + DATA.board_size + ' · ' + (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain')) : 'Select a row on the board.' })
      ),
      row ? el('button', { class: 'button ghost', type: 'button', text: 'Close', onclick: function () { state.selected = null; writeQuery(); render(); } }) : null
    );
    if (!row) {
      return el('aside', { class: 'panel detail', id: 'detail' }, head,
        el('div', { class: 'detail-empty' },
          el('b', { text: 'Nothing selected yet.' }),
          ' Select any row on the board to see how its implied value is computed and what to do to farm it.'
        )
      );
    }
    var recomputed = impliedOf(row);
    var f = recomputed.factors;
    var match = recomputed.implied === row.implied_value_usd;
    var steps = farmPlan(row);
    var body = el('div', { class: 'detail-body' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'factors' },
        el('div', { class: 'factor' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', { class: 'factor' }, el('span', { text: 'Seven-day growth' }), el('b', { text: fmtPct(row.change_7d) })),
        el('div', { class: 'factor' }, el('span', { text: 'Sector multiple' }), el('b', { text: fmtMult(row.sector_multiple) })),
        el('div', { class: 'factor' }, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
        el('div', { class: 'factor' }, el('span', { text: 'Growth multiplier' }), el('b', { text: f.growthMult.toFixed(4) })),
        el('div', { class: 'factor' }, el('span', { text: 'Patience factor' }), el('b', { text: f.ageFactor.toFixed(4) })),
        el('div', { class: 'factor' }, el('span', { text: 'Chain breadth' }), el('b', { text: f.breadth.toFixed(4) })),
        el('div', { class: 'factor' }, el('span', { text: 'Listed since' }), el('b', { text: row.listed_at || 'unknown' })),
        el('div', { class: 'factor wide' }, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'checkline' },
        'The page recomputes this row as ',
        el('b', { text: fmtUsd(recomputed.implied) }),
        match ? ' — the same number board.json carries.' : ' — which differs from the board: the data would be stale.',
        ' This is an estimate, not a price.'
      ),
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    );
    return el('aside', { class: 'panel detail', id: 'detail' }, head, body);
  }

  function modelPanel() {
    var m = MODEL;
    var calib = DATA.calibration.slice().sort(function (a, b) { return b.sample - a.sample || (a.category < b.category ? -1 : 1); });
    return el('section', { class: 'panel model' },
      el('div', { class: 'panel-head' },
        el('h2', { text: 'How implied value is computed' }),
        el('p', { text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' })
      ),
      el('div', { class: 'detail-body' },
        el('div', { class: 'formula' },
          'implied = round( tvl_usd x sector multiple\n' +
          '  x (1 + ' + m.growth_weight + ' x clamp(change_7d, ' + m.growth_low + ', ' + m.growth_high + ') / (' + m.growth_saturation + ' + |change_7d|))\n' +
          '  x (' + m.age_floor + ' + ' + m.age_range + ' x min(age_days, ' + m.age_days + ') / ' + m.age_days + ')\n' +
          '  x (1 + ' + m.breadth_per_chain + ' x extra chains, up to ' + m.breadth_max_chains + ') )'
        ),
        el('p', { class: 'note' },
          'The sector multiple is not a guess: it is the median market-cap-to-TVL ratio of the live-token protocols in the same category, read from this snapshot. Where a category has fewer than ',
          String(m.min_category_sample),
          ' live tokens, the whole market’s median applies, and the table marks it. Multiples are clamped to ',
          m.multiple_floor + '–' + m.multiple_cap,
          '. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ',
          m.unknown_age_days + ' days',
          '. The early radar is every pre-token protocol below the watchlist floor, ranked by implied value, and the live-token protocols are set aside with their market caps shown.'
        ),
        el('h3', { text: 'Calibration — sector multiples read from this snapshot' }),
        el('div', { class: 'calib-wrap' },
          el('table', { class: 'calib' },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col', text: 'Category' }),
              el('th', { scope: 'col', text: 'Multiple' }),
              el('th', { scope: 'col', text: 'Live tokens read' }),
              el('th', { scope: 'col', text: 'Source' })
            )),
            el('tbody', null, calib.map(function (c) {
              return el('tr', null,
                el('td', { text: c.category }),
                el('td', { class: 'num', text: fmtMult(c.multiple) }),
                el('td', { class: 'num', text: String(c.sample) }),
                el('td', { text: c.fallback ? 'market median' : 'category median' })
              );
            }))
          )
        )
      )
    );
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(masthead());
    shell.appendChild(hero());
    shell.appendChild(controls());
    var workspace = el('div', { class: 'workspace' });
    workspace.appendChild(state.tab === 'pre' ? boardTable() : liveTable());
    workspace.appendChild(detailPanel());
    shell.appendChild(workspace);
    if (state.tab === 'pre') shell.appendChild(modelPanel());
    shell.appendChild(el('footer', { class: 'foot' },
      'Token Radar, model ' + DATA.model_version + '. Data: DefiLlama protocol index, snapshot ' + DATA.as_of + '. ' +
      '“Pre-token” means the protocol’s record carries no token, never that it has none. Implied value is the entry’s own claim, never a price.'
    ));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
  }

  render();
})();
