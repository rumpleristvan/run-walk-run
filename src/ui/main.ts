import './style.css';
import {
  finish, requiredRunPace, requiredRunSeconds, ratioTable, kmSplits, validatePlan,
  leadInTimeline, skippedWalkGain, skipTable,
  parsePace, parseTotal, fmtDur, fmtPace, type Plan, type Finish,
} from '../calc/calc';
import { parseFit } from '../fit/fit';
import { analyzeRun, type RunAnalysis } from '../analysis/runwalk';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const inp = (id: string) => $<HTMLInputElement>(id);
const STORE = 'run-walk-run:v1';
const FIELDS = ['dist', 'run-sec', 'walk-sec', 'run-pace', 'walk-pace', 'target', 'target-pace', 'lead', 'lead-pace', 'skip'];

type Mode = 'finish' | 'pace' | 'ratio';
const mode = (): Mode => (document.querySelector<HTMLInputElement>('input[name=mode]:checked')?.value ?? 'finish') as Mode;

const km = (m: number) => (m / 1000).toLocaleString('hu-HU', { maximumFractionDigits: 2 });
const metres = (m: number) => Math.round(m).toLocaleString('hu-HU') + ' m';
const pct = (f: number) => Math.round(f * 100) + '%';

/** Segment length field: "2:00" = 2 min, "2" = 2 min, "1,5" = 90 s, "30mp"/"30s" = 30 s. */
function parseSegment(s: string): number | null {
  const t = s.trim().toLowerCase().replace(',', '.');
  const sec = t.match(/^(\d+(?:\.\d+)?)\s*(s|mp|sec)$/);
  if (sec) return parseFloat(sec[1]);
  if (/^\d+(\.\d+)?$/.test(t)) return parseFloat(t) * 60;
  const m = t.match(/^(\d+):(\d{1,2})$/);
  return m && +m[2] < 60 ? +m[1] * 60 + +m[2] : null;
}
const fmtSeg = (sec: number) => fmtDur(sec);

function readNumber(id: string, parse: (s: string) => number | null, required = true): number | null {
  const el = inp(id), v = parse(el.value);
  el.classList.toggle('bad', required && (v === null || !(v >= 0)));
  return v;
}

function readPlan(): Plan | null {
  const distKm = readNumber('dist', s => { const v = parseFloat(s.replace(',', '.')); return Number.isFinite(v) ? v : null; });
  const runSec = readNumber('run-sec', parseSegment), walkSec = readNumber('walk-sec', parseSegment);
  const runPace = readNumber('run-pace', parsePace, mode() !== 'pace'), walkPace = readNumber('walk-pace', parsePace, walkSec !== 0);
  if (runPace === null && mode() !== 'pace') return null;
  if (distKm === null || runSec === null || walkSec === null || walkPace === null && walkSec !== 0) return null;
  const plan: Plan = { distance: distKm * 1000, runSec, walkSec, runPace: runPace ?? 360, walkPace: walkPace ?? 600 };
  if (inp('lead-on').checked) {
    const nums = inp('lead').value.split(/[,;\s]+/).filter(Boolean).map(Number);
    const ok = nums.length > 0 && nums.every(n => Number.isInteger(n) && n >= 0 && n <= 50);
    inp('lead').classList.toggle('bad', !ok);
    if (!ok) return null;
    plan.leadIn = nums;
    const lp = inp('lead-pace').value.trim() ? readNumber('lead-pace', parsePace) : null;
    if (inp('lead-pace').value.trim() && lp === null) return null;
    if (lp) plan.leadInPace = lp;
  } else { inp('lead').classList.remove('bad'); inp('lead-pace').classList.remove('bad'); }
  const sk = +inp('skip').value;
  if (sk >= 2) plan.skipEvery = sk;
  return plan;
}

function kpi(label: string, value: string, cls = '') {
  return `<div class="kpi ${cls}"><div class="v">${value}</div><div class="l">${label}</div></div>`;
}

