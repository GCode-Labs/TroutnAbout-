const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// ---------- storage (IndexedDB, on this phone only) ----------
const dbp = new Promise((ok, no) => {
  const r = indexedDB.open('flylog', 2);
  r.onupgradeneeded = () => {
    for (const n of ['catches', 'meta']) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, {keyPath: 'id'});
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function tx(mode, fn, store = 'catches') {
  const db = await dbp;
  return new Promise((ok, no) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => ok(req && req.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
const all = async () => (await tx('readonly', s => s.getAll())).sort((a, b) => b.when.localeCompare(a.when));
const get = id => tx('readonly', s => s.get(id));
const put = c => tx('readwrite', s => s.put(c));
const del = id => tx('readwrite', s => s.delete(id));

const getPlaces = async () => (await tx('readonly', s => s.get('places'), 'meta'))?.list || [];
const putPlaces = list => tx('readwrite', s => s.put({id: 'places', list}), 'meta');
const byName = (arr, name) => arr.find(x => x.name.toLowerCase() === String(name).toLowerCase());
const sortNames = arr => arr.sort((a, b) => a.name.localeCompare(b.name));
// path = [location, lake, spot]; adds whatever is missing and returns the stored spelling
function addPath(places, path) {
  const out = [];
  let level = places;
  for (let i = 0; i < path.length && path[i]; i++) {
    let node = byName(level, path[i]);
    if (!node) { node = {name: path[i], ...(i === 0 ? {lakes: []} : i === 1 ? {spots: []} : {})}; level.push(node); sortNames(level); }
    out.push(node.name);
    level = node.lakes || node.spots;
  }
  return out;
}

// ---------- ui helpers ----------
let loadTimer;
function loading(msg) {
  clearTimeout(loadTimer);
  if (msg) { $('#loadmsg').textContent = msg; $('#loader').classList.remove('off'); }
  else loadTimer = setTimeout(() => $('#loader').classList.add('off'), 450);
}
let toastTimer;
function toast(msg) {
  clearTimeout(toastTimer);
  $('#toast').textContent = msg; $('#toast').classList.add('on');
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 2200);
}
// pop-up that asks for a name (value is a string) or a yes/no (value is null). Resolves null if cancelled.
function ask(title, value = '', note = '') {
  const sheet = $('#sheet'), f = sheet.querySelector('form'), input = f.querySelector('input');
  f.querySelector('h3').textContent = title; f.querySelector('p').textContent = note;
  input.hidden = value === null; input.value = value || ''; sheet.hidden = false;
  if (value !== null) input.focus();
  return new Promise(ok => {
    const done = v => { sheet.hidden = true; ok(v); };
    f.onsubmit = e => { e.preventDefault(); const v = input.value.trim(); if (value === null) done(true); else if (v) done(v); };
    f.querySelector('.alt').onclick = () => done(null);
  });
}

// ---------- helpers ----------
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const nowLocal = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const niceDate = s => new Date(s).toLocaleString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'});
const totalOz = c => (+c.lb || 0) * 16 + (+c.oz || 0);
const weight = c => totalOz(c) ? [Math.floor(totalOz(c) / 16) + "\u00a0lb", +(totalOz(c) % 16).toFixed(1) ? +(totalOz(c) % 16).toFixed(1) + "\u00a0oz" : ""].filter(Boolean).join("\u00a0") : "";

// Shrink photos so the log doesn't fill the phone
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.width, img.height));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

const screens = {list: a => list(a), form: a => form(a), stats: a => stats(a), admin: a => admin(a), detail: a => detail(a), profile: a => profile(a)};
let queue = Promise.resolve();
function go(name, arg) {
  queue = queue.then(async () => {
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.go === name));
    view.classList.remove('enter');
    await screens[name](arg);
    void view.offsetWidth; view.classList.add('enter');
    scrollTo(0, 0);
  }).catch(e => { loading(); toast('Something went wrong: ' + (e?.message || e)); });
  return queue;
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => go(b.dataset.go));

