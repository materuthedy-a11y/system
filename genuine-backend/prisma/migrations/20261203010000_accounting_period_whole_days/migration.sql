-- Accounting periods are whole calendar days in the business time zone. Periods were
-- stored with endDate at the START of the last day, so a lock/close did not block
-- transactions later on that day and period reports missed it. Normalise every period:
--   startDate = 00:00:00.000 local on its first day
--   endDate   = 23:59:59.999 local on its last day
-- Columns are timestamp(3) WITHOUT time zone holding UTC. Idempotent.

UPDATE "AccountingPeriod" AS ap
SET
  "startDate" = (
    ((((ap."startDate" AT TIME ZONE 'UTC') AT TIME ZONE b."timezone")::date)::timestamp
      AT TIME ZONE b."timezone") AT TIME ZONE 'UTC'
  ),
  "endDate" = (
    (((((ap."endDate" AT TIME ZONE 'UTC') AT TIME ZONE b."timezone")::date + 1)::timestamp
      AT TIME ZONE b."timezone") AT TIME ZONE 'UTC') - INTERVAL '1 millisecond'
  )
FROM "Business" AS b
WHERE b."id" = ap."businessId";