function showErr(el: HTMLElement, msg: string) { el.textContent = msg; el.style.display = msg ? 'block' : 'none'; if (el.id === 'err') $('calc').classList.toggle('stale', !!msg); }

let lastPlan: Plan | null = null;

function compute() {
  save();
  const err = $('err');
  showErr(err, '');
  const p = readPlan();
  const m = mode();
  $('target-box').classList.toggle('off', m === 'finish');
  const hint = $('mode-hint');
  hint.textContent = m === 'finish'
    ? 'A célidőt a táv, az arány és a két tempó alapján számolom. Ha célidőt vagy átlagtempót adsz meg, válts a Futótempó vagy az Arány fülre.'
    : m === 'pace'
      ? 'A célidőhöz szükséges futótempót számolom, a megadott aránnyal és sétatempóval.'
      : 'A célidőhöz szükséges futás : séta arányt számolom, a megadott futó- és sétatempóval és sétahosszal.';
  if (!p) { showErr(err, 'Ellenőrizd a pirossal jelölt mezőket.'); return; }
  const target = parseTotal(inp('target').value, p.distance);
  if (m !== 'finish') inp('target').classList.toggle('bad', !target);

  const invalid = validatePlan(p);
  if (invalid) { showErr(err, invalid); return; }
  let plan = { ...p };
  let big = '', lbl = '';
  if (m === 'finish') {
    const f = finish(plan);
    big = fmtDur(f.time); lbl = `várható célidő · ${km(plan.distance)} km`;
  } else if (!target) {
    showErr(err, 'Add meg a tervezett összidőt (pl. 2:15:00) vagy az átlagtempót.'); return;
  } else if (m === 'pace') {
    const rp = requiredRunPace({ ...p }, target);
    if (rp === null) { showErr(err, 'Ez a célidő ezzel az aránnyal és sétatempóval nem érhető el ésszerű futótempóval (2:00/km és a sétatempó között).'); return; }
    plan.runPace = rp;
    big = fmtPace(rp) + '/km'; lbl = `szükséges futótempó a ${fmtDur(target)} célidőhöz`;
    const given = parsePace(inp('run-pace').value);
    if (given) {
      const d = Math.round(given - rp);
      lbl += d === 0 ? ' · megegyezik a megadottal' : ` · ${Math.abs(d)} mp/km-rel ${d > 0 ? 'gyorsabb' : 'lassabb'}, mint a megadott ${fmtPace(given)}`;
    }
  } else {
    if (p.walkSec <= 0) { showErr(err, 'Az arány számításához adj meg sétahosszt (pl. 1:00).'); return; }
    const rs = requiredRunSeconds({ ...p }, target);
    if (rs === null) { showErr(err, 'Ezzel a futótempóval folyamatos futással sem érhető el ez a célidő.'); return; }
    if (rs === 'continuous') { plan.walkSec = 0; big = 'folyamatos'; lbl = 'a célidőhöz végig futni kell ezzel a tempóval'; }
    else if (rs < 1) { big = 'séta is elég'; lbl = 'a célidő sétatempóval is teljesíthető'; plan = { ...plan, runSec: 1, leadIn: undefined, leadInPace: undefined, skipEvery: undefined }; }
    else {
      const practical = Math.ceil(rs / 15) * 15; // round up to 15 s so the target is kept
      plan.runSec = practical;
      big = `${fmtSeg(rs <= 1 ? practical : rs)} : ${fmtSeg(p.walkSec)}`;
      lbl = rs <= 1 ? 'a célidőhöz ilyen rövid futószakasz is elég, mert az átfutott séták is futással telnek' : `szükséges futás : séta · gyakorlatban ${fmtSeg(practical)} : ${fmtSeg(p.walkSec)} (az alábbi számok erre vonatkoznak)`;
    }
  }
  const v = validatePlan(plan);
  if (v) { showErr(err, v); return; }
  const f = finish(plan);
  lastPlan = plan;
  $('big').textContent = big; $('big-lbl').textContent = lbl;

  const reserve = Math.ceil(f.watchRepeats * 1.15);
  const afterLead = plan.leadIn?.length ? ' a felvezetés után' : '';
  $('kpis').innerHTML = [
    kpi('célidő', fmtDur(f.time)),
    kpi('átlagtempó', fmtPace(f.avgPace) + '/km'),
    kpi(`futás · ${metres(f.runDistance)}`, fmtDur(f.runTime), 'r'),
    kpi(`séta · ${metres(f.walkDistance)}`, fmtDur(f.walkTime), 'w'),
    kpi('futással töltött idő', pct(f.runShare)),
    kpi(plan.walkSec > 0 ? `teljes ciklus, a cél ${f.endsIn === 'run' ? 'futás' : 'séta'} közben` : 'folyamatos futás', plan.walkSec > 0 ? String(f.fullCycles) : '–'),
    kpi(`Apple Watch ismétlés${afterLead} (tartalékkal ${reserve})`, plan.walkSec > 0 ? String(f.watchRepeats) : '–'),
    kpi('futótempó / sétatempó', `${fmtPace(plan.runPace)} / ${plan.walkSec > 0 ? fmtPace(plan.walkPace) : '–'}`),
  ].join('');

  // keep target fields in sync in finish mode
  if (m === 'finish') {
    if (document.activeElement !== inp('target')) inp('target').value = fmtDur(f.time);
    if (document.activeElement !== inp('target-pace')) inp('target-pace').value = fmtPace(f.avgPace);
  }
  drawCycle();
  tables(plan, f);
  advanced(plan, f);
  chips();
}

