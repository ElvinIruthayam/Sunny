/* ── Ra — app.js ──────────────────────────────────────────────────────────────
   Fetches IP-based geolocation, then retrieves sunrise/sunset data for today.
   Renders an animated sun arc on canvas, live clock, and all data widgets.
   Refreshes automatically at midnight.
──────────────────────────────────────────────────────────────────────────────*/

'use strict';

// ── State ──────────────────────────────────────────────────────────────────
let use12h        = true;
let sunData       = null;   // holds parsed sun times after successful fetch
let midnightTimer = null;
let dayOffset     = 0;      // 0 = today, -1 = yesterday, +1 = tomorrow…
let userLat       = null;
let userLon       = null;
let userTimezone  = null;

// ── Canvas arc engine ──────────────────────────────────────────────────────
const canvas = document.getElementById('arcCanvas');
const ctx    = canvas.getContext('2d');

let targetProgress  = 0;
let currentProgress = 0;
let srLabel = '';
let ssLabel = '';

/**
 * Draw the full sun arc frame for a given progress value (0 = sunrise, 1 = sunset).
 * @param {number} p - progress [0..1]
 */
function drawArc(p) {
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const cx = W / 2;
  const cy = H * 1.05;   // centre of the arc circle is below the canvas
  const r  = W * 0.46;

  // ── Horizon line
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(W, cy);
  ctx.strokeStyle = 'rgba(255,255,255,0.10)';
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 9]);
  ctx.stroke();
  ctx.setLineDash([]);

  // ── Full dashed arc guide
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI, 0, false);
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 10]);
  ctx.stroke();
  ctx.setLineDash([]);

  // ── Progress arc (sunrise → current position)
  // Angle goes from π (left horizon) clockwise through 3π/2 (top) to 2π (right horizon)
  const currentAngle = Math.PI + p * Math.PI;
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI, currentAngle, false);
  const arcGrad = ctx.createLinearGradient(cx - r, 0, cx + r, 0);
  arcGrad.addColorStop(0,   '#FF6B35');
  arcGrad.addColorStop(0.45,'#FFD166');
  arcGrad.addColorStop(1,   '#FF3366');
  ctx.strokeStyle = arcGrad;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // ── Sun position
  const sunX = cx + r * Math.cos(currentAngle);
  const sunY = cy + r * Math.sin(currentAngle);

  // Outer glow halo
  const halo = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 50);
  halo.addColorStop(0,   'rgba(255,215,102,0.45)');
  halo.addColorStop(0.5, 'rgba(255,107,53,0.15)');
  halo.addColorStop(1,   'rgba(255,107,53,0)');
  ctx.beginPath();
  ctx.arc(sunX, sunY, 50, 0, Math.PI * 2);
  ctx.fillStyle = halo;
  ctx.fill();

  // Sun disc
  ctx.beginPath();
  ctx.arc(sunX, sunY, 15, 0, Math.PI * 2);
  const disc = ctx.createRadialGradient(sunX - 4, sunY - 4, 0, sunX, sunY, 15);
  disc.addColorStop(0,   '#FFFFFF');
  disc.addColorStop(0.25,'#FFE8A0');
  disc.addColorStop(0.7, '#FFD166');
  disc.addColorStop(1,   '#FF6B35');
  ctx.fillStyle = disc;
  ctx.fill();

  // ── Labels (sunrise / sunset at base of arc)
  ctx.font = '500 11px "DM Mono", monospace';
  ctx.fillStyle = 'rgba(245,240,232,0.55)';
  ctx.textAlign = 'left';
  ctx.fillText('🌅 ' + srLabel, 12, H - 8);
  ctx.textAlign = 'right';
  ctx.fillText(ssLabel + ' 🌇', W - 12, H - 8);

  // ── "NOW" label above the sun
  if (p > 0.04 && p < 0.96) {
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,215,102,0.92)';
    ctx.font = 'bold 10px "DM Mono", monospace';
    const labelY = sunY < 35 ? sunY + 28 : sunY - 22;
    ctx.fillText('NOW', sunX, labelY);
  }
}

// Smooth animation loop
function animLoop() {
  currentProgress += (targetProgress - currentProgress) * 0.055;
  drawArc(currentProgress);
  requestAnimationFrame(animLoop);
}
animLoop();

