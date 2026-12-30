-- Imágenes que venían pegadas dentro del HTML de un correo (data:image/...):
-- se guardan aquí y el correo pasa a enlazarlas.
CREATE TABLE "MailImage" (
    "id" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailImage_pkey" PRIMARY KEY ("id")
);
