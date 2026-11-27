const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const PORT = Number(process.env.PORT) || 3000;
const SECRET = process.env.TOKEN_SECRET || 'agrishare-secret-2026';
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

// 1. Initialize SQLite SQL Database (supports Node 22+ built-in OR better-sqlite3 on Node 18/20/22/24)
function openSqliteDatabase(filePath) {
  try {
    const { DatabaseSync } = require('node:sqlite');
    return new DatabaseSync(filePath);
  } catch {
    try {
      const Database = require('better-sqlite3');
      return new Database(filePath);
    } catch {
      console.error('\n❌ SQLite driver not installed for Node ' + process.version);
      console.error('👉 Run these two commands in your terminal:');
      console.error('   npm install');
      console.error('   npm start\n');
      process.exit(1);
    }
  }
}

const db = openSqliteDatabase(path.join(DATA_DIR, 'agrishare.db'));
db.exec(fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8'));

// Optional NoSQL MongoDB Sync (run `npm install mongodb` and set MONGODB_URI to activate)
let mongoDb = null;
async function initMongo() {
  if (!process.env.MONGODB_URI) return;
  try {
    const { MongoClient } = require('mongodb');
    const client = new MongoClient(process.env.MONGODB_URI);
    await client.connect();
    mongoDb = client.db('agrishare');
    await mongoDb.collection('equipment').createIndex({ geoLocation: '2dsphere' });
    console.log('[NoSQL] Connected to MongoDB Atlas with 2dsphere GPS index');
  } catch (err) {
    console.log('[SQL Mode] MongoDB skipped:', err.message);
  }
}

// 2. Age & Condition Fair-Rate Limit Engine
// Example: 10-year-old Fully Functional Tractor => Rs. 500 - Rs. 2,000 / day
const RATE_BANDS = {
  tractor: [
    { maxAge: 3, min: 1800, max: 3600 },
    { maxAge: 7, min: 1000, max: 2600 },
    { maxAge: 12, min: 500, max: 2000 },
    { maxAge: 99, min: 400, max: 1400 }
  ],
  harvester: [
    { maxAge: 3, min: 4500, max: 8500 },
    { maxAge: 7, min: 3200, max: 6500 },
    { maxAge: 12, min: 2000, max: 4800 },
    { maxAge: 99, min: 1500, max: 3500 }
  ],
  rotavator: [
    { maxAge: 3, min: 700, max: 1600 },
    { maxAge: 7, min: 500, max: 1200 },
    { maxAge: 12, min: 350, max: 950 },
    { maxAge: 99, min: 250, max: 700 }
  ],
  power_tiller: [
    { maxAge: 3, min: 600, max: 1400 },
    { maxAge: 7, min: 450, max: 1100 },
    { maxAge: 12, min: 300, max: 850 },
    { maxAge: 99, min: 250, max: 650 }
  ],
  sprayer: [
    { maxAge: 3, min: 450, max: 1100 },
    { maxAge: 7, min: 350, max: 850 },
    { maxAge: 12, min: 250, max: 650 },
    { maxAge: 99, min: 200, max: 500 }
  ]
};

function getRateLimits(category, ageYears, condition = 'Fully Functional') {
  const list = RATE_BANDS[category] || RATE_BANDS.tractor;
  const age = Math.max(0, Number(ageYears) || 0);
  const band = list.find((b) => age <= b.maxAge) || list[list.length - 1];
  const mod = condition === 'Fair / Minor Wear' ? 0.85 : condition === 'Good' ? 0.95 : 1.0;
  const max = Math.max(band.min + 100, Math.round((band.max * mod) / 50) * 50);
  return { min: band.min, max };
}

// 3. Haversine Formula for 15 km GPS Radius Filtering
function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

function bearingDeg(lat1, lon1, lat2, lon2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360);
}

// 4. Auth Helpers (Salted SHA-256 + HMAC Token)
function hashPass(pw) {
  const salt = crypto.randomBytes(8).toString('hex');
  return `${salt}:${crypto.createHash('sha256').update(`${salt}:${pw}`).digest('hex')}`;
}
function checkPass(pw, stored) {
  const [salt, hex] = String(stored || '').split(':');
  if (!salt || !hex) return false;
  const test = crypto.createHash('sha256').update(`${salt}:${pw}`).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(test), Buffer.from(hex));
}
function signToken(userId) {
  const data = Buffer.from(JSON.stringify({ userId })).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}
