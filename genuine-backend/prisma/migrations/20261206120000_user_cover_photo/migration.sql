-- Account page cover photo (separate from the round profile photo).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "coverPhoto" TEXT;
