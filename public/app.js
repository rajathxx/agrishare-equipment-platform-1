let token = localStorage.getItem('agrishare_token') || '';
let currentUser = JSON.parse(localStorage.getItem('agrishare_user') || 'null');
let center = { lat: 30.901, lng: 75.8573 };
let radiusKm = 15;
let selectedCat = 'all';
let searchTerm = '';
let cachedEquipment = [];
let activeBookingEq = null;
let sweepAngle = 0;
let plottedBlips = [];
let hoveredBlipId = null;

const $ = (id) => document.getElementById(id);
const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

function openModal(id) { $(id).classList.remove('hidden'); }
function closeModal(id) { $(id).classList.add('hidden'); }

function toast(msg, isErr = false) {
  const el = document.createElement('div');
  el.className = `toast${isErr ? ' err' : ''}`;
  el.textContent = msg;
  $('toastStack').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 250); }, 3800);
}

function formatCategory(cat) {
  return { tractor: 'Tractor', harvester: 'Combine Harvester', rotavator: 'Rotavator', power_tiller: 'Power Tiller', sprayer: 'Crop Sprayer' }[cat] || cat;
}

function getMachineArtwork(cat, age) {
  const sky = cat === 'harvester' ? ['#e69d24', '#f7d57e'] : cat === 'rotavator' ? ['#1b5739', '#6ab04c'] : ['#134029', '#3a8652'];
  const machine = cat === 'harvester'
    ? `<rect x="135" y="64" width="125" height="52" rx="10" fill="#e59c1d" stroke="#103724" stroke-width="3"/><rect x="160" y="74" width="44" height="22" rx="4" fill="#d9f2e6"/><rect x="70" y="96" width="68" height="20" rx="5" fill="#c84b31"/><circle cx="90" cy="108" r="14" fill="none" stroke="#ffe184" stroke-width="3" stroke-dasharray="6 4"/><circle cx="165" cy="122" r="20" fill="#18231c"/><circle cx="165" cy="122" r="9" fill="#f5c451"/><circle cx="242" cy="126" r="14" fill="#18231c"/><circle cx="242" cy="126" r="6" fill="#f5c451"/>`
    : cat === 'rotavator'
    ? `<rect x="120" y="76" width="150" height="36" rx="10" fill="#c84b31" stroke="#fff" stroke-width="2"/><path d="M135,112 L135,134 M160,112 L160,134 M185,112 L185,134 M210,112 L210,134 M235,112 L235,134 M255,112 L255,134" stroke="#18231c" stroke-width="6" stroke-linecap="round"/><rect x="172" y="54" width="44" height="24" rx="5" fill="#103724"/>`
    : cat === 'power_tiller' || cat === 'sprayer'
    ? `<rect x="145" y="78" width="90" height="34" rx="8" fill="#2e7d32" stroke="#f5c451" stroke-width="2.5"/><path d="M235,90 L285,68 M235,96 L282,82" stroke="#18231c" stroke-width="5" stroke-linecap="round"/><circle cx="176" cy="120" r="20" fill="#18231c"/><circle cx="176" cy="120" r="9" fill="#f5c451"/>`
    : `<rect x="165" y="66" width="92" height="38" rx="8" fill="${age >= 8 ? '#c84b31' : '#1b7a46'}"/><rect x="176" y="74" width="66" height="9" rx="3" fill="#f5c451"/><rect x="234" y="40" width="7" height="28" rx="3" fill="#18231c"/><path d="M120,42 L175,42 L180,76 L112,76 Z" fill="#103724" stroke="#f5c451" stroke-width="2.5"/><rect x="128" y="49" width="38" height="20" rx="3" fill="#d9f5e6" opacity="0.75"/><circle cx="145" cy="112" r="28" fill="#18231c"/><circle cx="145" cy="112" r="13" fill="#f5c451"/><circle cx="145" cy="112" r="5" fill="#c84b31"/><circle cx="242" cy="122" r="18" fill="#18231c"/><circle cx="242" cy="122" r="8" fill="#f5c451"/>`;
  return `<svg viewBox="0 0 380 175" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g-${cat}-${age}" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${sky[0]}"/><stop offset="100%" stop-color="${sky[1]}"/></linearGradient></defs><rect width="380" height="175" fill="url(#g-${cat}-${age})"/><circle cx="315" cy="44" r="24" fill="#ffe28a" opacity="0.55"/><path d="M0,128 Q110,104 220,126 T380,118 L380,175 L0,175 Z" fill="#184d32"/><path d="M0,142 Q140,126 260,144 T380,136 L380,175 L0,175 Z" fill="#c99023"/>${machine}</svg>`;
}

