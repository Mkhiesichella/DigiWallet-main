-- DigiWallet PostgreSQL Schema
-- Migrated from MySQL

BEGIN;

-- --------------------------------------------------------
-- Extensions
-- --------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto"; -- for gen_random_uuid() if needed

-- --------------------------------------------------------
-- Table: categories
-- --------------------------------------------------------
CREATE TABLE categories (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    parent_id   INT DEFAULT NULL,
    description TEXT,
    is_active   BOOLEAN DEFAULT TRUE,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- --------------------------------------------------------
-- Table: logs
-- --------------------------------------------------------
CREATE TABLE logs (
    id                SERIAL PRIMARY KEY,
    created_at        TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    operation_type    VARCHAR(10) NOT NULL,
    http_status_code  INT NOT NULL,
    response          TEXT,
    endpoint          VARCHAR(255) NOT NULL
);

-- --------------------------------------------------------
-- Table: users
-- --------------------------------------------------------
CREATE TABLE users (
    id           SERIAL PRIMARY KEY,
    name         VARCHAR(100) NOT NULL,
    email        VARCHAR(100) NOT NULL,
    phone_number VARCHAR(15) DEFAULT NULL,
    balance      DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    role         VARCHAR(10) NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
    password     VARCHAR(255) NOT NULL DEFAULT '',
    created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT users_email_unique UNIQUE (email)
);

-- --------------------------------------------------------
-- Table: products
-- --------------------------------------------------------
CREATE TABLE products (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    category_id INT DEFAULT NULL,
    type        VARCHAR(20) NOT NULL CHECK (type IN ('pulsa','data','pln','pdam','internet','game','ewallet')),
    price       DECIMAL(15,2) NOT NULL,
    description TEXT,
    is_active   BOOLEAN DEFAULT TRUE,
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT products_name_unique UNIQUE (name)
);

-- --------------------------------------------------------
-- Table: transactions
-- --------------------------------------------------------
CREATE TABLE transactions (
    id               SERIAL PRIMARY KEY,
    user_id          INT NOT NULL,
    product_id       INT NOT NULL,
    customer_number  VARCHAR(50) NOT NULL,
    amount           DECIMAL(15,2) NOT NULL,
    status           VARCHAR(10) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SUCCESS','FAILED','REFUNDED')),
    reference_number VARCHAR(50) NOT NULL,
    notes            TEXT,
    created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT transactions_reference_unique UNIQUE (reference_number)
);

-- --------------------------------------------------------
-- Table: sessions
-- --------------------------------------------------------
CREATE TABLE sessions (
    session_id CHAR(36) PRIMARY KEY,
    user_id    INT NOT NULL,
    token      VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    expired_at TIMESTAMP NOT NULL
);

-- --------------------------------------------------------
-- Table: rawtext
-- --------------------------------------------------------
CREATE TABLE rawtext (
    id               SERIAL PRIMARY KEY,
    transaction_id   INT NOT NULL,
    user_id          INT NOT NULL,
    product_id       INT NOT NULL,
    product_name     VARCHAR(100) NOT NULL,
    product_type     VARCHAR(50) NOT NULL,
    customer_number  VARCHAR(50) NOT NULL,
    subtotal         DECIMAL(15,2) NOT NULL,
    tax_amount       DECIMAL(15,2) NOT NULL,
    total_amount     DECIMAL(15,2) NOT NULL,
    reference_number VARCHAR(50) NOT NULL,
    status           VARCHAR(50) DEFAULT 'PENDING',
    receipt_text     TEXT NOT NULL,
    receipt_blob     BYTEA NOT NULL,
    created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT rawtext_transaction_unique UNIQUE (transaction_id)
);

-- --------------------------------------------------------
-- Foreign Keys
-- --------------------------------------------------------
ALTER TABLE categories
    ADD CONSTRAINT fk_categories_parent
        FOREIGN KEY (parent_id) REFERENCES categories(id) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE products
    ADD CONSTRAINT fk_products_category
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL;

ALTER TABLE transactions
    ADD CONSTRAINT fk_transactions_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    ADD CONSTRAINT fk_transactions_product
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;

ALTER TABLE sessions
    ADD CONSTRAINT fk_sessions_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

ALTER TABLE rawtext
    ADD CONSTRAINT fk_rawtext_transaction
        FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    ADD CONSTRAINT fk_rawtext_user
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
    ADD CONSTRAINT fk_rawtext_product
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT;

-- --------------------------------------------------------
-- Indexes
-- --------------------------------------------------------
CREATE INDEX idx_categories_parent ON categories(parent_id);
CREATE INDEX idx_categories_active ON categories(is_active);

CREATE INDEX idx_logs_created_at  ON logs(created_at);
CREATE INDEX idx_logs_operation   ON logs(operation_type);
CREATE INDEX idx_logs_status      ON logs(http_status_code);
CREATE INDEX idx_logs_endpoint    ON logs(endpoint);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_phone ON users(phone_number);

CREATE INDEX idx_products_category ON products(category_id);
CREATE INDEX idx_products_type     ON products(type);
CREATE INDEX idx_products_active   ON products(is_active);
CREATE INDEX idx_products_price    ON products(price);
CREATE INDEX idx_products_created  ON products(created_at);
-- Full-text search equivalent
CREATE INDEX idx_products_search ON products USING gin(to_tsvector('simple', name || ' ' || COALESCE(description, '')));

CREATE INDEX idx_transactions_user      ON transactions(user_id);
CREATE INDEX idx_transactions_product   ON transactions(product_id);
CREATE INDEX idx_transactions_status    ON transactions(status);
CREATE INDEX idx_transactions_created   ON transactions(created_at);
CREATE INDEX idx_transactions_reference ON transactions(reference_number);

CREATE INDEX idx_sessions_user    ON sessions(user_id);
CREATE INDEX idx_sessions_expired ON sessions(expired_at);

CREATE INDEX idx_rawtext_transaction ON rawtext(transaction_id);
CREATE INDEX idx_rawtext_user        ON rawtext(user_id);
CREATE INDEX idx_rawtext_reference   ON rawtext(reference_number);
CREATE INDEX idx_rawtext_status      ON rawtext(status);
CREATE INDEX idx_rawtext_created     ON rawtext(created_at);

-- --------------------------------------------------------
-- Auto-update updated_at trigger function
-- --------------------------------------------------------
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_categories_updated_at   BEFORE UPDATE ON categories   FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_users_updated_at        BEFORE UPDATE ON users        FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_products_updated_at     BEFORE UPDATE ON products     FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_transactions_updated_at BEFORE UPDATE ON transactions  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER trg_rawtext_updated_at      BEFORE UPDATE ON rawtext      FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- --------------------------------------------------------
-- Views
-- --------------------------------------------------------
CREATE OR REPLACE VIEW v_category_hierarchy AS
    SELECT c.id, c.name, c.parent_id, p.name AS parent_name,
           c.description, c.is_active, c.created_at
    FROM categories c
    LEFT JOIN categories p ON c.parent_id = p.id;

CREATE OR REPLACE VIEW v_product_revenue_summary AS
    SELECT p.id AS product_id, p.name AS product_name, p.type AS product_type,
           c.name AS category_name, p.price, p.is_active,
           COUNT(t.id) AS total_sold,
           COALESCE(SUM(CASE WHEN t.status = 'SUCCESS' THEN t.amount ELSE 0 END), 0) AS total_revenue
    FROM products p
    LEFT JOIN categories c ON p.category_id = c.id
    LEFT JOIN transactions t ON p.id = t.product_id
    GROUP BY p.id, p.name, p.type, c.name, p.price, p.is_active;

CREATE OR REPLACE VIEW v_user_transaction_summary AS
    SELECT u.id AS user_id, u.name AS user_name, u.email,
           u.balance AS current_balance,
           COUNT(t.id) AS total_transactions,
           SUM(CASE WHEN t.status = 'SUCCESS' THEN 1 ELSE 0 END) AS success_count,
           SUM(CASE WHEN t.status = 'FAILED'  THEN 1 ELSE 0 END) AS failed_count,
           COALESCE(SUM(CASE WHEN t.status = 'SUCCESS' THEN t.amount ELSE 0 END), 0) AS total_spent
    FROM users u
    LEFT JOIN transactions t ON u.id = t.user_id
    GROUP BY u.id, u.name, u.email, u.balance;

-- --------------------------------------------------------
-- Seed Data
-- --------------------------------------------------------
INSERT INTO categories (id, name, parent_id, description, is_active, created_at, updated_at) VALUES
(1,  'Top Up',     NULL, 'Layanan isi ulang pulsa dan paket', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(2,  'Tagihan',    NULL, 'Pembayaran tagihan bulanan', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(3,  'Hiburan',    NULL, 'Layanan hiburan dan entertainment', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(4,  'E-Wallet',   NULL, 'Top up dompet digital', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(5,  'Pulsa',      1, 'Isi ulang pulsa semua operator', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(6,  'Paket Data', 1, 'Paket internet semua operator', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(7,  'Pulsa',      5, 'Isi ulang pulsa semua operator', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(8,  'Paket Data', 5, 'Paket internet semua operator', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(9,  'Listrik PLN',2, 'Pembayaran dan token listrik PLN', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(10, 'PDAM',       2, 'Pembayaran tagihan air PDAM', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(11, 'Internet',   2, 'Pembayaran tagihan internet', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(12, 'Game Voucher',3,'Voucher game online', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(13, 'Streaming',  3, 'Layanan streaming video dan musik', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(14, 'GoPay',      4, 'Top up saldo GoPay', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(15, 'OVO',        4, 'Top up saldo OVO', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(16, 'DANA',       4, 'Top up saldo DANA', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(17, 'ShopeePay',  4, 'Top up saldo ShopeePay', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01');
SELECT setval('categories_id_seq', 18);

INSERT INTO users (id, name, email, phone_number, balance, role, password, created_at, updated_at) VALUES
(1, 'Puteri', 'p@g.com', '+62812345678', 50000.00, 'USER', '$2b$10$gwK0h2LMBWLQwXqBBOOpR.DZrlMbfm8Pa6gKfRTvHRS.QEcOtCtue', '2026-02-24 09:09:04', '2026-02-24 09:41:38');
SELECT setval('users_id_seq', 2);

INSERT INTO products (id, name, category_id, type, price, description, is_active, created_at, updated_at) VALUES
(1,  'Pulsa 10.000',              5,  'pulsa',    11000.00, 'Pulsa All Operator Rp 10.000',      TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(2,  'Pulsa 25.000',              5,  'pulsa',    26000.00, 'Pulsa All Operator Rp 25.000',      TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(3,  'Pulsa 50.000',              5,  'pulsa',    51000.00, 'Pulsa All Operator Rp 50.000',      TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(4,  'Pulsa 100.000',             5,  'pulsa',   101000.00, 'Pulsa All Operator Rp 100.000',     TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(5,  'Data 1GB 30 Hari',          6,  'data',     15000.00, 'Paket Data 1GB Masa Aktif 30 Hari', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(6,  'Data 3GB 30 Hari',          6,  'data',     35000.00, 'Paket Data 3GB Masa Aktif 30 Hari', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(7,  'Data 5GB 30 Hari',          6,  'data',     50000.00, 'Paket Data 5GB Masa Aktif 30 Hari', TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(8,  'Data 10GB 30 Hari',         6,  'data',     85000.00, 'Paket Data 10GB Masa Aktif 30 Hari',TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(9,  'Token PLN 20.000',          7,  'pln',      21500.00, 'Token Listrik PLN Rp 20.000',       TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(10, 'Token PLN 50.000',          7,  'pln',      51500.00, 'Token Listrik PLN Rp 50.000',       TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(11, 'Token PLN 100.000',         7,  'pln',     101500.00, 'Token Listrik PLN Rp 100.000',      TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(12, 'Token PLN 200.000',         7,  'pln',     201500.00, 'Token Listrik PLN Rp 200.000',      TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(13, 'PDAM Bayar Tagihan',        8,  'pdam',      2500.00, 'Biaya Admin Pembayaran PDAM',        TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(14, 'Internet Bayar Tagihan',    9,  'internet',  2500.00, 'Biaya Admin Pembayaran Internet',    TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(15, 'Mobile Legends 86 Diamonds',10, 'game',     22000.00, 'Voucher ML 86 Diamonds',            TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(16, 'Mobile Legends 172 Diamonds',10,'game',     44000.00, 'Voucher ML 172 Diamonds',           TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(17, 'Free Fire 100 Diamonds',    10, 'game',     15000.00, 'Voucher FF 100 Diamonds',           TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(18, 'GoPay 50.000',              12, 'ewallet',  51000.00, 'Top Up GoPay Rp 50.000',            TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(19, 'OVO 50.000',                13, 'ewallet',  51000.00, 'Top Up OVO Rp 50.000',              TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01'),
(20, 'DANA 50.000',               14, 'ewallet',  51000.00, 'Top Up DANA Rp 50.000',             TRUE, '2026-02-24 06:19:01', '2026-02-24 06:19:01');
SELECT setval('products_id_seq', 21);

INSERT INTO sessions (session_id, user_id, token, created_at, expired_at) VALUES
('3bb2cc42-5eed-4328-a98d-a3d7a83656d1', 1, 'fe9a267d5b5833b8ecf24beef79f9ff154c1095f56ea786bb6267162148c1728', '2026-02-24 09:23:26', '2026-03-03 09:23:26'),
('5b48059b-c826-408f-9a93-b7021d9860c6', 1, 'a76c1f62e3b1bb7b2873a3c4df9db49ff6a45b2e365d7245dec304240fe9ba33', '2026-02-24 09:11:20', '2026-03-03 09:11:20'),
('b96855f5-9a1f-433b-bdbe-b71106b28eb6', 1, 'bda8775f19d0f832f05d5179b9f2bbb87620a5aa73363c122f5e965b0927e0a7', '2026-02-24 09:42:03', '2026-03-03 09:42:03');

COMMIT;