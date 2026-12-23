import crypto from "node:crypto";
import { prisma } from "./db";

const LOCK_ID = "worker";

/**
 * Margen entre dejar de coger trabajo y soltar el cerrojo por caducidad: cabe la
 * última petición a Resend (30 s) y guardar su resultado.
 */
const GRACE_MS = 90_000;

/**
 * Ejecuta `fn` si no hay otra pasada de envío en marcha; si la hay, devuelve null.
 *
 * El cron y el botón «Enviar» pueden coincidir, y dos pasadas a la vez leerían la
 * misma cola y mandarían cada correo dos veces. Si el servidor muere a mitad, el
 * cerrojo caduca solo.
 *
 * `fn` recibe la hora límite a partir de la cual no debe empezar nada nuevo.
 */
export async function withWorkerLock<T>(budgetMs: number, fn: (deadline: number) => Promise<T>): Promise<T | null> {
  const token = crypto.randomUUID();
  const now = Date.now();
  const lease = { token, expiresAt: new Date(now + budgetMs + GRACE_MS) };

  const taken = await prisma.workerLock.updateMany({
    where: { id: LOCK_ID, expiresAt: { lt: new Date(now) } },
    data: lease,
  });

  if (taken.count === 0) {
    const created = await prisma.workerLock.createMany({ data: { id: LOCK_ID, ...lease }, skipDuplicates: true });
    if (created.count === 0) return null;
  }

  try {
    return await fn(now + budgetMs);
  } finally {
    await prisma.workerLock.deleteMany({ where: { id: LOCK_ID, token } });
  }
}