async function api(url, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const res = await fetch(url, { ...opts, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function calcCap(cat, age, cond, hp = 45) {
  const map = {
    tractor: { base: 750000, bands: [[3,1800,3600],[7,1000,2600],[12,500,2000],[99,400,1400]] },
    harvester: { base: 2200000, bands: [[3,4500,8500],[7,3200,6500],[12,2000,4800],[99,1500,3500]] },
    rotavator: { base: 135000, bands: [[3,700,1600],[7,500,1200],[12,350,950],[99,250,700]] },
    power_tiller: { base: 195000, bands: [[3,600,1400],[7,450,1100],[12,300,850],[99,250,650]] },
    sprayer: { base: 85000, bands: [[3,450,1100],[7,350,850],[12,250,650],[99,200,500]] }
  };
  const cfg = map[cat] || map.tractor;
  const ageN = Math.max(0, Number(age) || 0);
  const band = cfg.bands.find((b) => ageN <= b[0]);
  const mod = cond === 'Fair / Minor Wear' ? 0.85 : cond === 'Good' ? 0.95 : 1;
  const min = band[1];
  const max = Math.max(min + 100, Math.round((band[2] * mod) / 50) * 50);
  const resale = Math.round(((cfg.base + Math.max(0, hp - 35) * 6000) * Math.max(0.24, Math.pow(0.92, ageN))) / 5000) * 5000;
  return { min, max, resale };
}

function updateCapBanner() {
  const { min, max } = calcCap($('fCategory').value, $('fAge').value, $('fCondition').value, $('fHp').value);
  const val = Number($('fRate').value) || 0;
  const ok = val >= min && val <= max;
  $('capBanner').className = `fair-gauge-card ${ok ? '' : 'invalid'}`;
  $('capText').textContent = ok
    ? `✓ Approved Fair Rate: ${inr(val)}/day is inside ${inr(min)} – ${inr(max)} / day`
    : `✕ Blocked Overcharge / Underprice: Must stay between ${inr(min)} and ${inr(max)} / day`;
  $('gaugeMin').textContent = `${inr(min)} Min`;
  $('gaugeMax').textContent = `${inr(max)} Max`;
  const pct = Math.max(4, Math.min(96, 18 + ((val - min) / Math.max(1, max - min)) * 64));
  $('gaugeMarker').style.left = `${pct}%`;
}

function animateRadar() { sweepAngle = (sweepAngle + 0.018) % (Math.PI * 2); drawRadar(); requestAnimationFrame(animateRadar); }

function drawRadar() {
  const c = $('radarCanvas'); if (!c) return;
  const ctx = c.getContext('2d');
  const w = c.width, h = c.height, cx = w / 2, cy = h / 2 + 4, maxR = 148, outerR = 182;
  const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, outerR * 1.25);
  grad.addColorStop(0, '#123a26'); grad.addColorStop(1, '#06150e');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(126,247,178,0.14)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - outerR, cy); ctx.lineTo(cx + outerR, cy); ctx.moveTo(cx, cy - outerR); ctx.lineTo(cx, cy + outerR); ctx.stroke();

  [0.333, 0.666, 1].forEach((f, i) => {
    const r = maxR * f;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = i === 2 ? 'rgba(245,196,81,0.75)' : 'rgba(126,247,178,0.25)';
    ctx.lineWidth = i === 2 ? 2 : 1; ctx.stroke();
    ctx.fillStyle = i === 2 ? '#f5c451' : 'rgba(180,238,205,0.7)';
    ctx.font = '600 11px monospace';
    ctx.fillText(`${Math.round(radiusKm * f)} km`, cx + 6, cy - r + 13);
  });

  ctx.fillStyle = '#f5c451'; ctx.font = '700 11px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - outerR + 4); ctx.fillText('S', cx, cy + outerR + 10);
  ctx.fillText('E', cx + outerR + 6, cy + 4); ctx.fillText('W', cx - outerR - 6, cy + 4);
  ctx.textAlign = 'left';

  ctx.save(); ctx.translate(cx, cy); ctx.rotate(sweepAngle);
  const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, maxR);
  sg.addColorStop(0, 'rgba(245,196,81,0.32)'); sg.addColorStop(1, 'rgba(126,247,178,0.03)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, maxR, -0.52, 0); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(245,196,81,0.85)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(maxR, 0); ctx.stroke();
  ctx.restore();

  plottedBlips = [];
  const pulse = (Math.sin(Date.now() / 300) + 1) / 2;
  cachedEquipment.forEach((eq) => {
    const rad = ((eq.bearing_deg || 0) - 90) * (Math.PI / 180);
    const r = eq.within_radius ? Math.max(22, (eq.distance_km / radiusKm) * (maxR - 10)) : maxR + 22;
    const x = cx + Math.cos(rad) * r, y = cy + Math.sin(rad) * r;
    plottedBlips.push({ x, y, eq });
    const hov = hoveredBlipId === eq.id;
    ctx.beginPath(); ctx.arc(x, y, (hov ? 14 : 9) + pulse * 4, 0, Math.PI * 2);
    ctx.fillStyle = eq.within_radius ? 'rgba(245,196,81,0.22)' : 'rgba(224,109,83,0.2)'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, hov ? 7.5 : 5.8, 0, Math.PI * 2);
    ctx.fillStyle = eq.within_radius ? '#f5c451' : '#e06d53'; ctx.fill();
    ctx.strokeStyle = '#06150e'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = eq.within_radius ? '#faf5eb' : '#f3b7a9';
    ctx.font = '600 11px sans-serif';
    ctx.fillText(`${eq.name.split(' ')[0]} (${eq.distance_km}km)`, x + 9, y + 3);
  });

  ctx.beginPath(); ctx.arc(cx, cy, 10 + pulse * 4, 0, Math.PI * 2); ctx.fillStyle = 'rgba(74,222,128,0.26)'; ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy, 6.5, 0, Math.PI * 2); ctx.fillStyle = '#4ade80'; ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
}

