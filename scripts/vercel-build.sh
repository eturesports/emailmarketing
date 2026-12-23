#!/bin/sh
# Compilación en Vercel. Sólo producción aplica migraciones: una rama de prueba
# que compartiera la base no debe cambiarla.
set -e

npx prisma generate
if [ "$VERCEL_ENV" = "production" ]; then
  # Las migraciones necesitan conexión directa, no la del agrupador de conexiones.
  DATABASE_URL="${DATABASE_URL_UNPOOLED:-$DATABASE_URL}" npx prisma migrate deploy
fi
npx next build
