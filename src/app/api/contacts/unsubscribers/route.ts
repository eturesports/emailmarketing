import { prisma } from "@/lib/db";
import { requireApiAdmin } from "@/lib/auth";
import { handleApi } from "@/lib/api";
import { CONTACT_STATUS } from "@/lib/constants";
import { deleteContacts } from "@/lib/suppression";

export const dynamic = "force-dynamic";

/**
 * Borra de la agenda a quienes se dieron de baja.
 *
 * Sus direcciones siguen en Bloqueados (`deleteContacts` las conserva), así
 * que una importación posterior no vuelve a suscribirlos.
 */
export async function DELETE() {
  return handleApi(async () => {
    await requireApiAdmin();
    const rows = await prisma.contact.findMany({ where: { status: CONTACT_STATUS.UNSUBSCRIBED }, select: { id: true } });
    let deleted = 0;
    for (let index = 0; index < rows.length; index += 1000) {
      deleted += await deleteContacts(rows.slice(index, index + 1000).map((row) => row.id));
    }
    return { deleted };
  });
}
