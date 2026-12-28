-- Firma propia de cada remitente, que se añade sola al final de sus correos.
ALTER TABLE "Sender" ADD COLUMN "signatureHtml" TEXT;
