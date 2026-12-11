-- Sahayak AI - PostgreSQL schema (idempotent; safe to run on every boot)

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  mobile TEXT NOT NULL UNIQUE,
  name TEXT,
  email TEXT,
  password_hash TEXT,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash TEXT;

CREATE TABLE IF NOT EXISTS otp_codes (
  id SERIAL PRIMARY KEY,
  mobile TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_otp_mobile ON otp_codes (mobile, created_at DESC);

CREATE TABLE IF NOT EXISTS shops (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  owner_name TEXT,
  city TEXT,
  mobile TEXT,
  lead_time_days INTEGER NOT NULL DEFAULT 2,
  review_days INTEGER NOT NULL DEFAULT 3,
  safety_days INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE shops ADD COLUMN IF NOT EXISTS lead_time_days INTEGER NOT NULL DEFAULT 2;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS review_days INTEGER NOT NULL DEFAULT 3;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS safety_days INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS shop_members (
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (shop_id, user_id)
);

CREATE TABLE IF NOT EXISTS distributors (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  delivery_days INTEGER NOT NULL DEFAULT 2 CHECK (delivery_days BETWEEN 0 AND 60),
  delivery_weekdays TEXT NOT NULL DEFAULT '',
  min_order_value NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (min_order_value >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_distributors_shop ON distributors (shop_id);

CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  image_url TEXT,
  sku TEXT,
  current_stock INTEGER NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 5 CHECK (min_stock >= 0),
  max_stock INTEGER NOT NULL DEFAULT 30 CHECK (max_stock >= 0),
  purchase_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  selling_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  distributor_id INTEGER REFERENCES distributors(id) ON DELETE SET NULL,
  pack_size INTEGER NOT NULL DEFAULT 1 CHECK (pack_size >= 1),
  scheme_buy_qty INTEGER NOT NULL DEFAULT 0 CHECK (scheme_buy_qty >= 0),
  scheme_free_qty INTEGER NOT NULL DEFAULT 0 CHECK (scheme_free_qty >= 0),
  scheme_label TEXT,
  shelf_depth INTEGER NOT NULL DEFAULT 6 CHECK (shelf_depth BETWEEN 1 AND 20),
  shelf_columns INTEGER NOT NULL DEFAULT 2 CHECK (shelf_columns BETWEEN 1 AND 12),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS scheme_buy_qty INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS scheme_free_qty INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN IF NOT EXISTS scheme_label TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS shelf_depth INTEGER NOT NULL DEFAULT 6;
ALTER TABLE products ADD COLUMN IF NOT EXISTS shelf_columns INTEGER NOT NULL DEFAULT 2;
CREATE INDEX IF NOT EXISTS idx_products_shop ON products (shop_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_products_sku ON products (shop_id, sku)
  WHERE sku IS NOT NULL AND sku <> '';

CREATE TABLE IF NOT EXISTS stock_movements (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('initial', 'scan', 'manual', 'delivery', 'correction')),
  previous_stock INTEGER NOT NULL,
  new_stock INTEGER NOT NULL,
  delta INTEGER NOT NULL,
  source_ref TEXT,
  note TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS flagged BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_movements_product ON stock_movements (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_movements_shop ON stock_movements (shop_id, created_at DESC);

CREATE TABLE IF NOT EXISTS scans (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'review', 'confirmed', 'failed')),
  mode TEXT,
  model TEXT,
  stitch BOOLEAN NOT NULL DEFAULT false,
  stitched BOOLEAN NOT NULL DEFAULT false,
  image_paths JSONB NOT NULL DEFAULT '[]',
  analysis_paths JSONB NOT NULL DEFAULT '[]',
  quality JSONB NOT NULL DEFAULT '[]',
  empty_spaces JSONB NOT NULL DEFAULT '[]',
  notes JSONB NOT NULL DEFAULT '[]',
  error TEXT,
  client_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  confirmed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_scans_shop ON scans (shop_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_scans_client_ref ON scans (shop_id, client_ref)
  WHERE client_ref IS NOT NULL;

CREATE TABLE IF NOT EXISTS scan_items (
  id SERIAL PRIMARY KEY,
  scan_id INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  category TEXT,
  detected_count INTEGER NOT NULL DEFAULT 0 CHECK (detected_count >= 0),
  corrected_count INTEGER CHECK (corrected_count >= 0),
  confidence REAL NOT NULL DEFAULT 0,
  boxes JSONB NOT NULL DEFAULT '[]',
  image_index INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'ai',
  ocr_text TEXT,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  match_score REAL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
  previous_stock INTEGER,
  estimated_depth INTEGER NOT NULL DEFAULT 1
);
ALTER TABLE scan_items ADD COLUMN IF NOT EXISTS estimated_depth INTEGER NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS idx_scan_items_scan ON scan_items (scan_id);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  distributor_id INTEGER REFERENCES distributors(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'sent', 'confirmed', 'delivered', 'cancelled')),
  message TEXT,
  notes TEXT,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_orders_shop ON orders (shop_id, created_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT 'pack',
  unit_price NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  explanation TEXT,
  apply_scheme BOOLEAN NOT NULL DEFAULT true,
  free_qty INTEGER NOT NULL DEFAULT 0,
  scheme_label TEXT,
  godown_override BOOLEAN NOT NULL DEFAULT false
);
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS unit TEXT NOT NULL DEFAULT 'pack';
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS apply_scheme BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS free_qty INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS scheme_label TEXT;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS godown_override BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);

CREATE TABLE IF NOT EXISTS activity_logs (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER REFERENCES shops(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id INTEGER,
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_shop ON activity_logs (shop_id, created_at DESC);
