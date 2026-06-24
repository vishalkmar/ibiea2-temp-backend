-- IBIEA 2026 — MySQL schema (raw SQL, no ORM per WRD §16.3)
-- Normalized relational model. Indexes on high-traffic lookup fields
-- (stall status, registration id, email). Run via `npm run migrate`.

SET FOREIGN_KEY_CHECKS = 0;

-- ============ USERS & AUTH ============
CREATE TABLE IF NOT EXISTS users (
  id            BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  name          VARCHAR(150) NOT NULL,
  email         VARCHAR(190) NOT NULL UNIQUE,
  phone         VARCHAR(40),
  password_hash VARCHAR(255),
  role          ENUM('visitor','delegate','exhibitor','sponsor','jury',
                      'super_admin','ops_admin','finance_admin') NOT NULL DEFAULT 'visitor',
  company       VARCHAR(190),
  status        ENUM('active','suspended') NOT NULL DEFAULT 'active',
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_users_email (email),
  INDEX idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS otps (
  id         BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  identifier VARCHAR(190) NOT NULL,          -- email or phone
  code       VARCHAR(10) NOT NULL,
  purpose    ENUM('signup','login','reset','verify') NOT NULL DEFAULT 'login',
  expires_at DATETIME NOT NULL,
  consumed   TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_otps_identifier (identifier)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ THEME / CMS (two-layer content model, WRD §2.2) ============
CREATE TABLE IF NOT EXISTS site_settings (
  `key`      VARCHAR(100) PRIMARY KEY,
  `value`    JSON,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ INDUSTRY SEGMENTS ============
CREATE TABLE IF NOT EXISTS segments (
  id        VARCHAR(40) PRIMARY KEY,
  name      VARCHAR(120) NOT NULL,
  icon      VARCHAR(60),
  descr     TEXT,
  featured  TINYINT(1) NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ EXHIBITORS ============
CREATE TABLE IF NOT EXISTS exhibitor_packages (
  id         VARCHAR(40) PRIMARY KEY,
  name       VARCHAR(120) NOT NULL,
  features   JSON,
  popular    TINYINT(1) NOT NULL DEFAULT 0,
  themed     TINYINT(1) NOT NULL DEFAULT 0,
  -- pricing kept internal only, never exposed publicly (WRD policy)
  internal_price_note VARCHAR(255)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS stalls (
  id        VARCHAR(20) PRIMARY KEY,         -- e.g. 'S12'
  label     VARCHAR(60),
  dimensions VARCHAR(40),
  tier      VARCHAR(40),
  pos_x     INT, pos_y INT, width INT, height INT,
  proximity VARCHAR(120),
  status    ENUM('available','reserved','booked') NOT NULL DEFAULT 'available',
  hold_until DATETIME NULL,                  -- soft-hold expiry (15 min, WRD §10.3)
  INDEX idx_stalls_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS exhibitors (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED,
  company     VARCHAR(190) NOT NULL,
  segment_id  VARCHAR(40),
  description TEXT,
  logo_url    VARCHAR(255),
  email       VARCHAR(190),
  phone       VARCHAR(40),
  package_id  VARCHAR(40),
  stall_id    VARCHAR(20),
  pass_quota  INT NOT NULL DEFAULT 0,
  status      ENUM('enquiry','in_progress','unpaid','confirmed') NOT NULL DEFAULT 'enquiry',
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (segment_id) REFERENCES segments(id) ON DELETE SET NULL,
  FOREIGN KEY (package_id) REFERENCES exhibitor_packages(id) ON DELETE SET NULL,
  FOREIGN KEY (stall_id) REFERENCES stalls(id) ON DELETE SET NULL,
  INDEX idx_exhibitors_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Pass allocations assigned by exhibitors to their staff (within pass_quota)
CREATE TABLE IF NOT EXISTS passes (
  id           BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  exhibitor_id BIGINT UNSIGNED NOT NULL,
  name         VARCHAR(150) NOT NULL,
  email        VARCHAR(190),
  role         VARCHAR(120),
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (exhibitor_id) REFERENCES exhibitors(id) ON DELETE CASCADE,
  INDEX idx_passes_ex (exhibitor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Meeting requests (AI matchmaking / business meeting scheduler)
CREATE TABLE IF NOT EXISTS meetings (
  id                     BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  requester_exhibitor_id BIGINT UNSIGNED NOT NULL,
  target_company         VARCHAR(190) NOT NULL,
  day                    VARCHAR(40),
  slot                   VARCHAR(40),
  status                 ENUM('pending','confirmed','declined') NOT NULL DEFAULT 'pending',
  created_at             TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (requester_exhibitor_id) REFERENCES exhibitors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Exhibitor-uploaded compliance documents
CREATE TABLE IF NOT EXISTS documents (
  id            BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  exhibitor_id  BIGINT UNSIGNED NOT NULL,
  label         VARCHAR(190),
  filename      VARCHAR(255) NOT NULL,
  original_name VARCHAR(255),
  mime          VARCHAR(100),
  size_bytes    INT,
  uploaded_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (exhibitor_id) REFERENCES exhibitors(id) ON DELETE CASCADE,
  INDEX idx_docs_ex (exhibitor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Developer Projects Showcase (2026 theme add-on, WRD §10.0)
CREATE TABLE IF NOT EXISTS developer_projects (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  exhibitor_id BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(190) NOT NULL,
  location    VARCHAR(120),
  proj_type   ENUM('Residential','Commercial','Mixed-Use','Hospitality') NOT NULL DEFAULT 'Residential',
  launch_status ENUM('Upcoming','Under Construction','Ready') NOT NULL DEFAULT 'Upcoming',
  description TEXT,
  images      JSON,
  featured    TINYINT(1) NOT NULL DEFAULT 0,
  FOREIGN KEY (exhibitor_id) REFERENCES exhibitors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Exhibitor leads (lead management + scanner, WRD §10.6 / §15.4)
CREATE TABLE IF NOT EXISTS leads (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  exhibitor_id BIGINT UNSIGNED NOT NULL,
  visitor_name VARCHAR(150),
  company     VARCHAR(190),
  designation VARCHAR(120),
  email       VARCHAR(190),
  phone       VARCHAR(40),
  source      ENUM('scan','card_exchange','manual') NOT NULL DEFAULT 'scan',
  status      ENUM('hot','warm','cold','new') NOT NULL DEFAULT 'new',
  tag         VARCHAR(60),
  note        TEXT,
  captured_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (exhibitor_id) REFERENCES exhibitors(id) ON DELETE CASCADE,
  INDEX idx_leads_exhibitor (exhibitor_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ SPONSORS ============
CREATE TABLE IF NOT EXISTS sponsor_tiers (
  id        VARCHAR(40) PRIMARY KEY,
  name      VARCHAR(120) NOT NULL,
  scope     TEXT,
  sort_order INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sponsors (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED,
  company     VARCHAR(190) NOT NULL,
  tier_id     VARCHAR(40),
  logo_url    VARCHAR(255),
  branding_notes TEXT,
  status      ENUM('enquiry','confirmed') NOT NULL DEFAULT 'enquiry',
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (tier_id) REFERENCES sponsor_tiers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sponsor_deliverables (
  id         BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  sponsor_id BIGINT UNSIGNED NOT NULL,
  label      VARCHAR(190) NOT NULL,
  status     ENUM('pending','in_progress','delivered') NOT NULL DEFAULT 'pending',
  FOREIGN KEY (sponsor_id) REFERENCES sponsors(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ AWARDS ============
CREATE TABLE IF NOT EXISTS award_categories (
  id          VARCHAR(40) PRIMARY KEY,
  grp         VARCHAR(120),
  name        VARCHAR(190) NOT NULL,
  descr       TEXT,
  criteria    TEXT,
  themed      TINYINT(1) NOT NULL DEFAULT 0,
  sort_order  INT NOT NULL DEFAULT 0,
  status      ENUM('open','judging','shortlisted','closed') NOT NULL DEFAULT 'open'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS nominations (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  category_id VARCHAR(40) NOT NULL,
  nominee     VARCHAR(190) NOT NULL,
  email       VARCHAR(190),
  phone       VARCHAR(40),
  nom_type    ENUM('self','third_party') NOT NULL DEFAULT 'self',
  submission  TEXT,
  attachments JSON,
  company     VARCHAR(190),
  citation    VARCHAR(500),
  edition     VARCHAR(10) NOT NULL DEFAULT '2026',
  shortlisted TINYINT(1) NOT NULL DEFAULT 0,
  is_winner   TINYINT(1) NOT NULL DEFAULT 0,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (category_id) REFERENCES award_categories(id) ON DELETE CASCADE,
  INDEX idx_nominations_category (category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS jury_scores (
  id            BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  nomination_id BIGINT UNSIGNED NOT NULL,
  juror_id      BIGINT UNSIGNED NOT NULL,
  score         DECIMAL(5,2),
  notes         TEXT,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (nomination_id) REFERENCES nominations(id) ON DELETE CASCADE,
  FOREIGN KEY (juror_id) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uniq_score (nomination_id, juror_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ REGISTRATIONS ============
CREATE TABLE IF NOT EXISTS registrations (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  reg_code    VARCHAR(40) NOT NULL UNIQUE,    -- encoded into QR ticket
  name        VARCHAR(150) NOT NULL,
  email       VARCHAR(190) NOT NULL,
  phone       VARCHAR(40),
  company     VARCHAR(190),
  designation VARCHAR(120),
  reg_type    ENUM('visitor','delegate') NOT NULL DEFAULT 'visitor',
  segment_id  VARCHAR(40),
  dietary     VARCHAR(190),
  family_tour TINYINT(1) NOT NULL DEFAULT 0,
  status      ENUM('pending','confirmed','paid','cancelled') NOT NULL DEFAULT 'confirmed',
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (segment_id) REFERENCES segments(id) ON DELETE SET NULL,
  INDEX idx_reg_email (email),
  INDEX idx_reg_code (reg_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ ENQUIRIES (no-pricing quote requests) ============
CREATE TABLE IF NOT EXISTS enquiries (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  kind        ENUM('exhibitor','sponsor','family_tour','contact','developer_showcase') NOT NULL,
  name        VARCHAR(150),
  company     VARCHAR(190),
  email       VARCHAR(190),
  phone       VARCHAR(40),
  payload     JSON,                            -- tier/package/segment/message etc.
  status      ENUM('new','contacted','closed') NOT NULL DEFAULT 'new',
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_enquiries_kind (kind)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ============ PAYMENTS ============
CREATE TABLE IF NOT EXISTS payments (
  id          BIGINT UNSIGNED PRIMARY KEY AUTO_INCREMENT,
  ref         VARCHAR(60) NOT NULL UNIQUE,
  module      ENUM('exhibitor','sponsor','registration') NOT NULL,
  entity_id   BIGINT UNSIGNED,                 -- exhibitor/sponsor/registration id
  amount      DECIMAL(12,2),
  currency    VARCHAR(8) NOT NULL DEFAULT 'OMR',
  method      ENUM('cashfree','bank_transfer') NOT NULL,
  status      ENUM('initiated','paid','pending_verification','failed','refunded') NOT NULL DEFAULT 'initiated',
  gateway_ref VARCHAR(120),
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_payments_status (status),
  INDEX idx_payments_module (module)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET FOREIGN_KEY_CHECKS = 1;
