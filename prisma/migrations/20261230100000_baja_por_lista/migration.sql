-- Baja de una lista concreta, sin darse de baja de todo, y el nombre de la
-- lista que ve quien recibe el correo.
ALTER TABLE "ListMembership" ADD COLUMN "optedOutAt" TIMESTAMP(3);
ALTER TABLE "ContactList" ADD COLUMN "publicName" TEXT;
