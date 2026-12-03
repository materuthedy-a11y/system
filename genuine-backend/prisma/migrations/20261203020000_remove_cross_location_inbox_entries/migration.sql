-- Event notifications were delivered by permission only, so location-restricted staff
-- received inbox entries about records at locations they cannot access. Delivery now
-- respects location access; this removes the historical cross-location INBOX ENTRIES.
-- The Notification rows, their recipients and delivery logs are kept for audit.
-- Owners/Admins (system roles) are unrestricted and untouched. Entries whose record
-- location cannot be resolved (missing record, business-wide, unknown) are left alone.

WITH unrestricted AS (
  SELECT ur."userId"
  FROM "UserRole" ur
  JOIN "Role" r ON r."id" = ur."roleId"
  WHERE r."isSystem" = true AND r."name" IN ('Owner', 'Admin')
),
event_location AS (
  SELECT
    n."id" AS notification_id,
    CASE n."referenceType"
      WHEN 'SalesInvoice' THEN (SELECT si."locationId" FROM "SalesInvoice" si WHERE si."id" = n."referenceId")
      WHEN 'PurchaseOrder' THEN (SELECT po."locationId" FROM "PurchaseOrder" po WHERE po."id" = n."referenceId")
      WHEN 'Expense' THEN (SELECT e."locationId" FROM "Expense" e WHERE e."id" = n."referenceId")
      WHEN 'Payment' THEN (
        SELECT COALESCE(si."locationId", po."locationId", e."locationId")
        FROM "Payment" p
        LEFT JOIN "SalesInvoice" si ON si."id" = p."invoiceId"
        LEFT JOIN "PurchaseOrder" po ON po."id" = p."poId"
        LEFT JOIN "Expense" e ON e."id" = p."expenseId"
        WHERE p."id" = n."referenceId"
      )
      -- Low-stock keys are LOW_STOCK:<productId>:<locationId>:<day>.
      WHEN 'Product' THEN CASE
        WHEN n."eventType" = 'LOW_STOCK' THEN NULLIF(split_part(n."idempotencyKey", ':', 3), '')
      END
    END AS location_id
  FROM "Notification" n
  WHERE n."type" = 'IN_APP'
    AND n."referenceType" IN ('SalesInvoice', 'PurchaseOrder', 'Expense', 'Payment', 'Product')
)
DELETE FROM "InAppNotification" ia
USING event_location el
WHERE ia."notificationId" = el.notification_id
  AND el.location_id IS NOT NULL
  AND ia."userId" NOT IN (SELECT "userId" FROM unrestricted)
  AND NOT EXISTS (
    SELECT 1 FROM "UserLocationAccess" ula
    WHERE ula."userId" = ia."userId" AND ula."locationId" = el.location_id
  );