function getAuthUser(req) {
  const tok = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const [data, sig] = tok.split('.');
  if (!data || !sig) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
  if (sig !== expected) return null;
  const { userId } = JSON.parse(Buffer.from(data, 'base64url').toString());
  return db.prepare('SELECT id, full_name, phone, village, latitude, longitude FROM users WHERE id = ?').get(userId);
}

const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
};
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('Invalid JSON')); }
    });
  });

const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript' };

// 5. HTTP Request Router
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const { pathname, searchParams } = url;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': '*'
    });
    return res.end();
  }

  try {
    // AUTH: REGISTER
    if (req.method === 'POST' && pathname === '/api/auth/register') {
      const b = await readBody(req);
      if (!b.full_name || !b.phone || !b.password) return send(res, 400, { error: 'All fields required' });
      const exists = db.prepare('SELECT id FROM users WHERE phone = ?').get(b.phone.trim());
      if (exists) return send(res, 409, { error: 'Phone already registered. Please sign in.' });
      const info = db
        .prepare('INSERT INTO users (full_name, phone, password_hash, village, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?)')
        .run(
          b.full_name.trim(),
          b.phone.trim(),
          hashPass(b.password),
          b.village || 'Village Gill',
          Number(b.latitude) || 30.901,
          Number(b.longitude) || 75.8573
        );
      const user = db.prepare('SELECT id, full_name, phone, village FROM users WHERE id = ?').get(info.lastInsertRowid);
      return send(res, 201, { user, token: signToken(user.id) });
    }

    // AUTH: LOGIN
    if (req.method === 'POST' && pathname === '/api/auth/login') {
      const b = await readBody(req);
      const row = db.prepare('SELECT * FROM users WHERE phone = ?').get(String(b.phone || '').trim());
      if (!row || !checkPass(b.password || '', row.password_hash)) {
        return send(res, 401, { error: 'Invalid phone or password' });
      }
      const { password_hash, ...user } = row;
      return send(res, 200, { user, token: signToken(user.id) });
    }

    // EQUIPMENT: 15 KM GPS SEARCH
    if (req.method === 'GET' && pathname === '/api/equipment') {
      const lat = Number(searchParams.get('lat')) || 30.901;
      const lng = Number(searchParams.get('lng')) || 75.8573;
      const radius = Number(searchParams.get('radius')) || 15;
      const cat = searchParams.get('category') || 'all';
      const rows = db
        .prepare('SELECT e.*, u.full_name AS owner_name FROM equipment e JOIN users u ON u.id = e.owner_id')
        .all()
        .map((e) => {
          const distance_km = haversineKm(lat, lng, e.latitude, e.longitude);
          return {
            ...e,
            distance_km,
            bearing_deg: bearingDeg(lat, lng, e.latitude, e.longitude),
            within_radius: distance_km <= radius
          };
        })
        .filter((e) => cat === 'all' || e.category === cat)
        .sort((a, b) => a.distance_km - b.distance_km);

      return send(res, 200, {
        radiusKm: radius,
        withinRadiusCount: rows.filter((r) => r.within_radius).length,
        equipment: rows
      });
    }

    // EQUIPMENT: ADD NEW LISTING (ENFORCES FAIR RATE CAP!)
    if (req.method === 'POST' && pathname === '/api/equipment') {
      const user = getAuthUser(req);
      if (!user) return send(res, 401, { error: 'Please sign in first to list equipment.' });
      const b = await readBody(req);
      const limits = getRateLimits(b.category, b.age_years, b.condition_status);
      const rate = Number(b.daily_rate);
      if (rate < limits.min || rate > limits.max) {
        return send(res, 400, {
          error: `Rate Limit Violation: A ${b.age_years}-yr ${b.condition_status} ${b.category} must be priced between Rs. ${limits.min} and Rs. ${limits.max}/day.`
        });
      }
      const info = db
        .prepare(`INSERT INTO equipment (
          owner_id, name, category, horsepower, age_years, condition_status, fuel_tier,
          daily_rate, min_allowed_rate, max_allowed_rate, resale_value, contact_number, location_name, latitude, longitude, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          user.id,
          b.name,
          b.category,
          Number(b.horsepower),
          Number(b.age_years),
          b.condition_status,
          b.fuel_tier || 'Diesel • Eco',
          rate,
          limits.min,
          limits.max,
          Number(b.resale_value),
          b.contact_number || user.phone,
          b.location_name,
          Number(b.latitude),
          Number(b.longitude),
          b.description || ''
        );
      const created = db.prepare('SELECT * FROM equipment WHERE id = ?').get(info.lastInsertRowid);
      if (mongoDb) {
        await mongoDb.collection('equipment').insertOne({
          ...created,
          geoLocation: { type: 'Point', coordinates: [created.longitude, created.latitude] }
        });
      }
      return send(res, 201, { equipment: created });
    }

    // BOOKINGS: LIST & CREATE (ENFORCES RESALE DAMAGE PACT!)
    if (req.method === 'GET' && pathname === '/api/bookings') {
      const user = getAuthUser(req);
      if (!user) return send(res, 401, { error: 'Sign in to view bookings.' });
      const bookings = db
        .prepare(`SELECT b.*, e.name AS equipment_name, e.contact_number, e.location_name
                  FROM bookings b JOIN equipment e ON e.id = b.equipment_id
                  WHERE b.renter_id = ? OR e.owner_id = ? ORDER BY b.id DESC`)
        .all(user.id, user.id);
      return send(res, 200, { bookings });
    }

    if (req.method === 'POST' && pathname === '/api/bookings') {
      const user = getAuthUser(req);
      if (!user) return send(res, 401, { error: 'Please sign in to book equipment.' });
      const b = await readBody(req);
      const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(Number(b.equipment_id));
      if (!eq) return send(res, 404, { error: 'Equipment not found' });
      if (!b.damage_pact_accepted || !String(b.damage_signature || '').trim()) {
        return send(res, 400, {
          error: `You must sign the Damage Liability Pact (Resale Value: Rs. ${eq.resale_value.toLocaleString('en-IN')}) to confirm booking.`
        });
      }
      const days = Math.max(1, Number(b.days) || 1);
      const code = `AGS-${Date.now().toString().slice(-5)}`;
      const info = db
        .prepare(`INSERT INTO bookings (
          booking_code, equipment_id, renter_id, renter_name, start_date, days,
          total_rent, resale_liability, damage_pact_accepted, damage_signature
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`)
        .run(
          code,
          eq.id,
          user.id,
          user.full_name,
          b.start_date,
          days,
          eq.daily_rate * days,
          eq.resale_value,
          b.damage_signature.trim()
        );
      return send(res, 201, { booking: db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid) });
    }

    // LIVE SQL vs NoSQL INSPECTOR (FOR COLLEGE VIVA)
    if (req.method === 'GET' && pathname === '/api/db') {
      const users = db.prepare('SELECT id, full_name, phone, village, latitude, longitude FROM users').all();
      const equipment = db
        .prepare('SELECT id, name, category, horsepower, age_years, daily_rate, min_allowed_rate, max_allowed_rate, resale_value, contact_number, location_name FROM equipment')
        .all();
      const bookings = db
        .prepare('SELECT booking_code, equipment_id, renter_name, days, total_rent, resale_liability, damage_signature, status FROM bookings')
        .all();
      const sample = equipment[0] || {};
      return send(res, 200, {
        engine: mongoDb ? 'SQLite SQL + MongoDB NoSQL' : 'SQLite 3 (Relational SQL)',
        users,
        equipment,
        bookings,
        nosqlPreview: {
          _id: `ObjectId("agrishare_eq_${sample.id || 1}")`,
          name: sample.name,
          fairRateCapINR: [sample.min_allowed_rate, sample.max_allowed_rate],
          resaleDamageLiabilityINR: sample.resale_value,
          geoLocation: { type: 'Point', coordinates: [75.839, 30.9225] }
        }
      });
    }

    // STATIC FILES
    const file = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'text/plain' });
      return fs.createReadStream(file).pipe(res);
    }
    res.writeHead(404);
    res.end('Not Found');
  } catch (err) {
    send(res, 500, { error: err.message });
  }
});

initMongo().then(() => {
  server.listen(PORT, '0.0.0.0', () => console.log(`🌾 AgriShare running at http://localhost:${PORT}`));
});