$('radarCanvas').addEventListener('mousemove', (e) => {
  const rect = e.target.getBoundingClientRect();
  const scaleX = e.target.width / rect.width, scaleY = e.target.height / rect.height;
  const mx = (e.clientX - rect.left) * scaleX, my = (e.clientY - rect.top) * scaleY;
  const hit = plottedBlips.find((b) => Math.hypot(mx - b.x, my - b.y) < 16);
  const tip = $('radarTooltip');
  if (hit) {
    hoveredBlipId = hit.eq.id; e.target.style.cursor = 'pointer';
    tip.innerHTML = `<strong>${hit.eq.name}</strong><div>📡 ${hit.eq.distance_km} km • ${hit.eq.horsepower} HP • ${inr(hit.eq.daily_rate)}/day</div><div>🛡️ Resale Liability: ${inr(hit.eq.resale_value)}</div><div style="color:#f5c451;margin-top:3px;">Click dot to reserve →</div>`;
    tip.style.left = Math.min(rect.width - 235, Math.max(10, (hit.x / scaleX) + 14)) + 'px';
    tip.style.top = Math.min(rect.height - 95, Math.max(10, (hit.y / scaleY) - 14)) + 'px';
    tip.classList.remove('hidden');
  } else { hoveredBlipId = null; e.target.style.cursor = 'crosshair'; tip.classList.add('hidden'); }
});
$('radarCanvas').addEventListener('click', () => { if (hoveredBlipId) openBooking(hoveredBlipId); });
$('radarCanvas').addEventListener('mouseleave', () => { hoveredBlipId = null; $('radarTooltip').classList.add('hidden'); });

