// Explore (filter -> events -> battles -> one battle) and the profile page of a breaker or judge.
// Both use the same filters and the same statistics, worked out here from data/battles.json.
// Judges' individual scores (data/scores/<system>.json) are fetched only when they are needed.

const NULL = '(Null)';
const CATEGORY_NAMES = { over: 'Overall', phys: 'Physical', arti: 'Artistic', inte: 'Interpretive', tech: 'Technique', vari: 'Variety',
  perf: 'Performativity', musi: 'Musicality', crea: 'Creativity', pers: 'Personality', voca: 'Vocabulary', orig: 'Originality',
  exec: 'Execution', redp: 'Points to red', blup: 'Points to blue' };
const VOTE_SYSTEMS = ['Traditional', 'RoundByRound'];
const num = (n) => (n === null || n === undefined || Number.isNaN(n) ? '-' : n.toLocaleString());
const dec = (n) => (n === null || n === undefined || Number.isNaN(n) ? '-' : (Math.round(n * 100) / 100 + 0).toLocaleString());
const pct = (n, all) => (all ? Math.round((100 * n) / all) : 0);
const dash = '<span class="muted">-</span>';
// the same rule as analytics.key in the pipeline: one person whatever the capitals, accents and spaces
const personKey = (s) => s.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '') || s.trim().toLowerCase();

// A battle's stage is the competition and its bracket phase in one: "1vs1 B-Girls Adult Top 16 KnockOut".
// The competition is what is left once the phase is cut off; the phase is shown as the battle's Stage.
const PHASE = /\s*[-–:,]?\s*\b(?:top\s*\d+|finals?|semi[- ]?finals?|quarter[- ]?finals?|round\s*-?robin|pre\s*-?qualifiers?|knock\s*-?outs?|group\s+\w+|battle\s+for\s+(?:3rd|third)|3rd\s+place|third\s+place|prelims?|preselection|elimination|best\s*\d+|last\s*\d+)\b.*$/i;
const competitionOf = (stage) => String(stage || '').replace(PHASE, '').trim() || String(stage || '') || NULL;
const phaseOf = (stage) => { const c = competitionOf(stage); return String(stage || '').slice(c.length).trim() || String(stage || ''); };

// ---- the battles, as objects. Battles whose system is uncertain are held out, as everywhere else.
let BATTLES = [];
const JUDGE_NAMES = {};
function loadBattles() {
  const C = DATA.C;
  BATTLES = DATA.rows.map((r, i) => {
    const [city, country] = DATA.places[r[C.file]] || [], judges = String(r[C.judge_names] || '').split(', ').filter(Boolean);
    return { n: r[C.n], file: r[C.file], idx: r[C.idx], year: r[C.year], date: r[C.date], md: r[C.md], event: r[C.event], stage: r[C.stage],
      red: r[C.red], blue: r[C.blue], winner: r[C.winner], system: r[C.system], panel: r[C.judges], source: r[C.source], url: r[C.url],
      rk: r[C.rk], bk: r[C.bk], video: r[C.video], rounds: r[C.rounds], early: r[C.early], sets: r[C.sets], inputs: r[C.inputs],
      seats: r[C.seats], bracket: r[C.bracket], judges, jk: judges.map(personKey), text: DATA.text[i],
      places: country || city ? [country, city && country ? `${city}, ${country}` : city].filter(Boolean) : [] };
  }).filter((b) => b.system !== UNCERTAIN);
}

// ---- filters
const BRACKETS = ['Final only', 'Top 4', 'Top 8', 'Top 16', 'Top 32', 'Top 64', 'Top 128', 'Round robin', 'Prequalifier', 'Other'];
// the fields picked from a list: what a battle has for each (several for people), how a value is written, what the null means
const PICKS = {
  place: { label: 'Location', of: (b) => (b.places.length ? b.places : [NULL]), missing: 'no location' },
  system: { label: 'Judging system', of: (b) => [b.system] },
  breaker: { label: 'Competitors include', of: (b) => [b.rk, b.bk].filter(Boolean), say: (k) => NAMES[k] || k },
  judge: { label: 'Judges include', of: (b) => b.jk, say: (k) => JUDGE_NAMES[k] || k },
  bracket: { label: 'Bracket', of: (b) => [b.bracket], order: BRACKETS, tip: 'The whole bracket or phase. The sources do not say which round of it a battle was' },
  rounds: { label: 'Number of rounds', of: (b) => [b.rounds === null ? NULL : String(b.rounds)], order: ['1', '2', '3', '4', '5', NULL], missing: 'no round count',
    tip: 'Traditional judging is one vote at the end, so it has no round count' },
  early: { label: 'Decided early', of: (b) => [b.early === null ? NULL : b.early ? 'Yes' : 'No'], order: ['Yes', 'No', NULL], missing: 'no round results',
    tip: 'Yes: one side had already won enough rounds before the last one, such as the first 2 of 3' },
  source: { label: 'Source', of: (b) => [b.source], say: (v) => SOURCE_NAMES[v] || v },
};
const emptyFilters = () => ({ q: '', name: '', from: '', to: '', picks: {} });

function inDates(b, from, to) {
  if (!from && !to) return true;
  // an event that has only a year counts when that whole year is inside the range
  const first = b.date || (b.year ? `${b.year}-01-01` : null), last = b.date || (b.year ? `${b.year}-12-31` : null);
  return Boolean(first) && (!from || first >= from) && (!to || last <= to);
}
function matches(b, f, skip) {
  if (f.words?.length && !f.words.every((w) => b.text.includes(w))) return false;
  if (f.name && !b.event.toLowerCase().includes(f.name.toLowerCase())) return false;
  if (skip !== 'dates' && !inDates(b, f.from, f.to)) return false;
  for (const k in f.picks) if (k !== skip && !PICKS[k].of(b).some((v) => f.picks[k].has(v))) return false;
  return true;
}
function apply(list, f) {
  f.words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((b) => matches(b, f));
}
// battles a filter left out only because the data is null, so that a gap is never mistaken for a result
function leftOut(list, f) {
  const out = [];
  if (f.from || f.to) out.push([list.filter((b) => !b.date && !inDates(b, f.from, f.to) && matches(b, f, 'dates')).length, 'no exact date']);
  for (const k in f.picks) {
    if (PICKS[k].missing && !f.picks[k].has(NULL)) out.push([list.filter((b) => PICKS[k].of(b)[0] === NULL && matches(b, f, k)).length, PICKS[k].missing]);
  }
  return out.filter(([n]) => n).map(([n, why]) => `${num(n)} with ${why}`).join(', ');
}
function filterWords(f) {
  const out = [['Search', f.q], ['Event name', f.name], ['From', f.from], ['To', f.to]];
  for (const k in f.picks) out.push([PICKS[k].label, [...f.picks[k]].map(PICKS[k].say || String).join(', ')]);
  return out.filter(([, v]) => v);
}

