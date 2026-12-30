-- Bajas de lista de quien ya no está en ella: si vuelve a entrar, sigue de baja.
CREATE TABLE "ListOptOut" (
    "listId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "optedOutAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ListOptOut_pkey" PRIMARY KEY ("listId","contactId")
);
CREATE INDEX "ListOptOut_contactId_idx" ON "ListOptOut"("contactId");
ALTER TABLE "ListOptOut" ADD CONSTRAINT "ListOptOut_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ContactList"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ListOptOut" ADD CONSTRAINT "ListOptOut_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Orden de envío al azar. Los que ya estaban en cola también reciben el suyo.
ALTER TABLE "Recipient" ADD COLUMN "sendOrder" DOUBLE PRECISION NOT NULL DEFAULT random();
