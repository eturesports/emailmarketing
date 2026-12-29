import { prisma } from "./db";
import { CONTACT_STATUS } from "./constants";

/**
 * Saca de las listas a los contactos cuyo correo ha rebotado.
 *
 * No hace falta para dejar de escribirles (un contacto rebotado ya no recibe
 * nada), sino para que las listas cuenten solo direcciones que existen. El
 * contacto sigue en la agenda, marcado como rebotado, y así una importación
 * posterior no lo vuelve a dar por bueno.
 */
export async function removeBouncedFromLists(listId?: string): Promise<number> {
  const { count } = await prisma.listMembership.deleteMany({
    where: { contact: { status: CONTACT_STATUS.BOUNCED }, ...(listId ? { listId } : {}) },
  });
  return count;
}

/** Cuántos rebotados siguen apuntados en alguna lista. */
export async function countBouncedInLists(): Promise<number> {
  return prisma.contact.count({ where: { status: CONTACT_STATUS.BOUNCED, memberships: { some: {} } } });
}