function signed(sec: number) {
  return `${fmtDur(Math.abs(sec))} ${sec >= 0 ? 'nyereség' : 'veszteség'}`;
}

function advanced(plan: Plan, f: Finish) {
  // lead-in timeline text
  const tl = leadInTimeline(plan);
  $('lead-tl').textContent = plan.leadIn?.length
    ? 'Idővonal: ' + tl.map(s => `${fmtDur(s.from)}–${fmtDur(s.to)} ${s.kind === 'run' ? 'futás' : 'séta'}`).join(' · ') + ` · utána ${fmtSeg(plan.runSec)} : ${fmtSeg(plan.walkSec)}`
    : '';
  // effects
  const eff: string[] = [];
  if (plan.walkSec > 0) {
    if (plan.leadIn?.length) {
      const noLead = finish({ ...plan, leadIn: [], leadInPace: undefined });
      const skipped = plan.leadIn.reduce((a, k) => a + k, 0);
      eff.push(`Felvezetés (${fmtDur(f.leadInTime)}, ${skipped} átfutott séta${plan.leadInPace ? `, ${fmtPace(plan.leadInPace)}/km` : ''}): <b>${signed(noLead.time - f.time)}</b> felvezetés nélkülihez képest.`);
    }
    if (plan.skipEvery) {
      const noSkip = finish({ ...plan, skipEvery: 0 });
      eff.push(`Minden ${plan.skipEvery}. séta átfutása: <b>${signed(noSkip.time - f.time)}</b>.`);
    }
    const [m, s] = skippedWalkGain(plan);
    eff.push(`Egy átfutott séta kb. <b>+${Math.round(m)} m</b>, kb. <b>${Math.round(s)} mp</b> a célidőben.`);
  }
  $('effects').innerHTML = eff.map(e => `<li>${e}</li>`).join('');

  // skip table
  $('skip-table').querySelector('tbody')!.innerHTML = plan.walkSec > 0 ? skipTable(plan).map(r =>
    `<tr class="${(plan.skipEvery ?? 0) === r.n ? 'cur' : ''}"><td>${r.n ? `minden ${r.n}. séta` : 'nincs'}</td><td>${pct(r.f.runShare)}</td><td>${fmtPace(r.f.avgPace)}/km</td><td>${fmtDur(r.f.time)}</td><td>${r.n ? '−' + fmtDur(r.gain) : '–'}</td></tr>`).join('')
    : '<tr><td colspan="5">Folyamatos futásnál nincs séta.</td></tr>';

  // watch blocks
  const items: string[] = [];
  if (plan.walkSec > 0) {
    for (const s of tl) items.push(`<li><span class="${s.kind === 'run' ? 'r' : 'w'}">${s.kind === 'run' ? 'Futás' : 'Séta'}</span> ${fmtDur(s.to - s.from)} (idő)</li>`);
    items.push(`<li>Ismétlés <b>${f.watchRepeats}×</b> (tartalékkal ${Math.ceil(f.watchRepeats * 1.15)}×): <span class="r">Futás</span> ${fmtSeg(plan.runSec)} · <span class="w">Séta</span> ${fmtSeg(plan.walkSec)}</li>`);
  } else items.push('<li>Egyetlen nyitott futás lépés (folyamatos futás).</li>');
  $('watch-blocks').innerHTML = items.join('');
}

