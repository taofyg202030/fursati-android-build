-- Add owner profile-name fallback to existing referral accounts.
-- Safe additive migration: does not delete or rewrite referral/commission/payout rows.
ALTER TABLE ind_referral_accounts ADD COLUMN display_name TEXT;
ALTER TABLE ind_referral_accounts ADD COLUMN profile_synced_at TEXT;