// ── Sky atmosphere ─────────────────────────────────────────────────────────
function updateSky(p) {
  const sky   = document.getElementById('sky');
  const stars = document.getElementById('stars');
  const glow  = document.getElementById('horizonGlow');

  if (p <= 0 || p >= 1) {
    // Night / fully below horizon
    sky.style.background = 'linear-gradient(180deg, #07091A 0%, #0D1535 40%, #2D1B4E 65%, #8B2635 80%, #FF6B35 100%)';
    stars.style.opacity  = '1';
    glow.style.opacity   = '0.6';
  } else if (p < 0.15 || p > 0.85) {
    // Dawn / dusk transition
    sky.style.background = 'linear-gradient(180deg, #0D1535 0%, #2D4A8F 30%, #C85A30 70%, #FF9A5C 100%)';
    stars.style.opacity  = '0.4';
    glow.style.opacity   = '1';
  } else if (p < 0.35 || p > 0.65) {
    // Morning / afternoon
    sky.style.background = 'linear-gradient(180deg, #112260 0%, #1E3A85 35%, #3A6BB5 65%, #6EA8D8 100%)';
    stars.style.opacity  = '0.05';
    glow.style.opacity   = '0.3';
  } else {
    // Midday
    sky.style.background = 'linear-gradient(180deg, #0E2266 0%, #1A4BA0 40%, #3A7BD5 70%, #5C9EE0 100%)';
    stars.style.opacity  = '0';
    glow.style.opacity   = '0.1';
  }
}

// ── Phase text ─────────────────────────────────────────────────────────────
function phaseText(p) {
  if (p <= 0)        return '🌑  Before sunrise';
  if (p < 0.12)      return '🌄  Golden hour — dawn';
  if (p < 0.35)      return '🌤  Morning light';
  if (p < 0.6)       return '☀️  High sun';
  if (p < 0.82)      return '🌤  Afternoon glow';
  if (p < 1)         return '🌆  Golden hour — dusk';
  return             '🌑  After sunset';
}

// ── Time formatting ─────────────────────────────────────────────────────────
function fmt(date) {
  if (!date || isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], {
    hour:   '2-digit',
    minute: '2-digit',
    hour12: use12h,
  });
}

function durationStr(totalMins) {
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  return `${h}h ${m}m`;
}

function relativeStr(diffMins) {
  const abs = Math.abs(diffMins);
  if (diffMins < 0) {
    if (abs < 60)  return `${abs}m ago`;
    return `${Math.floor(abs/60)}h ${abs%60}m ago`;
  }
  if (diffMins === 0) return 'right now';
  if (diffMins < 60)  return `in ${diffMins}m`;
  return `in ${Math.floor(diffMins/60)}h ${diffMins%60}m`;
}

// ── Parse API time string → a Date on a given base date ───────────────────
// Updated to accept a base Date so we can parse times for non-today days.
// Falls back to today if no base provided.
function parseLocalTime(str, baseDate) {
  if (!str || str === 'false') return null;
  str = str.trim();
  const d = baseDate ? new Date(baseDate) : new Date();
  if (str.includes(' ')) {
    const [time, mer] = str.split(' ');
    let [h, m, s] = time.split(':').map(Number);
    if (mer === 'PM' && h !== 12) h += 12;
    if (mer === 'AM' && h === 12) h = 0;
    d.setHours(h, m, s || 0, 0);
  } else {
    const [h, m, s] = str.split(':').map(Number);
    d.setHours(h, m, s || 0, 0);
  }
  if (isNaN(d.getTime())) return null;
  return d;
}

