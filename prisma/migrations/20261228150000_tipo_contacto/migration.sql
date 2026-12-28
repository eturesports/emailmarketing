-- Qué es cada contacto: coach, player o parent.
ALTER TABLE "Contact" ADD COLUMN "kind" TEXT;
CREATE INDEX "Contact_kind_idx" ON "Contact"("kind");
