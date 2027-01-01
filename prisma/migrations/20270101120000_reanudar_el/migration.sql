-- Cuándo se reanuda sola una campaña pausada. Columna propia: `scheduledAt`
-- conserva la hora a la que se programó el primer envío.
ALTER TABLE "Campaign" ADD COLUMN "resumeAt" TIMESTAMP(3);