function tables(plan: Plan, f: Finish) {
  const rt = ratioTable(plan);
  const cur = (r: { runSec: number; walkSec: number }) =>
    plan.walkSec === 0 ? r.walkSec === 0 : r.walkSec > 0 && Math.abs(r.runSec / r.walkSec - plan.runSec / plan.walkSec) < 1e-6;
  $('ratio-table').querySelector('tbody')!.innerHTML = rt.map(r =>
    `<tr class="${cur(r) ? 'cur' : ''}"><td>${r.label}</td><td>${pct(r.f.runShare)}</td><td>${fmtPace(r.f.avgPace)}/km</td><td>${fmtDur(r.f.time)}</td><td>${r.walkSec > 0 ? r.f.watchRepeats : '–'}</td></tr>`).join('');

  const base = Math.round(f.time / 300) * 300;
  const rows: string[] = [];
  for (let k = -3; k <= 3; k++) {
    const T = base + k * 300;
    if (T <= 0) continue;
    const rp = requiredRunPace({ ...plan }, T);
    rows.push(`<tr class="${k === 0 ? 'cur' : ''}"><td>${fmtDur(T)}</td><td>${fmtPace((T / plan.distance) * 1000)}/km</td><td>${rp ? fmtPace(rp) + '/km' : '–'}</td></tr>`);
  }
  $('target-table').querySelector('tbody')!.innerHTML = rows.join('');

  $('split-table').querySelector('tbody')!.innerHTML = kmSplits(plan).map(s =>
    `<tr><td>${s.distance % 1000 ? km(s.distance) : s.km}</td><td>${fmtDur(s.split)}</td><td>${fmtDur(s.cumulative)}</td></tr>`).join('');
}

const cycleSvg = document.getElementById('cycle-svg') as unknown as SVGSVGElement;
function drawCycle() {
  const p = lastPlan;
  if (!p) return;
  const W = cycleSvg.clientWidth, H = cycleSvg.clientHeight;
  if (!W || !H) return;
  const total = p.runSec + p.walkSec, rw = (p.runSec / total) * W;
  const runM = (p.runSec * 1000) / p.runPace, walkM = p.walkSec > 0 ? (p.walkSec * 1000) / p.walkPace : 0;
  const small = W < 420;
  const label = (x: number, w: number, t1: string, t2: string) => w > 70
    ? `<text x="${x + 10}" y="${H / 2 - 4}" fill="#fff" font-size="15" font-weight="600">${t1}</text><text x="${x + 10}" y="${H / 2 + 15}" fill="#fff" font-size="13" opacity=".9">${t2}</text>` : '';
  cycleSvg.innerHTML = `<rect x="0" y="6" width="${rw}" height="${H - 12}" rx="8" fill="var(--run)"/>`
    + (p.walkSec > 0 ? `<rect x="${rw}" y="6" width="${W - rw}" height="${H - 12}" rx="8" fill="var(--walk)"/>` : '')
    + label(0, rw, `Futás ${fmtSeg(p.runSec)}`, `${Math.round(runM)} m${small ? '' : ' · ' + fmtPace(p.runPace) + '/km'}`)
    + (p.walkSec > 0 ? label(rw, W - rw, `Séta ${fmtSeg(p.walkSec)}`, `${Math.round(walkM)} m${small ? '' : ' · ' + fmtPace(p.walkPace) + '/km'}`) : '');
}
const cycleObserver = new ResizeObserver(drawCycle);
cycleObserver.observe(cycleSvg);