async function loadEquipment() {
  const data = await api(`/api/equipment?lat=${center.lat}&lng=${center.lng}&radius=${radiusKm}&category=${selectedCat}`);
  cachedEquipment = data.equipment;
  const insideCount = data.withinRadiusCount;
  const outsideCount = cachedEquipment.length - insideCount;
  $('heroMachineCount').textContent = cachedEquipment.length;
  $('heroInRangeCount').textContent = insideCount;
  $('heroRadiusBadge').textContent = `📡 ${radiusKm} km GPS Geofence Live`;
  $('radarRangeHud').textContent = `RANGE: ${radiusKm.toFixed(1)} KM`;
  $('insideCountNum').textContent = insideCount;
  $('outsideCountNum').textContent = outsideCount;
  $('gpsSummary').textContent = `Showing ${insideCount} bookable machine(s) inside ${radiusKm} km radius.`;

  const showOut = $('showOutsideChk').checked;
  const visible = (showOut ? cachedEquipment : cachedEquipment.filter((e) => e.within_radius)).filter((e) => {
    if (!searchTerm) return true;
    return `${e.name} ${e.location_name} ${e.owner_name} ${e.category} ${e.description}`.toLowerCase().includes(searchTerm);
  });

  $('equipmentGrid').innerHTML = visible.length
    ? visible.map((eq) => `
      <article class="eq-card ${eq.within_radius ? '' : 'outside'}">
        <div class="eq-art">
          ${getMachineArtwork(eq.category, eq.age_years)}
          <div class="art-badges">
            <span class="badge ${eq.within_radius ? 'badge-in' : 'badge-out'}">📡 ${eq.distance_km} km • ${eq.within_radius ? `In ${radiusKm}km` : 'Outside'}</span>
            <span class="badge badge-cap">✓ Cap ${inr(eq.min_allowed_rate)}–${inr(eq.max_allowed_rate)}</span>
          </div>
          <div class="price-ribbon"><strong>${inr(eq.daily_rate)}</strong> <span>/ day</span></div>
        </div>
        <div class="eq-body">
          <h3>${eq.name}</h3>
          <p class="eq-desc">${eq.description}</p>
          <div class="spec-grid">
            <div><small>Horsepower</small><strong>⚡ ${eq.horsepower} HP</strong></div>
            <div><small>Age & Condition</small><strong>${eq.age_years} yrs • ${eq.condition_status}</strong></div>
            <div><small>Fuel / Drive Tier</small><strong>${eq.fuel_tier}</strong></div>
            <div><small>Category</small><strong>${formatCategory(eq.category)}</strong></div>
          </div>
          <div class="resale-bar"><span>🛡️ Damage Liability (Resale Value)</span><strong>${inr(eq.resale_value)}</strong></div>
          <div class="contact-box">
            <div class="contact-row"><span>📍 <strong>${eq.location_name}</strong></span><span class="coords">${eq.latitude.toFixed(4)}°N, ${eq.longitude.toFixed(4)}°E</span></div>
            <div class="contact-row"><span>👨‍🌾 Owner: <strong>${eq.owner_name}</strong></span><a class="call-pill" href="tel:${eq.contact_number}">📞 ${eq.contact_number}</a></div>
          </div>
          <button class="btn btn-primary btn-block" onclick="openBooking(${eq.id})" style="margin-top:auto;">🤝 Reserve with Resale Damage Pact</button>
        </div>
      </article>`).join('')
    : `<div class="card" style="grid-column:1/-1;text-align:center;"><h3>No machinery found within ${radiusKm} km</h3><p class="sub">Try increasing the GPS radius slider or clearing your search filter.</p></div>`;
}

