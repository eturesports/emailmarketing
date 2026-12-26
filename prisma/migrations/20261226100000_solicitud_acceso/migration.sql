-- Acceso con cuentas de fuera de los dominios autorizados: se pide y el propietario lo aprueba.
ALTER TABLE "User" ADD COLUMN "accessRequestedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "accessApprovedAt" TIMESTAMP(3);
