-- Quién comprobó la dirección: nulo si fue la comprobación propia, «KICKBOX» si
-- el resultado se cargó desde Kickbox.
ALTER TABLE "Contact" ADD COLUMN "verificationSource" TEXT;
