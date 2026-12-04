-- Alternative payments use Crypto instead of Bitcoin.

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT con.conname INTO constraint_name
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  WHERE rel.relname = 'alternative_payments'
    AND con.contype = 'c'
    AND pg_get_constraintdef(con.oid) ILIKE '%paymentMethod%'
    AND pg_get_constraintdef(con.oid) ILIKE '%bitcoin%';

  IF constraint_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE alternative_payments DROP CONSTRAINT %I', constraint_name);
  END IF;
END $$;

UPDATE alternative_payments
SET "paymentMethod" = 'crypto'
WHERE "paymentMethod" = 'bitcoin';

ALTER TABLE alternative_payments
  DROP CONSTRAINT IF EXISTS alternative_payments_payment_method_check;

ALTER TABLE alternative_payments
  ADD CONSTRAINT alternative_payments_payment_method_check
  CHECK ("paymentMethod" IN ('revolut', 'amazon', 'paypal', 'crypto'));