function chips() {
  const d = parseFloat(inp('dist').value.replace(',', '.'));
  document.querySelectorAll<HTMLButtonElement>('#dist-chips button').forEach(b => b.classList.toggle('on', Math.abs(+b.dataset.km! - d) < 1e-6));
  const r = parseSegment(inp('run-sec').value), w = parseSegment(inp('walk-sec').value);
  document.querySelectorAll<HTMLButtonElement>('#ratio-chips button').forEach(b => {
    const [a, c] = b.dataset.r!.split(':').map(Number);
    b.classList.toggle('on', c === 0 ? w === 0 : r === a && w === c);
  });
}

// ---- input wiring ----
document.querySelectorAll<HTMLButtonElement>('#dist-chips button').forEach(b => b.addEventListener('click', () => {
  inp('dist').value = b.dataset.km!.replace('.', ','); syncTargetPace(); compute();
}));
document.querySelectorAll<HTMLButtonElement>('#ratio-chips button').forEach(b => b.addEventListener('click', () => {
  const [a, c] = b.dataset.r!.split(':').map(Number);
  inp('run-sec').value = fmtSeg(a); inp('walk-sec').value = fmtSeg(c); compute();
}));
document.querySelectorAll('input[name=mode]').forEach(r => r.addEventListener('change', compute));
for (const id of ['dist', 'run-sec', 'walk-sec', 'run-pace', 'walk-pace', 'lead', 'lead-pace']) inp(id).addEventListener('input', () => { if (id === 'dist') syncTargetPace(); compute(); });
inp('lead-on').addEventListener('change', compute);
$('skip').addEventListener('change', compute);

function distM() { const v = parseFloat(inp('dist').value.replace(',', '.')); return v > 0 ? v * 1000 : null; }
function syncTargetPace() {
  const d = distM(), T = parseTotal(inp('target').value, d ?? undefined);
  if (T && d) inp('target-pace').value = fmtPace((T / d) * 1000);
}
inp('target').addEventListener('input', () => { if (mode() === 'finish') setMode('pace'); syncTargetPace(); compute(); });
inp('target-pace').addEventListener('input', () => {
  if (mode() === 'finish') setMode('pace');
  const pc = parsePace(inp('target-pace').value), d = distM();
  if (pc && d) inp('target').value = fmtDur((pc * d) / 1000);
  compute();
});
function setMode(m: Mode) { const r = document.querySelector<HTMLInputElement>(`input[name=mode][value=${m}]`); if (r) r.checked = true; }
$('form').addEventListener('submit', e => e.preventDefault());

function save() {
  try { localStorage.setItem(STORE, JSON.stringify({ ...Object.fromEntries(FIELDS.map(f => [f, inp(f).value])), mode: mode(), leadOn: inp('lead-on').checked })); } catch { /* storage optional */ }
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? 'null');
    if (!s) return;
    for (const f of FIELDS) if (typeof s[f] === 'string') inp(f).value = s[f];
    if (s.mode) setMode(s.mode);
    inp('lead-on').checked = !!s.leadOn;
    if (s.leadOn || +s.skip >= 2) ($('adv') as HTMLDetailsElement).open = true;
  } catch { /* ignore */ }
}