function detectGPS() {
  if (!navigator.geolocation) return toast('Geolocation not supported.', true);
  toast('Acquiring live GPS satellite lock...');
  navigator.geolocation.getCurrentPosition(
    (p) => {
      center = { lat: Number(p.coords.latitude.toFixed(4)), lng: Number(p.coords.longitude.toFixed(4)) };
      $('latInput').value = center.lat; $('lngInput').value = center.lng;
      loadEquipment(); toast(`GPS locked to ${center.lat}, ${center.lng}!`);
    },
    (err) => toast('GPS unavailable: ' + err.message, true)
  );
}

function renderAuth() {
  $('authSlot').innerHTML = currentUser
    ? `<div class="user-pill"><span>👨‍🌾 <strong>${currentUser.full_name}</strong></span><button class="btn btn-outline btn-xs" onclick="logout()">Logout</button></div>`
    : `<button class="btn btn-gold btn-sm" onclick="openModal('authModal')">Sign In / Join</button>`;
}

function logout() { token = ''; currentUser = null; localStorage.clear(); renderAuth(); loadBookings(); toast('Signed out cleanly.'); }

function openBooking(id) {
  if (!currentUser) { toast('Sign in first (1-Click Demo available) to reserve machinery.', true); return openModal('authModal'); }
  const eq = cachedEquipment.find((e) => e.id === id); if (!eq) return;
  activeBookingEq = eq;
  $('bEqId').value = eq.id;
  $('bTitle').textContent = eq.name;
  $('bMeta').textContent = `${eq.horsepower} HP • ${eq.age_years} yrs • ${inr(eq.daily_rate)}/day • ${eq.location_name} (${eq.distance_km} km)`;
  $('bResaleText').textContent = `Resale Liability: ${inr(eq.resale_value)}`;
  $('bDate').value = new Date().toISOString().slice(0, 10);
  $('bDays').value = 1;
  $('bTotalPreview').textContent = inr(eq.daily_rate);
  $('bSig').value = currentUser.full_name;
  $('bAccept').checked = false;
  openModal('bookModal');
}

async function loadBookings() {
  if (!currentUser) { $('bookingsList').innerHTML = '<p class="sub" style="margin:0;">Sign in to view your bookings and signed Resale Damage Pacts.</p>'; return; }
  const { bookings } = await api('/api/bookings');
  $('bookingsList').innerHTML = bookings.length
    ? `<div class="booking-grid">${bookings.map((b) => `
        <div class="booking-card">
          <div class="booking-top"><h4>${b.equipment_name}</h4><span class="badge badge-in">${b.status.toUpperCase()}</span></div>
          <span class="sub" style="margin:0;">Code: <strong>${b.booking_code}</strong> • Start: ${b.start_date} (${b.days} day${b.days > 1 ? 's' : ''})</span>
          <div class="spec-grid">
            <div><small>Renter</small><strong>${b.renter_name}</strong></div>
            <div><small>Total Rent</small><strong>${inr(b.total_rent)}</strong></div>
            <div><small>Resale Damage Cap</small><strong style="color:#9c2f1a;">${inr(b.resale_liability)}</strong></div>
            <div><small>Owner Contact</small><strong>📞 ${b.contact_number}</strong></div>
          </div>
          <div class="pact-signed">🛡️ Resale Damage Pact signed by <strong>${b.damage_signature}</strong></div>
        </div>`).join('')}</div>`
    : '<p class="sub" style="margin:0;">No bookings yet. Reserve a tractor from the fleet above!</p>';
}

$('heroDetectGpsBtn').onclick = detectGPS;
$('liveGpsBtn2').onclick = detectGPS;
$('applyGpsBtn').onclick = () => { center = { lat: Number($('latInput').value), lng: Number($('lngInput').value) }; loadEquipment(); toast(`Farm GPS pinned to ${center.lat}, ${center.lng}`); };
$('radiusSlider').oninput = (e) => { radiusKm = Number(e.target.value); $('radiusLabel').textContent = `${radiusKm} km`; loadEquipment(); };
$('showOutsideChk').onchange = loadEquipment;
$('searchInput').oninput = (e) => { searchTerm = e.target.value.trim().toLowerCase(); loadEquipment(); };

