-- Qué servicio dio el resultado del buzón. Hasta ahora solo había Kickbox.
ALTER TABLE "Contact" ADD COLUMN "mailboxService" TEXT;
UPDATE "Contact" SET "mailboxService" = 'kickbox' WHERE "mailboxResult" IS NOT NULL;