// ── loadSunData: fetch & render sun data for current dayOffset ─────────────
async function loadSunData() {
  if (userLat === null) return;

  const targetDate = new Date();
  targetDate.setDate(targetDate.getDate() + dayOffset);
  const dateStr = targetDate.toISOString().split('T')[0];

  document.getElementById('nowDate').textContent = targetDate.toLocaleDateString([], {
    weekday: 'short', month: 'short', day: 'numeric',
  });

  try {
    const sunRes = await fetch(
      `https://api.sunrisesunset.io/json?lat=${userLat}&lng=${userLon}&timezone=${encodeURIComponent(userTimezone)}&date=${dateStr}`
    );
    if (!sunRes.ok) throw new Error(`Sun data service returned ${sunRes.status}`);
    const sunJson = await sunRes.json();
    if (sunJson.status !== 'OK') throw new Error('Sun data unavailable for this location');

    const r = sunJson.results;
    sunData = {
      sunrise: parseLocalTime(r.sunrise,    targetDate),
      sunset:  parseLocalTime(r.sunset,     targetDate),
      noon:    parseLocalTime(r.solar_noon, targetDate),
    };

    const now         = new Date();
    const daylightMin = Math.round((sunData.sunset - sunData.sunrise) / 60000);

    let progress;
    if (dayOffset === 0) {
      progress = (now - sunData.sunrise) / (sunData.sunset - sunData.sunrise);
    } else {
      progress = dayOffset < 0 ? 1 : 0;
    }
    progress = Math.max(0, Math.min(1, progress));

    srLabel = fmt(sunData.sunrise);
    ssLabel = fmt(sunData.sunset);
    document.getElementById('sunriseTime').textContent = fmt(sunData.sunrise);
    document.getElementById('sunsetTime').textContent  = fmt(sunData.sunset);
    document.getElementById('solarNoon').textContent   = fmt(sunData.noon);
    document.getElementById('dayLength').textContent   = durationStr(daylightMin);

    const elapsed = dayOffset === 0
      ? Math.max(0, Math.round((now - sunData.sunrise) / 60000))
      : dayOffset < 0 ? daylightMin : 0;
    document.getElementById('daylightElapsed').textContent = durationStr(elapsed);

    targetProgress = progress;
    updateSky(dayOffset === 0 ? progress : dayOffset < 0 ? 1 : 0);
    document.getElementById('phaseBadge').textContent =
      dayOffset === 0 ? phaseText(progress)
      : dayOffset < 0 ? '🌑  Past day'
      : '🌑  Future day';

    setTimeout(() => {
      document.getElementById('daylightFill').style.width = Math.round(progress * 100) + '%';
    }, 300);

  } catch (err) {
    console.error('[Ra] Sun data error:', err);
  }
}

// ── Main init ──────────────────────────────────────────────────────────────
async function init() {
  document.getElementById('loadingOverlay').classList.remove('hidden');
  document.getElementById('errorOverlay').classList.add('hidden');
  document.getElementById('loadingText').textContent = 'Summoning Ra…';
  dayOffset = 0;
  updateDayNav();

  try {
    // Step 1: Browser Geolocation
    document.getElementById('loadingText').textContent = 'Requesting location…';
    const { lat, lon } = await new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('Geolocation is not supported by this browser'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        pos => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
        err => {
          if (err.code === 1) reject(new Error('Location permission was denied'));
          else if (err.code === 2) reject(new Error('Position unavailable — check your connection'));
          else reject(new Error('Location request timed out'));
        },
        { timeout: 12000, maximumAge: 300000 }
      );
    });

    userLat      = lat;
    userLon      = lon;
    userTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

    // Step 2: Reverse geocode
    document.getElementById('loadingText').textContent = 'Finding your location…';
    try {
      const nomRes  = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`,
        { headers: { 'Accept-Language': 'en', 'User-Agent': 'Ra-SunApp/1.0' } }
      );
      const nomJson = await nomRes.json();
      const addr    = nomJson.address || {};
      const city    = addr.city || addr.town || addr.village || addr.municipality || '';
      const region  = addr.state || addr.county || '';
      const country = addr.country || '';
      document.getElementById('locationText').textContent =
        [city, region, country].filter(Boolean).join(', ');
    } catch {
      document.getElementById('locationText').textContent =
        `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`;
    }

    // Step 3: Sun data
    document.getElementById('loadingText').textContent = 'Reading the sky…';
    await loadSunData();

    // Reveal app
    document.getElementById('loadingOverlay').classList.add('hidden');
    const app = document.getElementById('app');
    app.style.opacity = '0';
    app.style.transition = 'opacity 0.8s ease';
    requestAnimationFrame(() => { app.style.opacity = '1'; });

    scheduleRefresh();

  } catch (err) {
    console.error('[Ra]', err);
    document.getElementById('loadingOverlay').classList.add('hidden');
    document.getElementById('errorMsg').textContent =
      err.message + '\n\nTip: allow location access and refresh.';
    document.getElementById('errorOverlay').classList.remove('hidden');
  }
}

// ── Monthly overview ───────────────────────────────────────────────────────
let monthOffset    = 0;
let monthPanelOpen = false;
let monthCache     = {};

const monthCanvas = document.getElementById('monthCanvas');
const mctx        = monthCanvas.getContext('2d');

// ── Yearly overview ────────────────────────────────────────────────────────
let yearOffset    = 0;
let yearPanelOpen = false;
let yearCache     = {};

const yearCanvas = document.getElementById('yearCanvas');
const yctx       = yearCanvas.getContext('2d');

async function fetchMonthData(year, month) {
  const key = `${year}-${String(month).padStart(2, '0')}`;
  if (monthCache[key]) return monthCache[key];

  const daysInMonth = new Date(year, month, 0).getDate();
  const start = `${year}-${String(month).padStart(2,'0')}-01`;
  const end   = `${year}-${String(month).padStart(2,'0')}-${daysInMonth}`;
  const url   = `https://api.sunrisesunset.io/json?lat=${userLat}&lng=${userLon}` +
                `&timezone=${encodeURIComponent(userTimezone)}&date_start=${start}&date_end=${end}`;

  const res  = await fetch(url);
  const json = await res.json();
  if (json.status !== 'OK') throw new Error('Month data unavailable');

  const results = json.results.map((r, i) => {
    const base = new Date(year, month - 1, i + 1);
    const sr   = parseLocalTime(r.sunrise, base);
    const ss   = parseLocalTime(r.sunset,  base);
    return { day: i + 1, sr, ss };
  }).filter(d => d.sr && d.ss);

  monthCache[key] = results;
  return results;
}

