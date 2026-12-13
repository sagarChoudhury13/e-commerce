-- Cleanup (no-op if the data is already clean): remove invalid quantities,
-- then merge duplicate (userId, productId) rows into the lowest id,
-- summing quantities capped at the API maximum of 999.
DELETE FROM "cart" WHERE quantity < 1;

UPDATE "cart" AS c
SET quantity = sub.total
FROM (
  SELECT "userId", "productId", MIN(id) AS keep_id, LEAST(SUM(quantity), 999) AS total
  FROM "cart"
  GROUP BY "userId", "productId"
) AS sub
WHERE c.id = sub.keep_id;

DELETE FROM "cart" AS c
USING (
  SELECT "userId", "productId", MIN(id) AS keep_id
  FROM "cart"
  GROUP BY "userId", "productId"
) AS dup
WHERE c."userId" = dup."userId" AND c."productId" = dup."productId" AND c.id <> dup.keep_id;

-- AlterTable
ALTER TABLE "cart" ADD CONSTRAINT "cart_quantity_positive" CHECK (quantity > 0);
ALTER TABLE "order" ADD COLUMN "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "cart_userId_productId_key" ON "cart"("userId", "productId");

CREATE UNIQUE INDEX "order_idempotencyKey_key" ON "order"("idempotencyKey");
