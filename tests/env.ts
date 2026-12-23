import crypto from "node:crypto";

// Va en su propio módulo para ejecutarse antes que cualquier import de src/.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://postgres@localhost:5544/mailer_test";
// Las pruebas vacían las tablas: nunca contra una base que no sea de pruebas.
if (!/test/.test(new URL(process.env.DATABASE_URL).pathname)) throw new Error("TEST_DATABASE_URL debe ser una base «test».");
process.env.ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
process.env.APP_URL = "https://mailer.test";
process.env.SESSION_SECRET = crypto.randomBytes(32).toString("base64");