function drawMonthChart(data, year, month) {
  const W = monthCanvas.width;
  const H = monthCanvas.height;
  mctx.clearRect(0, 0, W, H);

  const padL = 46, padR = 16, padT = 16, padB = 34;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  // Determine time range from actual data with some padding
  const allMins = data.flatMap(d => [
    d.sr.getHours() * 60 + d.sr.getMinutes(),
    d.ss.getHours() * 60 + d.ss.getMinutes(),
  ]);
  const minTime = Math.max(0,    Math.floor(Math.min(...allMins) / 30) * 30 - 30);
  const maxTime = Math.min(1440, Math.ceil( Math.max(...allMins) / 30) * 30 + 30);

  const toX = (date) => {
    const mins = date.getHours() * 60 + date.getMinutes();
    return padL + ((mins - minTime) / (maxTime - minTime)) * chartW;
  };
  const toY = (idx) => padT + (idx / (data.length - 1 || 1)) * chartH;

  const today       = new Date();
  const isCurMonth  = today.getFullYear() === year && today.getMonth() + 1 === month;
  const barH        = Math.max(3, chartH / data.length - 1.5);

  // Grid lines
  for (let t = minTime; t <= maxTime; t += 60) {
    const x = padL + ((t - minTime) / (maxTime - minTime)) * chartW;
    mctx.beginPath();
    mctx.moveTo(x, padT);
    mctx.lineTo(x, H - padB);
    mctx.strokeStyle = 'rgba(255,255,255,0.06)';
    mctx.lineWidth = 1;
    mctx.stroke();
  }

  data.forEach((d, i) => {
    const y  = toY(i);
    const x1 = toX(d.sr);
    const x2 = toX(d.ss);

    // Daylight band
    const grad = mctx.createLinearGradient(x1, 0, x2, 0);
    grad.addColorStop(0,    'rgba(255,107,53,0.40)');
    grad.addColorStop(0.3,  'rgba(255,209,102,0.50)');
    grad.addColorStop(0.7,  'rgba(255,209,102,0.50)');
    grad.addColorStop(1,    'rgba(255,107,53,0.40)');
    mctx.fillStyle = grad;
    mctx.fillRect(x1, y - barH / 2, x2 - x1, barH);

    // Today highlight
    if (isCurMonth && d.day === today.getDate()) {
      mctx.strokeStyle = 'rgba(255,209,102,0.9)';
      mctx.lineWidth = 1.5;
      mctx.strokeRect(x1 - 1, y - barH / 2 - 2, x2 - x1 + 2, barH + 4);
    }

    // Sunrise dot
    mctx.beginPath();
    mctx.arc(x1, y, 2.5, 0, Math.PI * 2);
    mctx.fillStyle = '#FF6B35';
    mctx.fill();

    // Sunset dot
    mctx.beginPath();
    mctx.arc(x2, y, 2.5, 0, Math.PI * 2);
    mctx.fillStyle = '#FFD166';
    mctx.fill();

    // Day labels
    if (d.day === 1 || d.day % 5 === 0 || d.day === data.length) {
      mctx.fillStyle = isCurMonth && d.day === today.getDate()
        ? 'rgba(255,209,102,0.9)'
        : 'rgba(245,240,232,0.4)';
      mctx.font = '10px "DM Mono", monospace';
      mctx.textAlign = 'right';
      mctx.fillText(d.day, padL - 6, y + 3.5);
    }
  });

  // X-axis time labels
  mctx.textAlign = 'center';
  for (let t = minTime; t <= maxTime; t += 60) {
    const h = Math.floor(t / 60);
    const x = padL + ((t - minTime) / (maxTime - minTime)) * chartW;
    const label = h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h-12}pm`;
    mctx.fillStyle = 'rgba(245,240,232,0.28)';
    mctx.font = '9px "DM Mono", monospace';
    mctx.fillText(label, x, H - padB + 14);
  }
}

async function loadMonthPanel() {
  const ref   = new Date();
  ref.setMonth(ref.getMonth() + monthOffset);
  const year  = ref.getFullYear();
  const month = ref.getMonth() + 1;

  document.getElementById('monthPanelTitle').textContent =
    new Date(year, month - 1).toLocaleDateString([], { month: 'long', year: 'numeric' });
  document.getElementById('monthLoading').style.display = 'block';
  monthCanvas.classList.add('hidden');

  try {
    const data = await fetchMonthData(year, month);
    document.getElementById('monthLoading').style.display = 'none';
    monthCanvas.classList.remove('hidden');
    drawMonthChart(data, year, month);
  } catch (err) {
    document.getElementById('monthLoading').textContent = 'Could not load month data';
    console.error(err);
  }
}

// ── Yearly data fetch & chart ──────────────────────────────────────────────
async function fetchYearData(year) {
  const key = String(year);
  if (yearCache[key]) return yearCache[key];

  const url = `https://api.sunrisesunset.io/json?lat=${userLat}&lng=${userLon}` +
              `&timezone=${encodeURIComponent(userTimezone)}` +
              `&date_start=${year}-01-01&date_end=${year}-12-31`;

  const res  = await fetch(url);
  const json = await res.json();
  if (json.status !== 'OK') throw new Error('Year data unavailable');

  const results = json.results.map((r, i) => {
    const date = new Date(year, 0, i + 1);
    const sr = parseLocalTime(r.sunrise, date);
    const ss = parseLocalTime(r.sunset,  date);
    if (!sr || !ss) return null;
    return { doy: i + 1, month: date.getMonth() + 1, day: date.getDate(), sr, ss };
  }).filter(Boolean);

  yearCache[key] = results;
  return results;
}

