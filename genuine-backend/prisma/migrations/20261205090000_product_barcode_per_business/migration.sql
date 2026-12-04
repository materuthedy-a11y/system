-- A barcode (manufacturer EAN) identifies the same item in every shop that sells it, so it must be
-- unique within a business, not across all businesses. The global index also told one tenant that
-- another tenant already had the barcode.
DROP INDEX IF EXISTS "Product_barcode_key";
CREATE UNIQUE INDEX "Product_businessId_barcode_key" ON "Product"("businessId", "barcode");
