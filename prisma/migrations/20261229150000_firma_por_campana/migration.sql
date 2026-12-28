-- La firma del remitente se puede quitar en una campaña concreta.
ALTER TABLE "Campaign" ADD COLUMN "includeSignature" BOOLEAN NOT NULL DEFAULT true;