// ---------- settings ----------
const defaults = {name: '', size: 'standard', theme: 'auto', motion: true, drops: true};
const settings = (() => { try { return {...defaults, ...JSON.parse(localStorage.getItem('settings'))}; } catch { return {...defaults}; } })();
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const stillQuery = matchMedia('(prefers-reduced-motion: reduce)');
const moving = () => settings.motion && !stillQuery.matches;
function applySettings() {
  const root = document.documentElement;
  root.style.fontSize = ({standard: 18, large: 20.5, xl: 23})[settings.size] + 'px';
  root.dataset.theme = settings.theme === 'auto' ? (darkQuery.matches ? 'dark' : 'light') : settings.theme;
  root.dataset.motion = moving() ? 'on' : 'off';
}
function saveSettings() { try { localStorage.setItem('settings', JSON.stringify(settings)); } catch {} applySettings(); }
darkQuery.addEventListener('change', applySettings);
applySettings();

// ---------- water droplet on tap ----------
document.addEventListener('click', e => {
  if (!settings.drops || !moving() || !(e.clientX || e.clientY)) return;
  if (!e.target.closest('button, .row, summary, select, .filebtn')) return;
  const fx = document.createElement('div');
  fx.className = 'fx'; fx.style.left = e.clientX + 'px'; fx.style.top = e.clientY + 'px';
  fx.innerHTML = '<b></b><i></i><i></i>';
  document.body.append(fx); setTimeout(() => fx.remove(), 900);
}, true);

// ---------- fly matching: compares a new fly photo with ones you have already named ----------
const sigs = new Map();
async function signature(src) {
  if (sigs.has(src)) return sigs.get(src);
  const img = new Image(); img.src = src; await img.decode();
  const N = 96, side = Math.min(img.width, img.height) * 0.75;
  const cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d', {willReadFrequently: true});
  g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, N, N);
  const d = g.getImageData(0, 0, N, N).data;
  const bg = [0, 1, 2].map(k => {
    const edge = [];
    for (let i = 0; i < N; i++) for (const p of [i, (N - 1) * N + i, i * N, i * N + N - 1]) edge.push(d[p * 4 + k]);
    return edge.sort((a, b) => a - b)[edge.length >> 1];
  });
  const hue = Array(12).fill(0), light = Array(6).fill(0), dir = Array(8).fill(0);
  const grey = p => (d[p * 4] + d[p * 4 + 1] + d[p * 4 + 2]) / 3;
  for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
    const p = y * N + x, [r, gr, b] = [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]];
    if (Math.hypot(r - bg[0], gr - bg[1], b - bg[2]) < 45) continue;
    const max = Math.max(r, gr, b), c = max - Math.min(r, gr, b);
    if (c > 30) {
      const h = max === r ? ((gr - b) / c + 6) % 6 : max === gr ? (b - r) / c + 2 : (r - gr) / c + 4;
      hue[Math.floor(h * 2) % 12] += c / max;
    }
    light[Math.min(5, Math.floor(grey(p) / 43))]++;
    const gx = grey(p + 1) - grey(p - 1), gy = grey(p + N) - grey(p - N), m = Math.hypot(gx, gy);
    if (m > 20) dir[Math.floor((Math.atan2(gy, gx) + Math.PI) / Math.PI * 8) % 8] += m;
  }
  const norm = h => { const t = h.reduce((a, b) => a + b, 0) || 1; return h.map(v => v / t); };
  const sig = [norm(hue), norm(light), norm(dir)];
  sigs.set(src, sig); return sig;
}
const difference = (a, b) => a.reduce((sum, h, i) => sum + h.reduce((s, v, j) => s + Math.abs(v - b[i][j]), 0) / 2, 0) / a.length;
async function suggestFlies(src, past) {
  const target = await signature(src), best = new Map();
  for (const c of past) {
    if (!c.flyPhoto || !c.fly) continue;
    try {
      const d = difference(target, await signature(c.flyPhoto));
      if (!best.has(c.fly) || d < best.get(c.fly).d) best.set(c.fly, {name: c.fly, d, photo: c.flyPhoto});
    } catch {}
  }
  return [...best.values()].filter(m => m.d < 0.4).sort((a, b) => a.d - b.d).slice(0, 3);
}

