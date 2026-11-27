PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  village TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS equipment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL CHECK(category IN ('tractor','harvester','rotavator','power_tiller','sprayer')),
  horsepower INTEGER NOT NULL,
  age_years INTEGER NOT NULL,
  condition_status TEXT NOT NULL,
  fuel_tier TEXT NOT NULL,
  daily_rate INTEGER NOT NULL,
  min_allowed_rate INTEGER NOT NULL,
  max_allowed_rate INTEGER NOT NULL,
  resale_value INTEGER NOT NULL,
  contact_number TEXT NOT NULL,
  location_name TEXT NOT NULL,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  description TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_code TEXT NOT NULL UNIQUE,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  renter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  renter_name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  days INTEGER NOT NULL,
  total_rent INTEGER NOT NULL,
  resale_liability INTEGER NOT NULL,
  damage_pact_accepted INTEGER NOT NULL CHECK(damage_pact_accepted = 1),
  damage_signature TEXT NOT NULL,
  status TEXT DEFAULT 'confirmed',
  created_at TEXT DEFAULT (datetime('now'))
);

-- Demo Farmer Account -> Phone: 9815422190 | Password: farmer123
INSERT OR IGNORE INTO users (id, full_name, phone, password_hash, village, latitude, longitude) VALUES
(1, 'Gurpreet Singh Gill', '9815422190', 'agrishare2026:336755f5339d71a1b128e7541b6743ff1e62832885fd36d999275d512f91fe8b', 'Village Gill, Ludhiana', 30.9010, 75.8573),
(2, 'Harjinder Kaur Brar', '9876144318', 'agrishare2026:336755f5339d71a1b128e7541b6743ff1e62832885fd36d999275d512f91fe8b', 'Sahnewal, Ludhiana', 30.8690, 75.8980),
(3, 'Balwinder Singh Sandhu', '9417260845', 'agrishare2026:336755f5339d71a1b128e7541b6743ff1e62832885fd36d999275d512f91fe8b', 'Koom Kalan, Ludhiana', 30.9550, 75.9150);

-- 4 Machines INSIDE 15 km of Ludhiana Hub (30.9010, 75.8573) + 1 OUTSIDE 15 km (~19.8 km)
INSERT OR IGNORE INTO equipment (
  id, owner_id, name, category, horsepower, age_years, condition_status, fuel_tier,
  daily_rate, min_allowed_rate, max_allowed_rate, resale_value, contact_number, location_name, latitude, longitude, description
) VALUES
(1, 1, 'Mahindra 575 DI (10-Yr Classic)', 'tractor', 45, 10, 'Fully Functional', 'Diesel • 4.1 L/hr',
 1250, 500, 2000, 320000, '+91 98154 22190', 'Village Gill, Ludhiana, Punjab', 30.9225, 75.8390,
 '10-year-old fully functional 45 HP diesel tractor with smooth hydraulics & PTO. Strictly priced within Rs. 500-2,000/day cap.'),
(2, 2, 'John Deere 5310 4WD Turbo', 'tractor', 55, 3, 'Excellent', 'Diesel Turbo • 4.8 L/hr',
 2400, 1800, 3600, 780000, '+91 98761 44318', 'Sahnewal Khurd, Ludhiana, Punjab', 30.8690, 75.8980,
 'Modern 55 HP 4WD tractor ideal for deep plowing, laser leveling, and heavy rotary tilling.'),
(3, 3, 'Kartar 4000 Combine Harvester', 'harvester', 101, 6, 'Fully Functional', 'Diesel Heavy • 9.5 L/hr',
 4800, 3200, 6500, 1450000, '+91 94172 60845', 'Koom Kalan, Ludhiana, Punjab', 30.9550, 75.9150,
 '14-ft multi-crop combine harvester tuned for wheat and paddy peak harvest windows.'),
(4, 1, 'Shaktiman 7-Ft Heavy Rotavator', 'rotavator', 45, 5, 'Good', 'PTO 540 RPM • Zero Fuel',
 850, 500, 1150, 92000, '+91 98154 22190', 'Mullanpur Dakha, Ludhiana, Punjab', 30.8420, 75.7920,
 '48-blade boron steel rotary tiller for single-pass seedbed preparation.'),
(5, 2, 'New Holland 3630 TX (Outside 15km)', 'tractor', 55, 2, 'Excellent', 'Diesel • 4.6 L/hr',
 2850, 1800, 3600, 840000, '+91 98761 44318', 'Doraha Mandi, Ludhiana (19.8 km)', 30.7420, 75.9510,
 'Stationed ~19.8 km away to demonstrate live 15 km GPS geofence filtering.');