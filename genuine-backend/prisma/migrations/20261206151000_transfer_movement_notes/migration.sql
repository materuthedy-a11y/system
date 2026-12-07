-- Older transfer movements stored raw location IDs in their notes ("Sent to cmw0..."), which the
-- movements report shows to users. Rewrite them to location names; safe to run more than once.
UPDATE "InventoryMovement" m SET "notes" = 'Sent to ' || l."name"
FROM "Location" l
WHERE m."type" = 'TRANSFER' AND m."notes" = 'Sent to ' || l."id";

UPDATE "InventoryMovement" m SET "notes" = 'Received from ' || l."name"
FROM "Location" l
WHERE m."type" = 'TRANSFER' AND m."notes" = 'Received from ' || l."id";