function drawYearChart(data, year) {
  const W = yearCanvas.width;
  const H = yearCanvas.height;
  yctx.clearRect(0, 0, W, H);

  const padL = 46, padR = 16, padT = 20, padB = 36;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;
  const total  = data.length;

  const allMins = data.flatMap(d => [
    d.sr.getHours() * 60 + d.sr.getMinutes(),
    d.ss.getHours() * 60 + d.ss.getMinutes(),
  ]);
  const minTime = Math.max(0,    Math.floor(Math.min(...allMins) / 60) * 60 - 30);
  const maxTime = Math.min(1440, Math.ceil( Math.max(...allMins) / 60) * 60 + 30);

  const toX = (doy)  => padL + ((doy - 1) / Math.max(total - 1, 1)) * chartW;
  const toY = (date) => {
    const mins = date.getHours() * 60 + date.getMinutes();
    return padT + chartH - ((mins - minTime) / (maxTime - minTime)) * chartH;
  };

  // Filled daylight band
  yctx.beginPath();
  data.forEach((d, i) => {
    const x = toX(d.doy), y = toY(d.ss);
    if (i === 0) yctx.moveTo(x, y); else yctx.lineTo(x, y);
  });
  for (let i = data.length - 1; i >= 0; i--) {
    yctx.lineTo(toX(data[i].doy), toY(data[i].sr));
  }
  yctx.closePath();
  const fill = yctx.createLinearGradient(padL, 0, padL + chartW, 0);
  fill.addColorStop(0,    'rgba(255,107,53,0.12)');
  fill.addColorStop(0.25, 'rgba(255,209,102,0.22)');
  fill.addColorStop(0.5,  'rgba(255,209,102,0.28)');
  fill.addColorStop(0.75, 'rgba(255,209,102,0.22)');
  fill.addColorStop(1,    'rgba(255,107,53,0.12)');
  yctx.fillStyle = fill;
  yctx.fill();

  // Month dividers & labels
  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  let doy = 0;
  for (let m = 0; m < 12; m++) {
    const daysInM = new Date(year, m + 1, 0).getDate();
    if (m > 0) {
      const x = toX(doy + 1);
      yctx.beginPath();
      yctx.moveTo(x, padT);
      yctx.lineTo(x, H - padB);
      yctx.strokeStyle = 'rgba(255,255,255,0.07)';
      yctx.lineWidth = 1;
      yctx.stroke();
    }
    const midX = toX(doy + Math.floor(daysInM / 2) + 1);
    yctx.fillStyle  = 'rgba(245,240,232,0.28)';
    yctx.font       = '9px "DM Mono", monospace';
    yctx.textAlign  = 'center';
    yctx.fillText(monthNames[m], midX, H - padB + 14);
    doy += daysInM;
  }

  // Sunrise curve
  yctx.beginPath();
  data.forEach((d, i) => {
    const x = toX(d.doy), y = toY(d.sr);
    if (i === 0) yctx.moveTo(x, y); else yctx.lineTo(x, y);
  });
  yctx.strokeStyle = '#FF6B35';
  yctx.lineWidth   = 1.5;
  yctx.stroke();

  // Sunset curve
  yctx.beginPath();
  data.forEach((d, i) => {
    const x = toX(d.doy), y = toY(d.ss);
    if (i === 0) yctx.moveTo(x, y); else yctx.lineTo(x, y);
  });
  yctx.strokeStyle = '#FFD166';
  yctx.lineWidth   = 1.5;
  yctx.stroke();

  // Today marker
  const today = new Date();
  if (today.getFullYear() === year) {
    const entry = data.find(d => d.month === today.getMonth() + 1 && d.day === today.getDate());
    if (entry) {
      const x = toX(entry.doy);
      yctx.beginPath();
      yctx.moveTo(x, padT);
      yctx.lineTo(x, H - padB);
      yctx.strokeStyle = 'rgba(255,209,102,0.65)';
      yctx.lineWidth   = 1.5;
      yctx.setLineDash([3, 4]);
      yctx.stroke();
      yctx.setLineDash([]);
    }
  }

  // Y-axis labels + horizontal grid
  yctx.textAlign = 'right';
  for (let t = minTime; t <= maxTime; t += 60) {
    const h     = Math.floor(t / 60);
    const y     = padT + chartH - ((t - minTime) / (maxTime - minTime)) * chartH;
    const label = h === 0 ? '12am' : h < 12 ? `${h}am` : h === 12 ? '12pm' : `${h - 12}pm`;
    yctx.fillStyle = 'rgba(245,240,232,0.25)';
    yctx.font      = '9px "DM Mono", monospace';
    yctx.fillText(label, padL - 5, y + 3.5);
    yctx.beginPath();
    yctx.moveTo(padL, y);
    yctx.lineTo(W - padR, y);
    yctx.strokeStyle = 'rgba(255,255,255,0.04)';
    yctx.lineWidth   = 1;
    yctx.stroke();
  }
}