// ---- tabs ----
function showTab(name: 'calc' | 'fit') {
  for (const t of ['calc', 'fit'] as const) {
    $('tab-' + t).setAttribute('aria-selected', String(t === name));
    $(t).hidden = t !== name;
  }
  if (name === 'calc') requestAnimationFrame(drawCycle);
  else requestAnimationFrame(() => runCharts.forEach(f => f()));
}
$('tab-calc').addEventListener('click', () => showTab('calc'));
$('tab-fit').addEventListener('click', () => showTab('fit'));

// ---- FIT analysis ----
const runCharts: (() => void)[] = [];
const pad = (n: number) => String(n).padStart(2, '0');
const fmtDate = (u: number) => { const d = new Date(u * 1000); return `${d.getFullYear()}. ${pad(d.getMonth() + 1)}. ${pad(d.getDate())}. ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e;
}

function renderRun(name: string, a: RunAnalysis) {
  const card = el('article', 'runcard');
  card.append(el('h2', '', `Futás, ${fmtDate(a.start)}`));
  card.append(el('p', 'hint', name));
  const k = el('div', 'kpis');
  k.innerHTML = [
    kpi('táv', km(a.distance) + ' km'),
    kpi('idő', fmtDur(a.timer)),
    kpi('átlagtempó', fmtPace(a.avgPace) + '/km'),
    kpi('átlag / max pulzus', a.hrAvg ? `${Math.round(a.hrAvg)} / ${a.hrMax}` : '–'),
    kpi(`futás · ${a.run.count} szakasz · ${metres(a.run.distance)}`, fmtPace(a.run.pace) + '/km', 'r'),
    kpi(`séta · ${a.walk.count} szakasz · ${metres(a.walk.distance)}`, a.continuous ? '–' : fmtPace(a.walk.pace) + '/km', 'w'),
    kpi('futás : séta', a.continuous ? 'folyamatos' : `${fmtSeg(a.runSec)} : ${fmtSeg(a.walkSec)}`),
    kpi('pulzusesés séta alatt (átlag)', a.walkHrDrop ? `${Math.round(a.walkHrDrop.avg)} bpm` : '–'),
  ].join('');
  card.append(k);

  const fig = el('div', 'fig');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Szakaszok tempója és pulzus');
  fig.append(svg); card.append(fig);
  const lg = el('div', 'legend');
  lg.innerHTML = '<span><i style="background:var(--run)"></i>futás (oszlopmagasság: sebesség)</span><span><i style="background:var(--walk)"></i>séta</span><span><i style="background:var(--line)"></i>eltérő hosszú szakasz</span><span><i style="background:var(--hr);height:3px"></i>pulzus</span>';
  card.append(lg);

  const notes = el('ul', 'notes');
  const add = (t: string) => notes.append(el('li', '', t));
  if (!a.continuous) add(`${a.cycles} teljes ciklus. Futás átlagpulzusa ${a.run.hrAvg ? Math.round(a.run.hrAvg) : '–'}, sétáé ${a.walk.hrAvg ? Math.round(a.walk.hrAvg) : '–'} bpm (a pulzus késve követi a terhelést, ezért a séta átlaga is magas lehet).`);
  if (a.walkHrDrop) add(`A séták alatt a pulzus átlagosan ${Math.round(a.walkHrDrop.avg)} bpm-et esett (${a.walkHrDrop.min}–${a.walkHrDrop.max} bpm, ${a.walkHrDrop.n} séta).`);
  for (const e of a.extras) add(`Eltérő szakasz: ${fmtDur(e.start - (a.start - 631065600))} után ${fmtDur(e.duration)}, ${metres(e.distance)}, ${Number.isFinite(e.pace) ? fmtPace(e.pace) + '/km' : '–'} (${e.standing ? 'megállás' : e.kind === 'run' ? 'futás' : 'séta'}). Nem számít bele a tempókba.`);
  for (const w of a.warnings) add(w);
  card.append(notes);

  const act = el('div', 'actions');
  const use = el('button', 'btn', 'Átvétel a kalkulátorba');
  use.type = 'button';
  use.addEventListener('click', () => {
    inp('walk-sec').value = fmtSeg(a.walkSec); inp('run-pace').value = fmtPace(a.run.pace);
    if (!a.continuous) { inp('run-sec').value = fmtSeg(a.runSec); inp('walk-pace').value = fmtPace(a.walk.pace); }
    showTab('calc'); compute();
    $('calc').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  act.append(use);
  card.append(act);
  $('runs').prepend(card);

  const draw = () => {
    const W = svg.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    const L = 34, R = 34, T = 10, B = 24;
    const t0 = a.start - 631065600, total = Math.max(a.elapsed, ...a.segments.map(s => s.start + s.duration - t0));
    const x = (t: number) => L + (t / total) * (W - L - R);
    const vmax = Math.max(...a.segments.map(s => s.distance / s.duration)) * 1.1;
    const hrs = a.hrSeries.map(h => h[1]);
    const hMin = hrs.length ? Math.floor((Math.min(...hrs) - 5) / 10) * 10 : 80, hMax = hrs.length ? Math.ceil((Math.max(...hrs) + 5) / 10) * 10 : 180;
    const yh = (h: number) => H - B - ((h - hMin) / (hMax - hMin)) * (H - B - T);
    let s = '';
    for (const g of a.segments) {
      const v = g.distance / g.duration, h = (v / vmax) * (H - B - T);
      const fill = !g.standard ? 'var(--line)' : g.kind === 'run' ? 'var(--run)' : 'var(--walk)';
      s += `<rect x="${x(g.start - t0).toFixed(1)}" y="${(H - B - h).toFixed(1)}" width="${Math.max(1, x(g.start - t0 + g.duration) - x(g.start - t0) - 1).toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}" opacity=".85"/>`;
    }
    const step = Math.max(1, Math.floor(a.hrSeries.length / (W * 1.5)));
    let path = '';
    a.hrSeries.forEach(([t, h], i) => { if (i % step === 0) path += `${path ? 'L' : 'M'}${x(t).toFixed(1)},${yh(h).toFixed(1)}`; });
    s += `<path d="${path}" fill="none" stroke="var(--hr)" stroke-width="1.5" stroke-linejoin="round"/>`;
    const mins = total / 60, every = mins > 90 ? 20 : 10;
    for (let mm = 0; mm <= mins; mm += every) s += `<text x="${x(mm * 60)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--mute)">${mm}′</text>`;
    for (const h of [hMin, Math.round((hMin + hMax) / 2), hMax]) s += `<text x="${W - R + 6}" y="${yh(h) + 4}" font-size="12" fill="var(--hr)">${h}</text>`;
    svg.innerHTML = s;
  };
  runCharts.push(draw);
  const ro = new ResizeObserver(draw); ro.observe(svg);
}

async function acceptFiles(files: File[]) {
  showErr($('fit-err'), '');
  const errs: string[] = [];
  for (const f of files) {
    try {
      const a = analyzeRun(parseFit(new Uint8Array(await f.arrayBuffer())));
      renderRun(f.name, a);
    } catch (e) { errs.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`); }
  }
  showErr($('fit-err'), errs.join('\n'));
}
const fitIn = inp('fit-in'), drop = $('drop');
fitIn.addEventListener('change', () => { acceptFiles([...(fitIn.files ?? [])]); fitIn.value = ''; });
drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
drop.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); drop.classList.remove('drag'); acceptFiles([...(e.dataTransfer?.files ?? [])]); });
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files.length) { showTab('fit'); acceptFiles([...e.dataTransfer.files]); } });

// ---- PWA ----
const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
if (isIos && !standalone) $('install').classList.add('show');
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => { /* offline support is optional */ });
}

load();
syncTargetPace();
compute();
