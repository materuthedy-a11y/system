-- CreateTable
CREATE TABLE "ReminderSchedule" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "dueSoonDays" INTEGER NOT NULL DEFAULT 3,
    "earlyOverdueDays" INTEGER NOT NULL DEFAULT 7,
    "longOverdueDays" INTEGER NOT NULL DEFAULT 30,
    "overdueIntervalDays" INTEGER NOT NULL DEFAULT 7,
    "maxRemindersPerInvoice" INTEGER NOT NULL DEFAULT 6,
    "maxRemindersPerCustomer" INTEGER NOT NULL DEFAULT 12,
    "cooldownHours" INTEGER NOT NULL DEFAULT 48,
    "workingHoursOnly" BOOLEAN NOT NULL DEFAULT true,
    "workStartHour" INTEGER NOT NULL DEFAULT 8,
    "workEndHour" INTEGER NOT NULL DEFAULT 18,
    "skipWeekends" BOOLEAN NOT NULL DEFAULT true,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
    "smsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "defaultLanguage" TEXT NOT NULL DEFAULT 'sw',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "stage" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "origin" TEXT NOT NULL DEFAULT 'AUTOMATIC',
    "templateKey" TEXT,
    "language" TEXT NOT NULL DEFAULT 'sw',
    "body" TEXT NOT NULL,
    "variables" JSONB,
    "scheduledAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "notificationId" TEXT,
    "providerId" TEXT,
    "failureReason" TEXT,
    "balanceAtSend" DOUBLE PRECISION,
    "daysOverdue" INTEGER,
    "sentByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerReminderPreference" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "optedOut" BOOLEAN NOT NULL DEFAULT false,
    "optedOutAt" TIMESTAMP(3),
    "optOutReason" TEXT,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
    "smsEnabled" BOOLEAN NOT NULL DEFAULT true,
    "preferredChannel" TEXT NOT NULL DEFAULT 'EMAIL',
    "preferredLanguage" TEXT NOT NULL DEFAULT 'sw',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerReminderPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReminderSchedule_businessId_key" ON "ReminderSchedule"("businessId");

-- CreateIndex
CREATE INDEX "ReminderSchedule_enabled_idx" ON "ReminderSchedule"("enabled");

-- CreateIndex
CREATE INDEX "ReminderLog_businessId_customerId_createdAt_idx" ON "ReminderLog"("businessId", "customerId", "createdAt");

-- CreateIndex
CREATE INDEX "ReminderLog_businessId_invoiceId_createdAt_idx" ON "ReminderLog"("businessId", "invoiceId", "createdAt");

-- CreateIndex
CREATE INDEX "ReminderLog_businessId_status_scheduledAt_idx" ON "ReminderLog"("businessId", "status", "scheduledAt");

-- CreateIndex
CREATE INDEX "ReminderLog_status_scheduledAt_idx" ON "ReminderLog"("status", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerReminderPreference_customerId_key" ON "CustomerReminderPreference"("customerId");

-- CreateIndex
CREATE INDEX "CustomerReminderPreference_businessId_idx" ON "CustomerReminderPreference"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerReminderPreference_businessId_customerId_key" ON "CustomerReminderPreference"("businessId", "customerId");

-- AddForeignKey
ALTER TABLE "ReminderSchedule" ADD CONSTRAINT "ReminderSchedule_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SalesInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_sentByUserId_fkey" FOREIGN KEY ("sentByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReminderPreference" ADD CONSTRAINT "CustomerReminderPreference_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerReminderPreference" ADD CONSTRAINT "CustomerReminderPreference_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