async function loadYearPanel() {
  const year = new Date().getFullYear() + yearOffset;
  document.getElementById('yearPanelTitle').textContent = String(year);
  document.getElementById('yearLoading').style.display  = 'block';
  yearCanvas.classList.add('hidden');

  try {
    const data = await fetchYearData(year);
    document.getElementById('yearLoading').style.display = 'none';
    yearCanvas.classList.remove('hidden');
    drawYearChart(data, year);
  } catch (err) {
    document.getElementById('yearLoading').textContent = 'Could not load year data';
    console.error(err);
  }
}

document.getElementById('monthToggleBtn').addEventListener('click', () => {
  monthPanelOpen = !monthPanelOpen;
  document.getElementById('monthPanel').classList.toggle('hidden', !monthPanelOpen);
  document.getElementById('monthToggleArrow').classList.toggle('open', monthPanelOpen);
  if (monthPanelOpen && userLat !== null) loadMonthPanel();
});

document.getElementById('prevMonth').addEventListener('click', () => { monthOffset--; loadMonthPanel(); });
document.getElementById('nextMonth').addEventListener('click', () => { monthOffset++; loadMonthPanel(); });

document.getElementById('yearToggleBtn').addEventListener('click', () => {
  yearPanelOpen = !yearPanelOpen;
  document.getElementById('yearPanel').classList.toggle('hidden', !yearPanelOpen);
  document.getElementById('yearToggleArrow').classList.toggle('open', yearPanelOpen);
  if (yearPanelOpen && userLat !== null) loadYearPanel();
});

