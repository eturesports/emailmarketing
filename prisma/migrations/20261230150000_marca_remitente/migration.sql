-- Con qué marca escribe cada remitente: decide el pie del correo y la página de baja.
ALTER TABLE "Sender" ADD COLUMN "brand" TEXT NOT NULL DEFAULT 'ETURE';
UPDATE "Sender" SET "brand" = 'ERST' WHERE "fromEmail" ILIKE '%europeanrecruiting%';