// ---------- list ----------
async function list() {
  $('#title').textContent = 'Trout ’n About';
  const items = await all();
  const hi = settings.name ? `<h2>Tight lines, ${esc(settings.name)}</h2>` : '';
  view.innerHTML = `<div>${hi}<input id="q" type="search" placeholder="Search lake, species, fly…" aria-label="Search" style="background:var(--card);margin-bottom:1rem"></div><div id="rows"></div>`;
  const draw = () => {
    const q = $('#q').value.toLowerCase();
    const found = items.filter(c => [c.location, c.water, c.spot, c.species, c.fly, c.notes].join(' ').toLowerCase().includes(q));
    $('#rows').innerHTML = found.map(c => `
      <div class="card row" role="button" tabindex="0" data-id="${esc(c.id)}">
        ${c.photos?.[0] ? `<img class="thumb" src="${esc(c.photos[0])}" alt="">` : '<div class="thumb">🎣</div>'}
        <div><b>${esc(c.species || 'No catch')}</b> ${esc(weight(c))}<br>${esc([c.water, c.location].filter(Boolean).join(', '))}
        <div class="mute">${esc(niceDate(c.when))}${c.fly ? ' · ' + esc(c.fly) : ''}</div></div>
      </div>`).join('') || `<div class="card">${items.length ? 'Nothing matches.' : '<h2>Your log is empty</h2>Tap the orange ＋ to record your first outing.'}</div>`;
    document.querySelectorAll('[data-id]').forEach(r => r.onclick = () => go('detail', r.dataset.id));
  };
  $('#q').oninput = draw; draw();
}