document.getElementById('prevYear').addEventListener('click', () => { yearOffset--; loadYearPanel(); });
document.getElementById('nextYear').addEventListener('click', () => { yearOffset++; loadYearPanel(); });

// Retry button
document.getElementById('retryBtn').addEventListener('click', init);

// ── Boot ───────────────────────────────────────────────────────────────────
init();


// ── Clock tick ─────────────────────────────────────────────────────────────
function tickClock() {
  const now = new Date();
  document.getElementById('nowTime').textContent = now.toLocaleTimeString([], {
    hour:   '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: use12h,
  });

  // Update relative times live if we have data
  if (sunData) {
    const srDiff = Math.round((sunData.sunrise - now) / 60000);
    const ssDiff = Math.round((sunData.sunset  - now) / 60000);
    document.getElementById('sunriseRelative').textContent = relativeStr(srDiff);
    document.getElementById('sunsetRelative').textContent  = relativeStr(ssDiff);

    // Update arc progress live
    let p = (now - sunData.sunrise) / (sunData.sunset - sunData.sunrise);
    p = Math.max(0, Math.min(1, p));
    targetProgress = p;
    document.getElementById('daylightFill').style.width = Math.round(p * 100) + '%';
    document.getElementById('phaseBadge').textContent   = phaseText(p);
    updateSky(p);
  }
}

setInterval(tickClock, 1000);
tickClock();

// ── Update displayed times when 12/24h toggle changes ─────────────────────
function refreshTimeDisplay() {
  if (!sunData) return;
  document.getElementById('sunriseTime').textContent = fmt(sunData.sunrise);
  document.getElementById('sunsetTime').textContent  = fmt(sunData.sunset);
  document.getElementById('solarNoon').textContent   = fmt(sunData.noon);
  srLabel = fmt(sunData.sunrise);
  ssLabel = fmt(sunData.sunset);

  document.getElementById('nowTime').textContent = new Date().toLocaleTimeString([], {
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: use12h,
  });
}

document.getElementById('fmtToggle').addEventListener('click', () => {
  use12h = !use12h;
  document.getElementById('fmtToggle').textContent = use12h ? '12h' : '24h';
  refreshTimeDisplay();
});

// ── Day navigation ────────────────────────────────────────────────────────
function updateDayNav() {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  const label = dayOffset === 0
    ? 'Today'
    : dayOffset === 1 ? 'Tomorrow'
    : dayOffset === -1 ? 'Yesterday'
    : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  document.getElementById('dayNavLabel').textContent = label;
  const todayBtn = document.getElementById('todayBtn');
  if (dayOffset === 0) todayBtn.classList.add('hidden');
  else todayBtn.classList.remove('hidden');
}

document.getElementById('prevDay').addEventListener('click', () => {
  dayOffset--;
  updateDayNav();
  loadSunData();
});

document.getElementById('nextDay').addEventListener('click', () => {
  dayOffset++;
  updateDayNav();
  loadSunData();
});

document.getElementById('todayBtn').addEventListener('click', () => {
  dayOffset = 0;
  updateDayNav();
  loadSunData();
});

// ── Auto-refresh at midnight ───────────────────────────────────────────────
function scheduleRefresh() {
  if (midnightTimer) clearTimeout(midnightTimer);
  const now      = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  tomorrow.setHours(0, 0, 5, 0); // 00:00:05 next day
  const msUntil = tomorrow - now;
  midnightTimer = setTimeout(() => {
    init();
    scheduleRefresh();
  }, msUntil);
}
