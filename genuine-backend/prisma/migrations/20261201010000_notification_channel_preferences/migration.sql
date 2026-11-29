ALTER TABLE "NotificationPreference" ADD COLUMN "emailEnabled" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "NotificationPreference" ADD COLUMN "smsEnabled" BOOLEAN NOT NULL DEFAULT true;
