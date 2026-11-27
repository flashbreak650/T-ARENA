-- CARROM X — PostgreSQL / Supabase-Ready Database Schema
-- Covers Users, Tournaments, Tournament Registrations, Payments,
-- Lottery Draws, Matches, Match Results, Winners, Admin Settings, and Notifications.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users (Players & Admins)
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(60) NOT NULL,
  carrom_pool_id VARCHAR(40) NOT NULL UNIQUE,
  email VARCHAR(160) UNIQUE,
  contact_number VARCHAR(30) NOT NULL,
  avatar_url TEXT,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  tournaments_played INTEGER NOT NULL DEFAULT 0,
  championships INTEGER NOT NULL DEFAULT 0,
  achievements TEXT[] NOT NULL DEFAULT '{}',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Tournaments
CREATE TABLE tournaments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(140) NOT NULL,
  description TEXT NOT NULL,
  banner_url TEXT NOT NULL,
  entry_fee INTEGER NOT NULL CHECK (entry_fee >= 0),
  prize_pool INTEGER NOT NULL CHECK (prize_pool >= 0),
  max_capacity INTEGER NOT NULL CHECK (max_capacity >= 2),
  registration_start TIMESTAMPTZ NOT NULL,
  registration_deadline TIMESTAMPTZ NOT NULL,
  tournament_date TIMESTAMPTZ NOT NULL,
  match_format VARCHAR(80) NOT NULL,
  rules TEXT[] NOT NULL DEFAULT '{}',
  payment_instructions TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Draft'
    CHECK (status IN ('Draft', 'Open', 'Paused', 'Live', 'Completed', 'Cancelled')),
  current_round INTEGER NOT NULL DEFAULT 1,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tournament Registrations
CREATE TABLE tournament_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  carrom_username VARCHAR(60) NOT NULL,
  carrom_player_id VARCHAR(40) NOT NULL,
  contact_number VARCHAR(30) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Confirmed', 'Rejected', 'Eliminated', 'Champion')),
  eliminated_in_round INTEGER,
  seed_number INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, carrom_player_id)
);

-- 4. Payments (Manual bKash / Nagad Verification)
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id UUID NOT NULL REFERENCES tournament_registrations(id) ON DELETE CASCADE,
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  method VARCHAR(20) NOT NULL CHECK (method IN ('bKash', 'Nagad')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  transaction_id VARCHAR(64) NOT NULL,
  sender_number VARCHAR(30) NOT NULL,
  proof_note TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  rejection_reason TEXT,
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, method, transaction_id)
);

-- 5. Lottery Draws (Server-Side CSPRNG Draws)
CREATE TABLE lottery_draws (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL CHECK (round_number >= 1),
  round_label VARCHAR(60) NOT NULL,
  participant_count INTEGER NOT NULL,
  draw_seed_hash VARCHAR(128) NOT NULL,
  pairs_json JSONB NOT NULL,
  published BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Matches
CREATE TABLE matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  lottery_draw_id UUID REFERENCES lottery_draws(id) ON DELETE SET NULL,
  round_number INTEGER NOT NULL CHECK (round_number >= 1),
  round_label VARCHAR(60) NOT NULL,
  match_number INTEGER NOT NULL CHECK (match_number >= 1),
  player1_registration_id UUID REFERENCES tournament_registrations(id) ON DELETE SET NULL,
  player1_username VARCHAR(60) NOT NULL,
  player1_carrom_id VARCHAR(40) NOT NULL,
  player2_registration_id UUID REFERENCES tournament_registrations(id) ON DELETE SET NULL,
  player2_username VARCHAR(60),
  player2_carrom_id VARCHAR(40),
  is_bye BOOLEAN NOT NULL DEFAULT FALSE,
  scheduled_time TIMESTAMPTZ NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'Upcoming'
    CHECK (status IN ('Upcoming', 'In Progress', 'Awaiting Result', 'Completed', 'Disputed')),
  player1_score INTEGER DEFAULT 0,
  player2_score INTEGER DEFAULT 0,
  winner_registration_id UUID REFERENCES tournament_registrations(id) ON DELETE SET NULL,
  winner_username VARCHAR(60),
  dispute_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Match Results (Audit Trail & Player Submissions)
CREATE TABLE match_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  submitted_by_username VARCHAR(60) NOT NULL,
  player1_score INTEGER NOT NULL CHECK (player1_score >= 0),
  player2_score INTEGER NOT NULL CHECK (player2_score >= 0),
  claimed_winner_registration_id UUID REFERENCES tournament_registrations(id) ON DELETE SET NULL,
  evidence_note TEXT,
  is_dispute BOOLEAN NOT NULL DEFAULT FALSE,
  verified_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Winners & Prize Management
CREATE TABLE winners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  tournament_title VARCHAR(140) NOT NULL,
  registration_id UUID REFERENCES tournament_registrations(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  username VARCHAR(60) NOT NULL,
  carrom_player_id VARCHAR(40) NOT NULL,
  placement VARCHAR(20) NOT NULL CHECK (placement IN ('Champion', 'Runner-Up')),
  prize_amount INTEGER NOT NULL CHECK (prize_amount >= 0),
  payout_status VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK (payout_status IN ('Pending', 'Distributed')),
  payout_reference VARCHAR(80),
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Admin Settings
CREATE TABLE admin_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  bkash_number VARCHAR(30) NOT NULL,
  nagad_number VARCHAR(30) NOT NULL,
  default_payment_instructions TEXT NOT NULL,
  currency_symbol VARCHAR(8) NOT NULL DEFAULT 'BDT',
  admin_credential_hash TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Player Notifications
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  carrom_player_id VARCHAR(40),
  title VARCHAR(120) NOT NULL,
  message TEXT NOT NULL,
  category VARCHAR(24) NOT NULL DEFAULT 'system'
    CHECK (category IN ('payment', 'lottery', 'match', 'system')),
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_registrations_tournament ON tournament_registrations(tournament_id);
CREATE INDEX idx_payments_status ON payments(status);
CREATE INDEX idx_matches_tournament_round ON matches(tournament_id, round_number);
CREATE INDEX idx_notifications_player ON notifications(carrom_player_id, read);
