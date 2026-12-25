-- Fursati independent referrals schema (Cloudflare D1 / SQLite)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS ind_referral_links (
  owner_id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1))
);

CREATE TABLE IF NOT EXISTS ind_referral_accounts (
  account_id TEXT PRIMARY KEY,
  account_secret_hash TEXT NOT NULL,
  display_name TEXT,
  profile_synced_at TEXT,
  referred_by_owner_id TEXT,
  referral_code TEXT,
  qualification_code TEXT UNIQUE,
  registered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (referred_by_owner_id) REFERENCES ind_referral_links(owner_id)
);

CREATE TABLE IF NOT EXISTS ind_referral_qualifications (
  account_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  payment_verified INTEGER NOT NULL DEFAULT 0 CHECK (payment_verified IN (0,1)),
  publication_verified INTEGER NOT NULL DEFAULT 0 CHECK (publication_verified IN (0,1)),
  payment_amount INTEGER,
  publication_type TEXT CHECK (publication_type IN ('job_publish','seeker_request_publish')),
  verified_by TEXT,
  verified_at TEXT,
  commission_amount INTEGER NOT NULL DEFAULT 50 CHECK (commission_amount = 50),
  FOREIGN KEY (account_id) REFERENCES ind_referral_accounts(account_id),
  FOREIGN KEY (owner_id) REFERENCES ind_referral_links(owner_id)
);

CREATE TABLE IF NOT EXISTS ind_referral_commissions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 50 CHECK (amount = 50),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  paid_at TEXT,
  payout_id TEXT,
  FOREIGN KEY (account_id) REFERENCES ind_referral_accounts(account_id),
  FOREIGN KEY (owner_id) REFERENCES ind_referral_links(owner_id)
);

CREATE TABLE IF NOT EXISTS ind_referral_payout_profiles (
  owner_id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  wallet_type TEXT NOT NULL CHECK (wallet_type IN ('jeeb','alkuraimi','other')),
  wallet_number TEXT NOT NULL,
  payout_frequency TEXT NOT NULL CHECK (payout_frequency IN ('weekly','monthly')),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_id) REFERENCES ind_referral_links(owner_id)
);

CREATE TABLE IF NOT EXISTS ind_referral_payouts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','rejected')),
  requested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processed_at TEXT,
  processed_by TEXT,
  transfer_reference TEXT,
  FOREIGN KEY (owner_id) REFERENCES ind_referral_links(owner_id)
);

CREATE TABLE IF NOT EXISTS ind_referral_audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target_owner_id TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  details_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_ind_referral_accounts_owner ON ind_referral_accounts(referred_by_owner_id);
CREATE INDEX IF NOT EXISTS idx_ind_referral_commissions_owner_status ON ind_referral_commissions(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_ind_referral_payouts_owner_status ON ind_referral_payouts(owner_id, status);