$('categoryPills').querySelectorAll('.chip').forEach((chip) => {
  chip.onclick = () => {
    $('categoryPills').querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active'); selectedCat = chip.dataset.cat; loadEquipment();
  };
});

['fCategory', 'fAge', 'fCondition', 'fHp', 'fRate'].forEach((id) => $(id).addEventListener('input', updateCapBanner));
$('autoResaleBtn').onclick = () => {
  const { resale } = calcCap($('fCategory').value, $('fAge').value, $('fCondition').value, $('fHp').value);
  $('fResale').value = resale; toast(`Suggested fair resale value set to ${inr(resale)}`);
};
$('bDays').oninput = () => { if (activeBookingEq) $('bTotalPreview').textContent = inr(activeBookingEq.daily_rate * Math.max(1, Number($('bDays').value) || 1)); };

$('tabLogin').onclick = () => { $('tabLogin').classList.add('active'); $('tabRegister').classList.remove('active'); $('loginForm').classList.remove('hidden'); $('registerForm').classList.add('hidden'); };
$('tabRegister').onclick = () => { $('tabRegister').classList.add('active'); $('tabLogin').classList.remove('active'); $('registerForm').classList.remove('hidden'); $('loginForm').classList.add('hidden'); };

async function doLogin(phone, password) {
  try {
    const res = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ phone, password }) });
    token = res.token; currentUser = res.user;
    localStorage.setItem('agrishare_token', token); localStorage.setItem('agrishare_user', JSON.stringify(currentUser));
    closeModal('authModal'); renderAuth(); loadBookings(); toast(`Welcome back, ${currentUser.full_name}!`);
  } catch (e) { toast(e.message, true); }
}

$('loginForm').onsubmit = (e) => { e.preventDefault(); doLogin($('lPhone').value, $('lPass').value); };
$('demoLoginBtn').onclick = () => doLogin('9815422190', 'farmer123');
$('registerForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    const res = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ full_name: $('rName').value, phone: $('rPhone').value, village: $('rVillage').value, password: $('rPass').value }) });
    token = res.token; currentUser = res.user;
    localStorage.setItem('agrishare_token', token); localStorage.setItem('agrishare_user', JSON.stringify(currentUser));
    closeModal('authModal'); renderAuth(); loadBookings(); toast(`Account created for ${currentUser.full_name}!`);
  } catch (err) { toast(err.message, true); }
};

$('addEqForm').onsubmit = async (e) => {
  e.preventDefault();
  if (!currentUser) { toast('Sign in first to list your farm equipment.', true); return openModal('authModal'); }
  try {
    await api('/api/equipment', {
      method: 'POST',
      body: JSON.stringify({
        name: $('fName').value, category: $('fCategory').value, horsepower: $('fHp').value,
        age_years: $('fAge').value, condition_status: $('fCondition').value, fuel_tier: $('fFuel').value,
        daily_rate: $('fRate').value, resale_value: $('fResale').value, contact_number: $('fContact').value,
        location_name: $('fLocation').value, latitude: $('fLat').value, longitude: $('fLng').value, description: $('fDesc').value
      })
    });
    toast('🚜 Equipment approved & published to AgriShare!');
    $('fName').value = ''; $('fDesc').value = ''; loadEquipment();
  } catch (err) { toast(err.message, true); }
};

$('bookForm').onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api('/api/bookings', {
      method: 'POST',
      body: JSON.stringify({
        equipment_id: $('bEqId').value, start_date: $('bDate').value, days: $('bDays').value,
        damage_pact_accepted: $('bAccept').checked, damage_signature: $('bSig').value
      })
    });
    closeModal('bookModal'); toast('✓ Booking confirmed & Resale Damage Pact saved!'); loadBookings();
  } catch (err) { toast(err.message, true); }
};

renderAuth(); updateCapBanner(); loadEquipment(); loadBookings(); animateRadar();