// A list to tick, with a box to search it. options: () => [[value, label, count]]. one: pick a single value.
function openPicker(button, options, picked, change, one) {
  const open = document.getElementById('colmenu')?.dataset.col === button.id;
  document.getElementById('colmenu')?.remove();
  if (open) return;
  const all = options(), menu = document.createElement('div');
  menu.id = 'colmenu';
  menu.dataset.col = button.id;
  menu.innerHTML = `${all.length > 12 ? '<input type="search" placeholder="Find" autocomplete="off">' : ''}
    <div class="menu-links"><a data-act="none">Clear</a></div><div class="menu-values"></div><p class="note"></p>`;
  document.body.append(menu);
  const at = button.getBoundingClientRect(), find = menu.querySelector('input');
  menu.style.top = `${at.bottom + scrollY + 4}px`;
  menu.style.left = `${Math.max(8, Math.min(at.left + scrollX, scrollX + innerWidth - menu.offsetWidth - 8))}px`;
  const list = () => {
    const q = (find?.value || '').toLowerCase(), hits = all.filter(([v, l]) => l.toLowerCase().includes(q));
    // what is ticked stays at the top, so it can always be found and unticked
    hits.sort((a, b) => picked.has(b[0]) - picked.has(a[0]));
    menu.querySelector('.menu-values').innerHTML = hits.slice(0, 200).map(([v, l, n]) => `<label>
      <input type="checkbox" value="${esc(v)}" ${picked.has(v) ? 'checked' : ''}><span>${esc(l)}</span><span class="muted">${num(n)}</span></label>`).join('')
      || '<p class="note">Nothing matches.</p>';
    menu.querySelector(':scope > .note').textContent = hits.length > 200 ? `Showing 200 of ${num(hits.length)}. Type to narrow.` : '';
  };
  if (find) { find.oninput = list; find.focus(); }
  menu.onclick = (e) => {
    e.stopPropagation();
    if (e.target.dataset.act === 'none') { picked.clear(); change(); list(); }
  };
  menu.onchange = (e) => {
    if (e.target.type !== 'checkbox') return;
    if (one) picked.clear();
    e.target.checked ? picked.add(e.target.value) : picked.delete(e.target.value);
    change();
    if (one) menu.remove();
  };
  menu.onkeydown = (e) => { if (e.key === 'Escape') { menu.remove(); button.focus(); } };
  list();
}
function tally(list, of, say = String, order) {
  const count = new Map();
  for (const b of list) for (const v of new Set(of(b))) count.set(v, (count.get(v) || 0) + 1);
  const out = [...count].map(([v, n]) => [v, say(v), n]);
  return order ? out.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])) : out.sort((a, b) => (a[0] === NULL) - (b[0] === NULL) || b[2] - a[2]);
}

// The search box, the Filter button and the fields behind it. pool: () => the battles to choose from.
function filterPanel(box, { id, pool, change, clearing }) {
  const f = emptyFilters();
  box.innerHTML = `<div class="filters">
      <button data-act="toggle" aria-expanded="false">Filter</button>
      <input type="search" data-f="q" placeholder="Search event, competitor or judge" aria-label="Search" autocomplete="off">
      <button data-act="clear" hidden>Clear filters</button>
    </div>
    <div class="fields" hidden>
      <label title="Events with this anywhere in their name">Event name includes<input type="text" data-f="name" autocomplete="off"></label>
      <label title="Events on or after this day. An event with only a year counts when the whole year is in range">From<input type="date" data-f="from"></label>
      <label title="Events on or before this day. An event with only a year counts when the whole year is in range">To<input type="date" data-f="to"></label>
      ${Object.entries(PICKS).map(([k, p]) => `<label data-field="${k}" ${p.tip ? `title="${esc(p.tip)}"` : ''}>${p.label}<button type="button" id="${id}-${k}" data-pick="${k}">Any</button></label>`).join('')}
    </div>
    <p class="note leftout" hidden></p>`;
  const fields = box.querySelector('.fields'), toggle = box.querySelector('[data-act=toggle]');
  function draw() {
    const set = filterWords(f).length - Boolean(f.q);
    toggle.textContent = set ? `Filter (${set})` : 'Filter';
    toggle.classList.toggle('set', set > 0);
    box.querySelector('[data-act=clear]').hidden = !filterWords(f).length;
    fields.querySelectorAll('[data-pick]').forEach((b) => {
      const k = b.dataset.pick, v = [...(f.picks[k] || [])];
      b.textContent = !v.length ? 'Any' : v.length === 1 ? (PICKS[k].say || String)(v[0]) : `${v.length} selected`;
      b.classList.toggle('set', v.length > 0);
    });
    const gone = filterWords(f).length ? leftOut(pool(), f) : '', note = box.querySelector('.leftout');
    note.hidden = !gone;
    note.textContent = `Left out because the data is null: ${gone}.`;
  }
  const update = () => { f.words = f.q.toLowerCase().split(/\s+/).filter(Boolean); draw(); change(f); };
  box.addEventListener('input', (e) => { if (e.target.dataset.f) { f[e.target.dataset.f] = e.target.value.trim(); update(); } });
  box.addEventListener('click', (e) => {
    const act = e.target.dataset.act, k = e.target.dataset.pick;
    if (act === 'toggle') { fields.hidden = !fields.hidden; toggle.setAttribute('aria-expanded', String(!fields.hidden)); }
    if (act === 'clear') { clearing?.(); api.reset(); }
    if (!k) return;
    e.preventDefault();
    e.stopPropagation();            // the page closes any open list when it is clicked
    const p = PICKS[k], picked = f.picks[k] || new Set();
    openPicker(e.target, () => tally(pool().filter((b) => matches(b, f, k)), p.of, p.say, p.order), picked, () => {
      if (picked.size) f.picks[k] = picked; else delete f.picks[k];
      update();
    });
  });
  const api = {
    f, draw,
    reset(next = {}) {
      Object.assign(f, emptyFilters(), next);
      box.querySelectorAll('[data-f]').forEach((i) => { i.value = f[i.dataset.f]; });
      update();
    },
  };
  return api;
}