// ---------- add / edit ----------
async function form(arg) {
  const again = arg?.again ? await get(arg.again) : null;
  const old = typeof arg === 'string' ? await get(arg) : null;
  const c = old || {id: newId(), when: nowLocal(), photos: [],
    ...(again && {location: again.location, water: again.water, spot: again.spot, lat: again.lat, lng: again.lng, weather: again.weather, fly: again.fly, flyPhoto: again.flyPhoto})};
  const past = await all(), places = await getPlaces();
  const photos = [...(c.photos || [])];
  let flyPhoto = c.flyPhoto || '';
  $('#title').textContent = old ? 'Edit catch' : 'New catch';
  const field = (k, label, attrs = '') => `<div><label for="${k}">${label}</label><input id="${k}" name="${k}" value="${esc(c[k])}" ${attrs}></div>`;
  const suggest = (k, extra = []) => `<datalist id="dl-${k}">${[...new Set([...past.map(p => p[k]), ...extra].filter(Boolean))].map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
  view.innerHTML = `<form id="f">
    <section class="card"><h2>📍 Where and when</h2>
      ${field('when', 'Date and time', 'type="datetime-local" required')}
      <label for="location">Location</label><select id="location" name="location" required></select>
      <label for="water">Lake / water</label><select id="water" name="water" required></select>
      <label for="spot">Fishing spot</label><select id="spot" name="spot"></select>
      <div class="two">${field('lat', 'Latitude')}${field('lng', 'Longitude')}</div>
      <button type="button" class="alt full" id="gps">📍 Use my current location</button>
      <div class="mute" id="gpsmsg"></div>
    </section>
    <section class="card"><h2>🐟 The catch</h2>
      ${field('species', 'What you caught (leave empty for a blank)', 'list="dl-species"')}${suggest('species', ['Brown trout', 'Rainbow trout', 'Blue trout', 'Tiger trout', 'Grayling', 'Salmon', 'Sea trout'])}
      <div class="two">${field('lb', 'Weight: lb', 'type="number" min="0" step="1" inputmode="numeric"')}${field('oz', 'oz', 'type="number" min="0" step="any" inputmode="decimal"')}</div>
      <span class="label">Catch photos</span>
      <label class="filebtn">📷 Add photos<input id="pics" type="file" accept="image/*" multiple></label>
      <div class="photos" id="ph"></div>
    </section>
    <section class="card"><h2>🪶 The fly</h2>
      <label class="filebtn">📷 Photo of the fly<input id="flypic" type="file" accept="image/*"></label>
      <div class="mute">Best close up on a plain, light background.</div>
      <div class="photos" id="flyph"></div><div id="match" aria-live="polite"></div>
      ${field('fly', 'Fly name', 'list="dl-fly"')}${suggest('fly')}
    </section>
    <section class="card"><h2>🌤️ Conditions</h2>
      <label for="weather">Weather</label><select id="weather" name="weather">${['', 'Sunny', 'Cloudy', 'Overcast', 'Rain', 'Windy', 'Fog'].map(o => `<option ${c.weather === o ? 'selected' : ''}>${o}</option>`).join('')}</select>
      <label for="notes">Notes</label><textarea id="notes" name="notes" rows="4">${esc(c.notes)}</textarea>
    </section>
    <button class="full" id="save">Save catch</button>
  </form>`;

  // cascading Location > Lake > Spot dropdowns
  const sel = {location: c.location || '', water: c.water || '', spot: c.spot || ''};
  const keys = ['location', 'water', 'spot'], names = ['location', 'lake', 'fishing spot'];
  const options = i => {
    const loc = byName(places, sel.location);
    const level = i === 0 ? places : i === 1 ? loc?.lakes : loc && byName(loc.lakes, sel.water)?.spots;
    return (level || []).map(x => x.name);
  };
  const drawPlaces = () => keys.forEach((k, i) => {
    const el = $('#' + k), opts = options(i);
    if (sel[k] && !opts.includes(sel[k])) opts.unshift(sel[k]);
    const blocked = i > 0 && !sel[keys[i - 1]] && !sel[k];
    el.innerHTML = `<option value="">${blocked ? 'Choose the ' + names[i - 1] + ' first' : 'Select ' + names[i]}</option>`
      + opts.map(o => `<option value="${esc(o)}" ${o === sel[k] ? 'selected' : ''}>${esc(o)}</option>`).join('')
      + (blocked ? '' : `<option value="__new">➕ Add new ${names[i]}…</option>`);
  });
  keys.forEach((k, i) => $('#' + k).onchange = async e => {
    let v = e.target.value;
    if (v === '__new') {
      const name = await ask('New ' + names[i]);
      if (!name) return drawPlaces();
      const path = [...keys.slice(0, i).map(p => sel[p]), name];
      if (path.every(Boolean)) { v = addPath(places, path)[i]; await putPlaces(places); } else v = name;
    }
    if (v !== sel[k]) { sel[k] = v; if (i < 2) sel.spot = ''; if (i === 0 && c.location) sel.water = ''; }
    drawPlaces();
  });
  drawPlaces();

  const thumbs = (el, srcs, remove) => {
    el.innerHTML = srcs.map((p, i) => `<div><img src="${esc(p)}" alt="photo ${i + 1}"><button type="button" data-rm="${i}" aria-label="Remove photo">×</button></div>`).join('');
    el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => remove(+b.dataset.rm));
  };
  const drawPhotos = () => thumbs($('#ph'), photos, i => { photos.splice(i, 1); drawPhotos(); });
  const drawFly = () => thumbs($('#flyph'), flyPhoto ? [flyPhoto] : [], () => { flyPhoto = ''; $('#match').innerHTML = ''; drawFly(); });
  drawPhotos(); drawFly();

  const read = async (input, msg, use) => {
    const files = [...input.files]; input.value = '';
    if (!files.length) return;
    $('#save').disabled = true; loading(msg);
    for (const f of files) {
      try { await use(await shrink(f)); } catch { toast('Could not read ' + f.name); }
    }
    $('#save').disabled = false; loading();
  };
  $('#pics').onchange = e => read(e.target, 'Reeling in your photos…', src => { photos.push(src); drawPhotos(); });
  $('#flypic').onchange = e => read(e.target, 'Looking in your fly box…', async src => {
    flyPhoto = src; drawFly();
    const found = await suggestFlies(src, past);
    $('#match').innerHTML = found.length
      ? `<span class="label">Looks similar to (tap to use)</span><div class="chips">${found.map(m => `<button type="button" aria-pressed="false" data-fly="${esc(m.name)}">${esc(m.name)}${m.d < 0.15 ? ' · close match' : ' · possible'}</button>`).join('')}</div>`
      : '<p class="mute">No match in your fly box yet. Type the name and I’ll compare future photos with this one.</p>';
    $('#match').querySelectorAll('[data-fly]').forEach(b => b.onclick = () => { $('#fly').value = b.dataset.fly; toast('Fly name filled in'); });
  });

  $('#gps').onclick = () => {
    const msg = $('#gpsmsg'), lat = $('#lat'), lng = $('#lng');
    msg.textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition(
      p => { lat.value = p.coords.latitude.toFixed(5); lng.value = p.coords.longitude.toFixed(5); msg.textContent = `Accurate to about ${Math.round(p.coords.accuracy)} m`; },
      () => msg.textContent = 'No location. Check Location Services, or type it in.',
      {enableHighAccuracy: true, timeout: 20000});
  };
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const entry = {...c, ...Object.fromEntries(new FormData(e.target)), photos, flyPhoto};
    loading('Landing your catch…');
    try { await put(entry); } catch (err) { loading(); toast('Save failed: ' + (err?.message || err)); return; }
    const pb = entry.species && totalOz(entry) && past.some(p => p.id !== entry.id && p.species === entry.species && totalOz(p))
      && past.every(p => p.id === entry.id || p.species !== entry.species || totalOz(p) < totalOz(entry));
    await go('detail', entry.id); loading();
    if (!old && entry.species) celebrate();
    toast(pb ? `🏆 New personal best ${entry.species.toLowerCase()}!` : 'Saved');
  };
}
function celebrate() {
  if (!moving()) return;
  const f = document.createElement('img'); f.src = 'fish.png'; f.alt = ''; f.className = 'catchfish';
  document.body.append(f); setTimeout(() => f.remove(), 1700);
}

// ---------- detail ----------
async function detail(id) {
  const c = await get(id);
  $('#title').textContent = c.species || 'No catch';
  const rows = [['When', niceDate(c.when)], ['Location', c.location], ['Lake / water', c.water], ['Spot', c.spot], ['Weight', weight(c)],
    ['Fly', c.fly], ['Weather', c.weather], ['Notes', c.notes]];
  const map = c.lat && c.lng ? `<p><a href="https://maps.apple.com/?ll=${encodeURIComponent(c.lat)},${encodeURIComponent(c.lng)}&q=Catch" target="_blank" rel="noopener">🗺️ Open catch spot in Maps</a></p>` : '';
  view.innerHTML = `<div>${(c.photos || []).map(p => `<img class="big" src="${esc(p)}" alt="catch photo">`).join('')}</div>
    <div class="card"><dl>${rows.filter(r => r[1]).map(r => `<dt>${r[0]}</dt><dd>${esc(r[1])}</dd>`).join('')}</dl>${map}</div>
    ${c.flyPhoto ? `<div class="card"><h2>The fly</h2><img class="big" src="${esc(c.flyPhoto)}" alt="fly used"></div>` : ''}
    <div><button class="full" id="again">🎣 Log another from this spot</button><button class="alt full" id="edit">Edit</button><button class="danger full" id="del">Delete</button></div>`;
  $('#again').onclick = () => go('form', {again: id});
  $('#edit').onclick = () => go('form', id);
  $('#del').onclick = async () => { if (await ask('Delete this catch?', null, 'This cannot be undone.')) { await del(id); await go('list'); toast('Deleted'); } };
}

// ---------- stats ----------
let year = 'All';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const timeOfDay = c => { const h = new Date(c.when).getHours(); return h < 4 || h >= 21 ? 'Night (9pm–4am)' : h < 8 ? 'Dawn (4–8am)' : h < 12 ? 'Morning (8am–12)' : h < 17 ? 'Afternoon (12–5pm)' : 'Evening (5–9pm)'; };
const lakeName = c => [c.water, c.location].filter(Boolean).join(', ');
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function tally(items, key) {
  const m = new Map();
  for (const c of items) { const k = key(c); if (k) m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1]);
}
function bars(title, rows, note = '') {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return `<div class="card"><h2>${title}</h2>${rows.length ? `<ul class="bars">${rows.slice(0, 6).map(([k, n, extra]) =>
    `<li><div class="top"><span>${esc(k)}</span><b>${n}</b></div><div class="track"><span class="fill" style="display:block;width:${n / max * 100}%"></span></div>${extra ? `<div class="mute">${esc(extra)}</div>` : ''}</li>`).join('')}</ul>` : '<div class="mute">Nothing yet.</div>'}${note ? `<div class="mute">${note}</div>` : ''}</div>`;
}
async function stats() {
  $('#title').textContent = 'Stats';
  const everything = await all();
  const years = [...new Set(everything.map(c => c.when.slice(0, 4)))].sort().reverse();
  if (!years.includes(year)) year = 'All';
  const items = everything.filter(c => year === 'All' || c.when.startsWith(year));
  const fish = items.filter(c => c.species);
  const visitKey = c => c.when.slice(0, 10) + '|' + lakeName(c);
  const visits = new Set(items.map(visitKey)).size;
  const heaviest = [...fish].sort((a, b) => totalOz(b) - totalOz(a))[0];
  const weighed = fish.filter(totalOz), avg = weighed.reduce((s, c) => s + totalOz(c), 0) / (weighed.length || 1);
  const months = MONTHS.map((_, i) => fish.filter(c => +c.when.slice(5, 7) === i + 1).length);
  const top = rows => rows[0]?.[0];
  const bestMonth = fish.length ? MONTHS[months.indexOf(Math.max(...months))] : '';
  const lakes = tally(fish, lakeName).map(([name, n]) => {
    const v = new Set(items.filter(c => lakeName(c) === name).map(visitKey)).size;
    return [name, n, `${plural(v, 'visit', 'visits')} · ${(n / v).toFixed(1)} fish per visit`];
  });
  const bests = tally(fish, c => c.species).map(([s]) => [s, [...fish].filter(c => c.species === s && totalOz(c)).sort((a, b) => totalOz(b) - totalOz(a))[0]]).filter(r => r[1]);
  const tile = (n, label) => `<div class="card"><div class="num">${n}</div><div class="mute">${label}</div></div>`;
  view.innerHTML = `
    <div class="seg" style="margin-bottom:1rem">${['All', ...years].map(y => `<button data-year="${y}" aria-pressed="${y === year}">${y === 'All' ? 'All time' : y}</button>`).join('')}</div>
    ${fish.length ? `<div class="card hero"><div class="mute">Where your luck has been best</div><h2>${esc(top(lakes) || '')}</h2>
      <div>${esc([bestMonth, top(tally(fish, timeOfDay)), top(tally(fish, c => c.fly))].filter(Boolean).join(' · '))}</div>
      <div class="mute">${fish.length < 10 ? 'Early days: this gets more useful as you log more fish.' : 'Based on your most frequent catches.'}</div></div>` : ''}
    <div class="tiles">${tile(fish.length, 'fish caught')}${tile(visits, 'visits logged')}${tile(visits ? (fish.length / visits).toFixed(1) : '0', 'fish per visit')}${tile(weighed.length ? weight({oz: Math.round(avg)}) : '–', 'average weight')}</div>
    ${heaviest && totalOz(heaviest) ? `<div class="card row" role="button" tabindex="0" id="pb">${heaviest.photos?.[0] ? `<img class="thumb" src="${esc(heaviest.photos[0])}" alt="">` : '<div class="thumb">🏆</div>'}<div><div class="mute">Heaviest fish</div><b>${esc(weight(heaviest))}</b> ${esc(heaviest.species)}<div class="mute">${esc(lakeName(heaviest))}</div></div></div>` : ''}
    <div class="card"><h2>Best time of year</h2>
      <div class="cols">${months.map((n, i) => `<button data-m="${i}" aria-label="${MONTHS[i]}: ${n} fish">${n || ''}<i style="height:${n / Math.max(1, ...months) * 82}%"></i></button>`).join('')}</div>
      <div class="months">${MONTHS.map(m => `<span>${m[0]}</span>`).join('')}</div>
      <div class="mute" id="mcap" aria-live="polite">Tap a column for details.</div></div>
    ${bars('Best lakes', lakes)}
    ${bars('Best fishing spots', tally(fish, c => c.spot && `${c.spot} (${c.water})`))}
    ${bars('Best time of day', tally(fish, timeOfDay))}
    ${bars('Top flies', tally(fish, c => c.fly))}
    ${bars('Weather', tally(fish, c => c.weather))}
    ${bars('Species', tally(fish, c => c.species))}
    <div class="card"><h2>Personal bests</h2>${bests.length ? `<dl>${bests.map(([s, c]) => `<dt>${esc(s)}</dt><dd>${esc(weight(c))}</dd>`).join('')}</dl>` : '<div class="mute">Add weights to see these.</div>'}</div>`;
  view.querySelectorAll('[data-year]').forEach(b => b.onclick = () => { year = b.dataset.year; go('stats'); });
  view.querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
    view.querySelectorAll('[data-m]').forEach(x => x.classList.toggle('sel', x === b));
    const i = +b.dataset.m;
    $('#mcap').textContent = `${MONTHS[i]}: ${months[i]} fish`;
  });
  if ($('#pb')) $('#pb').onclick = () => go('detail', heaviest.id);
}

// ---------- profile ----------
async function profile() {
  $('#title').textContent = 'Profile';
  const seg = (key, opts) => `<div class="seg">${opts.map(([v, label]) => `<button type="button" data-set="${key}" data-v="${v}" aria-pressed="${String(settings[key]) === String(v)}">${label}</button>`).join('')}</div>`;
  view.innerHTML = `<div class="card"><h2>About you</h2><label for="name">Your name</label><input id="name" value="${esc(settings.name)}" placeholder="Used in your greeting"></div>
    <div class="card"><h2>Display</h2><span class="label">Text size</span>${seg('size', [['standard', 'Standard'], ['large', 'Large'], ['xl', 'Extra large']])}
      <span class="label">Appearance</span>${seg('theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']])}</div>
    <div class="card"><h2>Effects</h2><span class="label">Animations</span>${seg('motion', [[true, 'On'], [false, 'Off']])}
      <span class="label">Water droplet on tap</span>${seg('drops', [[true, 'On'], [false, 'Off']])}</div>`;
  $('#name').oninput = e => { settings.name = e.target.value.trim(); saveSettings(); };
  view.querySelectorAll('[data-set]').forEach(b => b.onclick = () => {
    const {set, v} = b.dataset;
    settings[set] = v === 'true' ? true : v === 'false' ? false : v;
    saveSettings();
    view.querySelectorAll(`[data-set="${set}"]`).forEach(x => x.setAttribute('aria-pressed', x === b));
  });
}

// ---------- splash + start ----------
function splash(ready) {
  const el = $('#splash'), spray = el.querySelector('.spray');
  if (settings.name) $('#hello').textContent = `Tight lines, ${settings.name}…`;
  spray.innerHTML = Array.from({length: 22}, () => {
    const a = Math.random() * Math.PI, r = 30 + Math.random() * 90;
    return `<b style="--x:${Math.cos(a) * r}px;--y:${-Math.sin(a) * r}px;--s:${4 + Math.random() * 7}px;--d:${.35 + Math.random() * .25}s"></b>`;
  }).join('');
  let tapped;
  const skip = new Promise(ok => tapped = ok);
  el.onclick = tapped;
  const wait = new Promise(ok => setTimeout(ok, moving() ? 3500 : 1500));
  Promise.all([ready, Promise.race([wait, skip])]).finally(() => el.classList.add('off'));
}
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
splash(go('list'));

// ---------- admin ----------
async function admin() {
  $('#title').textContent = 'Admin';
  const places = await getPlaces(), items = await all();
  const last = localStorage.getItem('lastBackup');
  const actions = p => `<button type="button" class="alt mini" data-act="rename" data-p="${p}" aria-label="Rename">✏️</button><button type="button" class="alt mini" data-act="delete" data-p="${p}" aria-label="Delete">🗑️</button>`;
  const add = (p, label) => `<button type="button" class="alt full mini" data-act="add" data-p="${p}">➕ Add ${label}</button>`;
  const open = new Set([...view.querySelectorAll('details[open]')].map(d => d.dataset.k));
  const group = (p, name, body) => `<details data-k="${esc(name)}" ${open.has(name) ? 'open' : ''}><summary>${esc(name)}</summary><div class="indent"><div class="item"><span class="mute">Rename or delete</span>${actions(p)}</div>${body}</div></details>`;
  view.innerHTML = `<div class="card"><b>Locations, lakes and spots</b><div class="mute">Tap a name to open it.</div>
    ${places.map((l, i) => group(`${i}`, l.name,
      l.lakes.map((w, j) => group(`${i}.${j}`, w.name,
        w.spots.map((sp, k) => `<div class="item"><span>${esc(sp.name)}</span>${actions(`${i}.${j}.${k}`)}</div>`).join('') + add(`${i}.${j}`, 'fishing spot'))).join('')
      + add(`${i}`, 'lake'))).join('')}
    ${add('', 'location')}</div>
    <div class="card"><b>Move to a new device</b><div class="mute">A backup holds your entries, photos and locations. Save it to iCloud Drive, then restore it on the new device.</div>
    <div class="mute">Last backup: ${last ? esc(niceDate(last)) : 'never'}</div>
    <button class="full" id="exp">⬇️ Export backup</button>
    <label class="filebtn" style="margin-top:1rem">⬆️ Import a backup<input id="imp" type="file" accept=".json,application/json"></label></div>`;

  view.querySelectorAll('[data-act]').forEach(btn => btn.onclick = async () => {
    const act = btn.dataset.act, idx = btn.dataset.p ? btn.dataset.p.split('.').map(Number) : [];
    let level = places, node; const path = [];
    for (const i of idx) { node = level[i]; path.push(node.name); var parent = level; level = node.lakes || node.spots; }
    if (act === 'add') {
      const name = await ask('New ' + ['location', 'lake', 'fishing spot'][idx.length]);
      if (!name) return;
      if (byName(level, name)) return toast('Already in the list');
      addPath(places, [...path, name]);
    } else if (act === 'delete') {
      if (!await ask(`Delete ${node.name}?`, null, 'Anything inside it is removed from the lists. Logged catches are kept.')) return;
      parent.splice(idx.at(-1), 1);
    } else {
      const name = await ask('Rename', node.name);
      if (!name || name === node.name) return;
      const clash = byName(parent, name);
      if (clash && clash !== node) return toast('That name is already used');
      const keys = ['location', 'water', 'spot'], depth = idx.length - 1;
      for (const c of items) if (path.every((n, i) => c[keys[i]] === n)) await put({...c, [keys[depth]]: name});
      node.name = name; sortNames(parent);
    }
    await putPlaces(places);
    go('admin');
  });

  $('#exp').onclick = async () => {
    const file = new File([JSON.stringify({app: 'flylog', version: 3, catches: items, places, settings})], `flylog-${nowLocal().slice(0, 10)}.json`, {type: 'application/json'});
    if (navigator.canShare?.({files: [file]})) {
      try { await navigator.share({files: [file]}); } catch { return; }
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    }
    localStorage.setItem('lastBackup', nowLocal()); await go('admin'); toast('Backup exported');
  };
  $('#imp').onchange = async e => {
    loading('Netting your data…');
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (data.app !== 'flylog' || !Array.isArray(data.catches)) throw 0;
      let n = 0;
      for (const c of data.catches) if (c.id && typeof c.when === 'string') { await put(c); n++; }
      const merged = await getPlaces();
      for (const l of data.places || []) {
        addPath(merged, [l.name]);
        for (const w of l.lakes) { addPath(merged, [l.name, w.name]); for (const sp of w.spots) addPath(merged, [l.name, w.name, sp.name]); }
      }
      await putPlaces(merged);
      if (data.settings) { Object.assign(settings, data.settings); saveSettings(); }
      await go('list'); toast(`Restored ${n} entries`);
    } catch { toast('Could not read that backup'); }
    loading();
  };
}