// ---- statistics
const SCORES = {};          // system -> promise of { cats, battles: Map(battle number -> input sets) }
function scoresOf(system) {
  return SCORES[system] ??= get(`data/scores/${system}.json`).then((d) => {
    const width = 2 + d.cats.length, battles = new Map();
    for (const [n, flat] of d.battles) {
      const sets = [];
      for (let i = 0; i < flat.length; i += width) sets.push(flat.slice(i, i + width));
      battles.set(n, sets);
    }
    return { cats: d.cats, battles };
  }).catch((err) => { delete SCORES[system]; throw err; });
}

function countsOf(list) {
  const uniq = (of) => new Set(list.flatMap(of)).size, sum = (k) => list.reduce((n, b) => n + (b[k] || 0), 0);
  return { events: uniq((b) => [b.file]), battles: list.length, rounds: sum('rounds'), sets: sum('sets'), inputs: sum('inputs'),
    people: uniq((b) => [b.rk, b.bk].filter(Boolean)), judges: uniq((b) => b.jk) };
}
const COUNT_ROWS = [
  ['events', 'Events', 'Events with at least one battle that matches'],
  ['battles', 'Battles', 'Battles that match'],
  ['rounds', 'Rounds', 'Added up over battles that have a round count. Traditional battles have none'],
  ['sets', 'Judge input sets', 'One judge deciding one round. Each tiebreaker vote is one more'],
  ['inputs', 'Judge inputs', 'Input sets times the categories scored. Votes and single sliders count as one each. An overall score is the sum of its categories, so it is not counted again'],
  ['people', 'Unique competitors', 'Different competitors, matched by name'],
  ['judges', 'Unique judges', 'Different judges, matched by name'],
];

// Highest, middle, lowest, average and spread of a list of numbers
function spread(values) {
  if (!values.length) return null;
  const v = [...values].sort((a, b) => a - b), mid = v.length >> 1, mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { max: v.at(-1), median: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, min: v[0], mean,
    sd: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) };
}
const SPREAD_ROWS = [['max', 'Maximum'], ['median', 'Median'], ['min', 'Minimum'], ['mean', 'Mean'], ['sd', 'Standard deviation']];

// The scores of one system over these battles, per category. who says whose view to take:
//   none            how far each judge leaned, whichever side it was for
//   {judge: key}    the same, for that judge's own scores
//   {breaker: key}  as scored for that breaker: above zero is in their favor, below zero is for the opponent
//   {everyone: 1}   the same for every breaker, so each score counts once for each side
function categoriesOf(data, system, list, who = {}) {
  const points = system === 'PointsPerRound', votes = VOTE_SYSTEMS.includes(system), signed = Boolean(who.breaker || who.everyone);
  const keys = ['over', ...data.cats], values = keys.map(() => []);
  for (const b of list) {
    for (const set of data.battles.get(b.n) || []) {
      if (who.judge && b.jk[set[0] - 1] !== who.judge) continue;
      const sides = who.everyone ? [-1, 1] : who.breaker ? [b.rk === who.breaker ? -1 : 1] : [0];     // red scores are negative
      for (const side of sides) {
        keys.forEach((k, i) => {
          let v = set[i + 1];
          if (points && signed && i && side > 0) v = set[i === 1 ? 3 : 2];       // points for, then points against
          if (v === null || v === undefined) return;
          values[i].push(points && i ? v : votes ? (signed ? v * side : v) : signed ? v * side : Math.abs(v));
        });
      }
    }
  }
  const names = keys.map((k, i) => (points && signed && i ? ['Points for', 'Points against'][i - 1] : CATEGORY_NAMES[k] || k));
  if (votes) {
    const all = values[0].length, count = (x) => values[0].filter((v) => v === x).length;
    const rows = signed ? [['Votes for', 1], ['Votes against', -1], ['Ties', 0]] : [['Red', -1], ['Blue', 1], ['Ties', 0]];
    return { n: all, head: ['Votes', 'Share'], rows: rows.map(([l, x]) => [l, num(count(x)), all ? `${pct(count(x), all)}%` : '-']) };
  }
  const s = values.map(spread);
  return { n: values[0].length, head: names, rows: SPREAD_ROWS.map(([k, l]) => [l, ...s.map((x) => (x ? dec(x[k]) : '-'))]) };
}

const tableHtml = (head, rows, cls = '') => `<div class="scroll"><table class="stat ${cls}"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th scope="row">${esc(c)}</th>`)).join('')}</tr>`).join('')}</tbody></table></div>`;

function roundsByJudges(list) {
  const panels = [...new Set([3, 5, 7, 9, ...list.map((b) => b.panel)])].sort((a, b) => a - b);
  const rounds = [...new Set([1, 2, 3, 4, 5, ...list.map((b) => b.rounds).filter(Boolean)])].sort((a, b) => a - b);
  if (list.some((b) => b.rounds === null)) rounds.push(null);
  const cell = (keep) => { const n = list.filter(keep).length; return `${num(n)} (${pct(n, list.length)}%)`; };
  const row = (name, keep) => [name, cell(keep), ...panels.map((p) => cell((b) => keep(b) && b.panel === p))];
  return { head: ['', 'Total', ...panels.map((p) => (p ? `${p} judge${p === 1 ? '' : 's'}` : 'Null'))], wide: true,
    rows: [row('Total', () => true), ...rounds.map((r) => row(r === null ? 'Null' : `${r} round${r === 1 ? '' : 's'}`, (b) => b.rounds === r))] };
}

// Statistics blocks, in one shape so they can be drawn and downloaded alike: [{ title, sub, head, rows, note }]
function drawBlocks(el, blocks) {
  el.innerHTML = blocks.map((b, i) => `${b.title && b.title !== blocks[i - 1]?.title ? `<h2>${esc(b.title)}</h2>` : ''}
    <div class="block${b.wide ? ' wide' : ''}">${b.sub ? `<h4>${esc(b.sub)}</h4>` : ''}${b.rows ? tableHtml(b.head, b.rows) : ''}${b.note ? `<p class="note">${esc(b.note)}</p>` : ''}</div>`).join('');
  // plain-English explanations on the rows that need one
  el.querySelectorAll('th[scope=row]').forEach((th) => { const r = COUNT_ROWS.find(([, l]) => l === th.textContent); if (r) th.title = r[2]; });
}
function downloadBlocks(blocks, title, file, filters) {
  const rows = blocks.filter((b) => b.rows).flatMap((b) => b.rows.flatMap((r) => r.slice(1).map((v, i) => [b.title || '', b.sub || '', r[0], b.head[i + 1], v])));
  askDownload({ title, name: `breaking_${file}`, count: rows.length, filters, make: () => ({ header: ['Section', 'Group', 'Row', 'Column', 'Value'], rows }) });
}

// ---- one battle, drawn as a grid of rounds and judges. Also used by the Dataset tab.
function battleGrid(b, keys = {}) {
  const rounds = scoreCells(b), order = roundOrder(rounds);
  if (!order.length) return '<span class="muted">No judge-level scores recorded.</span>';
  const seats = [...new Set(order.flatMap((r) => Object.keys(rounds[r])))].sort((x, y) => x - y);
  const points = b.system === 'PointsPerRound';
  const side = (v) => (v === undefined || v === '' ? null : v === 'red' || +v < 0 ? 'red' : v === 'blue' || +v > 0 ? 'blue' : 'tie');
  const cats = CATEGORY_NAMES, colon = (list) => `${list.filter((s) => s === 'red').length}:${list.filter((s) => s === 'blue').length}`;
  const call = (r, j) => { const c = rounds[r][j]; return c ? side(c.over ?? c.vote) : null; };
  const cell = (r, j) => {
    const c = rounds[r][j], s = call(r, j);
    if (!s) return `<td>${dash}</td>`;
    const v = c.over ?? c.vote, word = { red: 'Red', blue: 'Blue', tie: 'Tie' }[s];
    const text = points ? `${c.redp ?? '-'}:${c.blup ?? '-'}` : isNaN(v) || s === 'tie' ? word : String(Math.abs(+v));
    return `<td><span class="vote ${s}" title="${word}">${esc(text)}</span></td>`;
  };
  // the categories are named once, down the side. Each score is a bar from the middle toward the breaker it favored,
  // on the same side as their name above, and every bar in the battle is drawn to one scale.
  const partsOf = (r) => (points ? [] : [...new Set(seats.flatMap((j) => Object.keys(rounds[r][j] || {})))].filter((k) => cats[k] && k !== 'over'));
  const most = Math.max(0.0001, ...order.flatMap((r) => partsOf(r).flatMap((k) => seats.map((j) => Math.abs(+rounds[r][j]?.[k] || 0)))));
  const part = (r, k) => {
    const sides = seats.map((j) => side(rounds[r][j]?.[k]));
    return `<tr class="part"><th scope="row">${esc(cats[k])}</th>${seats.map((j, i) => {
      const s = sides[i], size = Math.abs(+rounds[r][j]?.[k]);
      if (!s) return `<td>${dash}</td>`;
      return `<td title="${esc(cats[k])}, for ${s === 'tie' ? 'neither' : s}"><b class="${s}">${size}</b><span class="div ${s}">${s === 'tie' ? '' : `<i style="width:${(50 * size) / most}%"></i>`}</span></td>`;
    }).join('')}<td title="Judges whose ${esc(cats[k].toLowerCase())} score favored red, then blue">${colon(sides)}</td></tr>`;
  };
  const score = b.cells['breaker 1 round wins'] && +b.cells['battle rounds'] > 1
    ? `${b.cells['breaker 1 round wins']}:${b.cells['breaker 2 round wins']}` : colon(seats.map((j) => call(order.at(-1), j)));
  const name = (n, k, cls) => `<span class="${cls}${b.winner && b.winner === n ? ' won' : ''}">${k ? `<a class="plink" data-breaker="${esc(k)}">${esc(n)}</a>` : esc(n)}${b.winner && b.winner === n ? ' <i>Winner</i>' : ''}</span>`;
  const judge = (j) => { const n = b.judges[j - 1]; return n ? `<a class="plink" data-judge="${esc(n)}">${esc(n)}</a>` : `Judge ${j}`; };
  const link = (url, text) => (url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${text}</a>` : '');
  const raw = Object.values(rounds).some((r) => Object.values(r).some((c) => Object.keys(c).some((k) => !cats[k] && k !== 'vote')));
  return `<div class="result">
    <div class="versus">${name(b.red, keys.rk, 'red')}<b title="Rounds won, or votes when there is a single decision">${esc(score)}</b>${name(b.blue, keys.bk, 'blue')}</div>
    <div class="scroll"><table class="grid" style="--judges:${seats.length}"><thead><tr><th></th>${seats.map((j) => `<th>${judge(j)}</th>`).join('')}<th title="Judges for red, then for blue">Votes</th></tr></thead>
      ${order.map((r) => `<tbody><tr class="round"><th scope="row">${roundName(r)}</th>${seats.map((j) => cell(r, j)).join('')}<td>${colon(seats.map((j) => call(r, j)))}</td></tr>
        ${partsOf(r).map((k) => part(r, k)).join('')}</tbody>`).join('')}
      ${order.length > 1 ? `<tfoot><tr><th scope="row" title="Rounds each judge gave to red, then to blue">Rounds</th>${seats.map((j) => `<td>${colon(order.map((r) => call(r, j)))}</td>`).join('')}<td></td></tr></tfoot>` : ''}
    </table></div>
    <p class="key">${[link(b.video, 'Watch the battle'), link(b.url, 'Source page'), raw ? '<a data-act="raw">All scores as numbers</a>' : ''].filter(Boolean).join(' · ')}</p>
    ${raw ? `<div class="raw" hidden>${scoreTables(rounds, b)}</div>` : ''}</div>`;
}
document.addEventListener('click', (e) => {
  if (e.target.dataset?.act === 'raw') e.target.closest('.result').querySelector('.raw').hidden ^= true;
});

async function eventFile(file) {
  const path = DATA.files[file];
  return eventCache[path] ??= await get('data/events/' + path);
}
// fill a row's detail with one battle
async function showBattle(td, b) {
  td.innerHTML = '<div class="ev"><span class="muted">Loading…</span></div>';
  try {
    const ev = await eventFile(b.file);
    td.firstChild.innerHTML = battleGrid(ev.battles[b.idx], b);
  } catch { td.firstChild.textContent = 'Could not load this battle. Try again.'; }
}

// ---- an event opened: its competitions (1vs1 B-Boys, 1vs1 B-Girls...). One click more opens a competition's battles.
async function showEvent(td, row) {
  td.innerHTML = '<div class="ev"><span class="muted">Loading…</span></div>';
  const box = td.firstChild;
  let ev;
  try { ev = await eventFile(row.k); } catch { box.textContent = 'Could not load this event. Try again.'; return; }
  const info = window.ANALYTICS?.events.find((e) => e.name === row.name);
  const facts = info ? [info.field && `Field ${num(info.field)}`, info.unanimous !== null && `${info.unanimous}% of rounds unanimous`,
    info.one_vote !== null && `${info.one_vote}% decided by one vote`].filter(Boolean).join(' · ') : '';
  box.innerHTML = facts || ev.url ? `<p class="key" title="Field: average Elo today of the eight highest-rated breakers who entered. The percentages cover the whole event">${esc(facts)}${
    ev.url ? `${facts ? ' · ' : ''}<a href="${esc(ev.url)}" target="_blank" rel="noopener">Source page</a>` : ''}</p>` : '';
  const comps = new Map();
  for (const b of row.list) { const c = competitionOf(b.stage); if (!comps.has(c)) comps.set(c, []); comps.get(c).push(b); }
  const rows = [...comps].map(([name, list]) => {
    const judges = new Map();
    list.forEach((x) => x.jk.forEach((k, i) => judges.set(k, JUDGE_NAMES[k] || x.judges[i])));
    return { k: name, name, event: row.name, title: `${row.name}, ${name}`, list,
      system: [...new Set(list.map((x) => x.system))].join(', '), people: countsOf(list).people, battles: list.length,
      judges: judges.size, names: [...judges.values()].join(', ') };
  });
  const part = document.createElement('div');
  part.innerHTML = '<div class="filters"></div><div class="scroll"><table class="rank comps"></table></div><div class="pager"></div>';
  box.append(part);
  rankTable(part.querySelector('table'), part.querySelector('.pager'), [
    ['name', 'Competition', { fmt: (r) => `<b>${esc(r.name)}</b>`, tip: 'The category, as the source names it without the bracket part. Click a row for its battles' }],
    ['system', 'Judging system', { tip: 'How the battles were judged' }],
    ['people', 'Entrants', { num: true, tip: 'Different competitors in the battles that match' }],
    ['battles', 'Battles', { num: true, tip: 'Battles that match. Only 1 vs 1 battles are recorded' }],
    ['judges', 'Judges', { num: true, tip: 'Different judges in the battles that match' }],
    ['names', 'Judge names', { fmt: (r) => `<span class="names" title="${esc(r.names)}">${esc(r.names) || dash}</span>`, tip: 'Everyone who judged the battles that match' }],
  ], { pageSize: 25, tools: part.querySelector('.filters'), file: 'event_competitions', title: `${row.name}, competitions`, total: () => rows.length,
    outside: () => [['Event', row.name], ...filterWords(EXPLORE.f)], onRow: () => '',
    onOpen: (td, c) => { td.innerHTML = '<div class="ev"></div>'; showBattles(td.firstChild, c, ev); } }).set(rows);
}

// ---- a competition opened: its battles, one table per judging system, with that system's columns
function showBattles(box, row, ev) {
  const systems = Object.groupBy ? Object.groupBy(row.list, (b) => b.system) : row.list.reduce((o, b) => ((o[b.system] ??= []).push(b), o), {});
  const several = Object.keys(systems).length > 1;
  for (const [system, list] of Object.entries(systems)) {
    const part = document.createElement('div');
    part.innerHTML = `<div class="filters">${several ? `<h4>${esc(system)}</h4>` : ''}</div><div class="scroll"><table class="rank battles"></table></div><div class="pager"></div>`;
    box.append(part);
    const full = list.map((b) => {
      const battle = ev.battles[b.idx], rounds = scoreCells(battle), out = { ...b, k: String(b.n), phase: phaseOf(b.stage) };
      const overall = (c) => c?.over ?? c?.vote;
      const way = (v) => (v === undefined || v === '' ? 0 : v === 'red' || +v < 0 ? -1 : v === 'blue' || +v > 0 ? 1 : 0);
      let red = 0, blue = 0;
      for (const r in rounds) {
        for (const j in rounds[r]) {
          const v = overall(rounds[r][j]);
          out[`s${r}_${j}`] = v === undefined || v === '' ? null : isNaN(v) ? v : +v;
          red += way(v) < 0; blue += way(v) > 0;
        }
      }
      const c = battle.cells;
      out.roundWins = b.rounds && c['breaker 1 round wins'] !== undefined ? `${c['breaker 1 round wins']}:${c['breaker 2 round wins']}` : null;
      out.votes = `${red}:${blue}`;
      out.order = roundOrder(rounds);
      out.seatsIn = Object.fromEntries(out.order.map((r) => [r, Object.keys(rounds[r]).map(Number)]));
      return out;
    });
    const samePanel = full.every((b) => b.judges.join() === full[0].judges.join());
    const order = [...new Set(full.flatMap((b) => b.order))].sort((a, c) => (a === 'tie') - (c === 'tie') || a - c);
    const scoreCols = order.flatMap((r) => [...new Set(full.flatMap((b) => b.seatsIn[r] || []))].sort((a, c) => a - c).map((j) => {
      const key = `s${r}_${j}`, who = samePanel ? full[0].judges[j - 1] || `Judge ${j}` : `Judge ${j}`;
      const when = r === '0' ? '' : r === 'tie' ? 'Tie ' : `R${r} `;
      return [key, `${when}${esc(who)}`, { num: true,
        tip: `${roundName(r)}, ${who}. ${VOTE_SYSTEMS.includes(system) ? 'The side they chose' : 'Their overall score. Red or blue is the side it favored; below zero is red'}`,
        fmt: (x) => { const v = x[key]; if (v === null || v === undefined) return dash;
          const s = v === 'red' || v < 0 ? 'red' : v === 'blue' || v > 0 ? 'blue' : '';
          return `<span class="for ${s}" title="${esc(x.judges[j - 1] || who)}">${typeof v === 'string' ? esc(v) : v === 0 ? 'tie' : dec(Math.abs(v))}</span>`; } }];
    }));
    const person = (side, k) => [side, side === 'red' ? 'Red' : 'Blue', { tip: `Breaker on the ${side} side`,
      fmt: (x) => `<i class="tick ${side}"></i>${x[k] ? `<a class="plink" data-breaker="${esc(x[k])}">${esc(x[side])}</a>` : esc(x[side])}` }];
    rankTable(part.querySelector('table'), part.querySelector('.pager'), [
      ['phase', 'Stage', { tip: 'The part of the bracket, as the source names it' }], person('red', 'rk'), person('blue', 'bk'),
      ['winner', 'Winner', { fmt: (x) => `<b>${esc(x.winner)}</b>`, tip: 'Who won the battle' }],
      ...(system === 'Traditional' ? [] : [['rounds', 'Rounds', { num: true, tip: 'Rounds in the battle' }],
        ['roundWins', 'Round wins', { num: true, tip: 'Rounds won by red, then by blue' }]]),
      ['votes', 'Votes', { num: true, tip: 'Judge votes for red, then for blue, over every round' }], ...scoreCols,
    ], { pageSize: 25, tools: part.querySelector('.filters'), file: 'event_battles', title: `${row.title}, ${system}`, total: () => full.length,
      outside: () => [['Event', row.event], ['Competition', row.name], ['Judging system', system], ...filterWords(EXPLORE.f)], onRow: () => '', onOpen: showBattle }).set(full);
  }
}

// ---- Explore
let EXPLORE = null, eventsTable = null;
function eventRows(list) {
  const by = new Map();
  for (const b of list) { if (!by.has(b.file)) by.set(b.file, []); by.get(b.file).push(b); }
  return [...by].map(([file, mine]) => {
    const b = mine[0], c = countsOf(mine), judges = new Map();
    mine.forEach((x) => x.jk.forEach((k, i) => judges.set(k, JUDGE_NAMES[k] || x.judges[i])));
    return { k: file, name: b.event, when: b.date || (b.year ? String(b.year) : null), year: b.year, md: b.md || null,
      place: b.places.at(-1) || null, system: [...new Set(mine.map((x) => x.system))].join(', '), people: c.people, battles: mine.length,
      comps: new Set(mine.map((x) => competitionOf(x.stage))).size,
      judges: c.judges, names: [...judges.values()].join(', '), list: mine };
  });
}

function startExplore() {
  const box = $('#explore-filters'), stats = $('#explore-stats'), dates = $('#compare-dates');
  const second = { on: false, from: '', to: '' };
  let shown = [], blocks = [], turn = 0;

  async function drawStats() {
    const mine = ++turn, base = EXPLORE.f;
    const groups = [['Shown', shown]];
    if (second.on) {
      // the same filters, headings included, with only the dates changed
      const other = apply(BATTLES, { ...base, from: second.from, to: second.to });
      groups.push(['Compared', eventRows(other).filter((r) => eventsTable.keeps(r, ['when', 'md'])).flatMap((r) => r.list)]);
    }
    const counts = groups.map(([, list]) => countsOf(list));
    blocks = [{ title: 'Statistics', head: ['', ...groups.map(([n]) => n)], rows: COUNT_ROWS.map(([k, l]) => [l, ...counts.map((c) => num(c[k]))]) },
      ...groups.map(([n, list]) => ({ title: 'Battles by rounds and judges', sub: second.on ? n : '', ...roundsByJudges(list) }))];
    if (!second.on) blocks[0].head = ['', 'Total'];
    const systems = [...new Set(groups.flatMap(([, list]) => list.map((b) => b.system)))];
    const title = systems.length === 1 ? `${systems[0]} scores` : 'Scores by category';
    const pending = systems.length === 1 ? [{ title, note: 'Loading…' }] : systems.length ? [{ title, note: 'Filter to one judging system to see its categories.' }] : [];
    drawBlocks(stats, [...blocks, ...pending]);
    if (systems.length !== 1) { blocks.push(...pending); return; }
    try {
      const data = await scoresOf(systems[0]);
      if (mine !== turn) return;
      blocks.push(...groups.map(([n, list]) => ({ title, sub: second.on ? n : '', ...catBlock(categoriesOf(data, systems[0], list)) })));
      if (!VOTE_SYSTEMS.includes(systems[0])) blocks.at(-1).note = 'The size of each score, whichever side it favored.';
    } catch {
      if (mine !== turn) return;
      blocks.push({ title, note: 'Could not load the scores. Try again.' });
    }
    drawBlocks(stats, blocks);
  }

  EXPLORE = filterPanel(box, { id: 'ex', pool: () => BATTLES, clearing: () => eventsTable.clear(), change: (f) => eventsTable.set(eventRows(apply(BATTLES, f))) });
  eventsTable = rankTable($('#events-table'), $('#events-pager'), [
    ['name', 'Event', { fmt: (r) => `<b>${esc(r.name)}</b>`, tip: 'The name of the competition. Click a row for its battles' }],
    ['when', 'Year', { num: true, fmt: (r) => r.year || dash, tip: 'The year the event took place. Sorting by it puts events in date order', csv: [['Year', (r) => r.year]], group: { of: (v) => v.slice(0, 4) } }],
    ['md', 'Month', { fmt: (r) => r.md || dash, tip: 'Month and day (MM-DD). Some events record only the year', group: { of: (v) => v.slice(0, 2), label: (m) => MONTHS[+m - 1] } }],
    ['place', 'Location', { fmt: (r) => (r.place ? esc(r.place) : '<span class="muted">Null</span>'), tip: 'Where the event was held. Null when the source does not say' }],
    ['comps', 'Competitions', { num: true, tip: 'Competitions with battles that match, such as 1vs1 B-Boys and 1vs1 B-Girls. Click a row to see them' }],
    ['system', 'System', { tip: 'The judging system, or systems, of the battles that match' }],
    ['people', 'Competitors', { num: true, tip: 'Different competitors in the battles that match' }],
    ['battles', 'Battles', { num: true, tip: 'Battles that match. Only 1 vs 1 battles are recorded' }],
    ['judges', 'Judges', { num: true, tip: 'Different judges in the battles that match' }],
    ['names', 'Judge names', { fmt: (r) => `<span class="names" title="${esc(r.names)}">${esc(r.names) || dash}</span>`, tip: 'Everyone who judged the battles that match' }],
  ], { pageSize: 25, onRow: () => '', onOpen: showEvent, sort: 'when', tools: box.querySelector('.filters'), file: 'events', title: 'Events',
    total: () => new Set(BATTLES.map((b) => b.file)).size, outside: () => filterWords(EXPLORE.f),
    onView: (view) => {
      shown = view.flatMap((r) => r.list);
      $('#explore-count').textContent = `${num(view.length)} event${view.length === 1 ? '' : 's'}, ${num(shown.length)} battle${shown.length === 1 ? '' : 's'}`;
      drawStats();
    } });

  $('#compare-toggle').onclick = (e) => {
    second.on = !second.on;
    dates.hidden = !second.on;
    e.target.textContent = second.on ? 'Stop comparing' : 'Compare dates';
    drawStats();
  };
  dates.addEventListener('input', (e) => { second[e.target.name] = e.target.value; drawStats(); });
  $('#stats-download').onclick = () => downloadBlocks(blocks, 'Statistics', 'statistics',
    [...eventsTable.applied(), ...(second.on ? [['Compared dates', `${second.from || 'any'} to ${second.to || 'any'}`]] : [])]);
  EXPLORE.reset();

  OPEN.event = (name) => {
    const b = BATTLES.find((x) => x.event === name);
    if (!b) return false;
    eventsTable.clear();
    EXPLORE.reset({ name });
    goTab('explore');
    return eventsTable.open(b.file);
  };
}
const catBlock = ({ head, rows }) => ({ head: ['', ...head], rows });

// ---- profiles: one page per person, with a Competitor view and a Judge view. Address: #person/<key>/<role>
const ROLES = { competitor: { label: 'Competitor', has: (b, k) => b.rk === k || b.bk === k },
  judge: { label: 'Judge', has: (b, k) => b.jk.includes(k) } };
const PERSON = { k: null, role: 'competitor', other: new Set(), panel: null, blocks: [], turn: 0, table: null };
const personName = (k, role) => (role === 'judge' ? JUDGE_NAMES[k] || NAMES[k] : NAMES[k] || JUDGE_NAMES[k]) || k;
const battlesOf = (k, role) => BATTLES.filter((b) => ROLES[role].has(b, k));

function openPerson(k, role) {
  if (!battlesOf(k, role).length) return false;
  goTab(`person/${encodeURIComponent(k)}/${role}`);
  return true;
}

// a person's own counts, from the battles that match
function personCounts(k, role, list) {
  const uniq = (of) => new Set(list.flatMap(of)).size, out = { events: uniq((b) => [b.file]), battles: list.length };
  if (role === 'competitor') {
    const me = (b) => (b.rk === k ? b.red : b.blue), foe = (b) => (b.rk === k ? b.blue : b.red);
    out.won = list.filter((b) => b.winner === me(b)).length;
    out.lost = list.filter((b) => b.winner === foe(b)).length;
    out.rate = out.won + out.lost ? (100 * out.won) / (out.won + out.lost) : null;
    out.opponents = uniq((b) => [b.rk === k ? b.bk : b.rk].filter(Boolean));
    out.judges = uniq((b) => b.jk);
  } else {
    out.sets = out.inputs = 0;
    for (const b of list) {
      const seat = b.jk.indexOf(k);
      // every judge gave the same number of inputs, unless the row lists them seat by seat
      out.sets += b.seats ? b.seats[seat][0] : b.sets / b.judges.length;
      out.inputs += b.seats ? b.seats[seat][1] : b.inputs / b.judges.length;
    }
    out.people = uniq((b) => [b.rk, b.bk].filter(Boolean));
  }
  return out;
}
const PERSON_ROWS = {
  competitor: [['events', 'Events'], ['battles', 'Battles'], ['won', 'Won'], ['lost', 'Lost'], ['rate', 'Win %'], ['opponents', 'Unique opponents'], ['judges', 'Unique judges']],
  judge: [['events', 'Events judged'], ['battles', 'Battles judged'], ['sets', 'Input sets'], ['inputs', 'Inputs'], ['people', 'Unique competitors']],
};
// the average over everyone with at least one battle that matches
function averageCounts(role, list) {
  const by = new Map();
  for (const b of list) for (const k of new Set(role === 'judge' ? b.jk : [b.rk, b.bk].filter(Boolean))) { if (!by.has(k)) by.set(k, []); by.get(k).push(b); }
  const sum = {}, seen = {};
  for (const [k, mine] of by) {
    for (const [f, v] of Object.entries(personCounts(k, role, mine))) if (v !== null) { sum[f] = (sum[f] || 0) + v; seen[f] = (seen[f] || 0) + 1; }
  }
  return Object.fromEntries(Object.keys(sum).map((f) => [f, sum[f] / seen[f]]));
}

async function drawPerson() {
  const { k, role } = PERSON, turn = ++PERSON.turn, f = PERSON.panel.f, judge = role === 'judge';
  const other = [...PERSON.other][0] || null, mine = apply(battlesOf(k, role), f);
  const others = other ? apply(battlesOf(other, role), f) : apply(BATTLES, f);
  const me = personName(k, role), them = other ? personName(other, role) : `Average ${role}`;
  $('#person-other').textContent = them;
  PERSON.table.set(mine.map((b) => ({ ...b, k: String(b.n), when: b.date || (b.year ? String(b.year) : null), month: b.md || null,
    foe: b.rk === k ? b.blue : b.red, fk: b.rk === k ? b.bk : b.rk,
    res: judge ? b.winner : b.winner === (b.rk === k ? b.red : b.blue) ? 'Won' : b.winner === (b.rk === k ? b.blue : b.red) ? 'Lost' : 'Tie' })));

  const a = personCounts(k, role, mine), c = other ? personCounts(other, role, others) : averageCounts(role, others);
  const say = (field, v) => (v === null || v === undefined ? '-' : field === 'rate' ? `${Math.round(v)}%` : dec(other ? v : Math.round(v * 10) / 10));
  const blocks = [{ title: 'Activity', head: ['', me, them], rows: PERSON_ROWS[role].map(([field, l]) => [l, say(field, a[field]), say(field, c[field])]) }];
  const A = window.ANALYTICS, find = (key) => A?.judges.find((j) => j.k === key), share = (v) => (v === null || v === undefined ? '-' : `${v}%`);
  if (judge && find(k)) {
    const x = find(k), y = other && find(other);
    const mean = (field) => { const v = A.judges.map((j) => j[field]).filter((n) => n !== null); return Math.round((10 * v.reduce((p, q) => p + q, 0)) / v.length) / 10; };
    blocks.push({ title: 'Voting record', head: ['', me, them], note: 'All battles. The filters do not change these.',
      rows: [['with', 'With majority'], ['alone', 'Lone dissent'], ['red', 'Votes for red']].map(([field, l]) => [l, share(x[field]), share(other ? y?.[field] : mean(field))]) });
  }
  if (!judge) {
    const record = (list, of, name) => {
      const by = new Map();
      for (const b of list) {
        const key = of(b), r = by.get(key) || [0, 0];
        r[0] += b.winner === (b.rk === k ? b.red : b.blue); r[1] += b.winner === (b.rk === k ? b.blue : b.red);
        by.set(key, r);
      }
      return [...by].sort((p, q) => q[1][0] + q[1][1] - p[1][0] - p[1][1]).slice(0, 8).map(([key, [w, l]]) => [name(key), num(w), num(l)]);
    };
    blocks.push({ title: 'Record', sub: 'By judging system', head: ['', 'Won', 'Lost'], rows: record(mine, (b) => b.system, String) },
      { title: 'Record', sub: 'Most faced', head: ['', 'Won', 'Lost'], rows: record(mine, (b) => (b.rk === k ? b.bk : b.rk), (key) => NAMES[key] || key) });
  }
  const systems = tally(mine, (b) => [b.system]).map(([s]) => s);
  drawBlocks($('#person-stats'), systems.length ? [...blocks, { title: 'Scores', note: 'Loading…' }] : blocks);
  try {
    for (const system of systems) {
      const data = await scoresOf(system);
      if (turn !== PERSON.turn) return;
      const only = (list) => list.filter((b) => b.system === system);
      const view = (key) => (judge ? { judge: key } : { breaker: key });
      for (const [name, list, who] of [[me, mine, view(k)], [them, others, other ? view(other) : judge ? {} : { everyone: 1 }]]) {
        const s = categoriesOf(data, system, only(list), who);
        blocks.push(s.n ? { title: `${system} scores`, sub: name, ...catBlock(s) } : { title: `${system} scores`, sub: name, note: 'No scores that match.' });
      }
    }
    if (systems.length) {
      blocks.push({ note: judge ? 'Scores are the size of each judge\'s score, whichever side it favored.'
        : `Above zero is in the competitor's favor, below zero is for the opponent.${other ? '' : ' Every score for one side is against the other, so the average competitor\'s mean is zero.'}` });
    }
  } catch {
    if (turn !== PERSON.turn) return;
    blocks.push({ title: 'Scores', note: 'Could not load the scores. Try again.' });
  }
  PERSON.blocks = blocks;
  drawBlocks($('#person-stats'), blocks);
}

function showPerson() {
  const [tab, key, role] = location.hash.slice(1).split('/');
  if (tab !== 'person' || !PERSON.panel) return;
  const k = decodeURIComponent(key || ''), want = ROLES[role] ? role : 'competitor';
  const has = Object.keys(ROLES).filter((r) => battlesOf(k, r).length);
  if (!has.length) { $('#person-name').textContent = 'Not found'; $('#person-body').hidden = true; return; }
  $('#person-body').hidden = false;
  const changed = k !== PERSON.k || want !== PERSON.role;
  PERSON.k = k;
  PERSON.role = has.includes(want) ? want : has[0];
  $('#person-name').textContent = personName(k, PERSON.role);
  $('#person-role').innerHTML = Object.entries(ROLES).map(([r, o]) => `<button data-role="${r}" class="${r === PERSON.role ? 'on' : ''}" ${has.includes(r) ? '' : 'disabled title="None recorded under this name"'}>${o.label}</button>`).join('');
  const b = window.ANALYTICS?.breakers.find((x) => x.k === k);
  $('#person-elo').innerHTML = PERSON.role === 'competitor' && b
    ? `<p class="sub">${b.rank ? `#${b.rank} · ` : ''}Elo ${b.elo}, peak ${b.peak} · ${esc(b.div)}</p>${eloChart(b.hist)}` : '';
  if (!changed) return;
  PERSON.other.clear();
  PERSON.table.clear();
  PERSON.panel.reset();
}

function startPerson() {
  PERSON.table = rankTable($('#person-battles'), $('#person-pager'), [
    ['when', 'Year', { num: true, fmt: (r) => r.year || dash, tip: 'The year of the event. Sorting by it puts battles in date order', csv: [['Year', (r) => r.year]], group: { of: (v) => v.slice(0, 4) } }],
    ['month', 'Month', { fmt: (r) => r.month || dash, tip: 'Month and day (MM-DD). Some events record only the year', group: { of: (v) => v.slice(0, 2), label: (m) => MONTHS[+m - 1] } }],
    ['event', 'Event', { tip: 'The name of the competition' }],
    ['stage', 'Stage', { tip: 'The category and bracket, as the source names it' }],
    ['red', 'Red', { fmt: (r) => `<i class="tick red"></i>${esc(r.red)}`, tip: 'Breaker on the red side' }],
    ['blue', 'Blue', { fmt: (r) => `<i class="tick blue"></i>${esc(r.blue)}`, tip: 'Breaker on the blue side' }],
    ['res', 'Result', { fmt: (r) => `<b>${esc(r.res)}</b>`, tip: 'For a competitor, whether they won. For a judge, who won' }],
    ['system', 'System', { tip: 'The judging system' }],
  ], { pageSize: 20, onRow: () => '', onOpen: showBattle, sort: 'when', tools: $('#person-battle-tools'), file: 'profile_battles', title: 'Battles',
    total: () => battlesOf(PERSON.k, PERSON.role).length,
    outside: () => [[ROLES[PERSON.role].label, personName(PERSON.k, PERSON.role)], ...filterWords(PERSON.panel.f)] });
  PERSON.panel = filterPanel($('#person-filters'), { id: 'pf', pool: () => battlesOf(PERSON.k, PERSON.role), change: () => PERSON.k && drawPerson() });
  $('#person-role').onclick = (e) => { if (e.target.dataset.role) goTab(`person/${encodeURIComponent(PERSON.k)}/${e.target.dataset.role}`); };
  $('#person-other').onclick = (e) => {
    e.stopPropagation();
    const of = PERSON.role === 'judge' ? PICKS.judge : PICKS.breaker;
    openPicker(e.target, () => tally(BATTLES, of.of, of.say).filter(([v]) => v !== PERSON.k), PERSON.other, drawPerson, true);
  };
  $('#person-download').onclick = () => downloadBlocks(PERSON.blocks, personName(PERSON.k, PERSON.role), 'profile',
    [[ROLES[PERSON.role].label, personName(PERSON.k, PERSON.role)], ['Compared with', $('#person-other').textContent], ...filterWords(PERSON.panel.f)]);
  OPEN.breaker = (k) => openPerson(k, 'competitor');
  OPEN.judge = (name) => openPerson(JUDGE_NAMES[name] ? name : personKey(String(name)), 'judge');
  addEventListener('hashchange', showPerson);
  showPerson();
}

Promise.all([BATTLES_READY, RANKS_READY]).then(() => {
  window.ANALYTICS.judges.forEach((j) => { JUDGE_NAMES[j.k] = j.name; });
  loadBattles();
  startExplore();
  startPerson();
}).catch((err) => {
  console.error(err);
  $('#explore-count').textContent = 'Could not load the battles. Refresh to try again.';
});
