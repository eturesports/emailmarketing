import { createHash } from "node:crypto";
import { prisma } from "./db";
import { env } from "./env";
import { MEDIA_PATH } from "./tracking";

/**
 * Imágenes pegadas dentro del HTML.
 *
 * Quien diseña un correo fuera y pega su código suele traer las imágenes dentro
 * del propio HTML (`src="data:image/png;base64,…"`). Así no sirven: Gmail no las
 * muestra, y el correo pesa tanto que lo recorta (corta a partir de 102 KB).
 * Aquí se sacan del HTML, se guardan y se enlazan.
 */

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

/** Sin SVG: puede llevar código, y los programas de correo tampoco lo muestran. */
const INLINE_IMAGE = /data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)/g;

/** A partir de este peso Gmail recorta el mensaje. */
export const GMAIL_CLIP_BYTES = 102_000;

export function hasInlineImages(html: string): boolean {
  return html.includes("data:image/");
}

/** Sustituye las imágenes pegadas por enlaces a su copia alojada. */
export async function hostInlineImages(html: string): Promise<string> {
  if (!hasInlineImages(html)) return html;

  const found = new Map<string, { id: string; mime: string; data: Uint8Array<ArrayBuffer> }>();
  for (const match of html.matchAll(INLINE_IMAGE)) {
    if (found.has(match[0])) continue;
    const data = new Uint8Array(Buffer.from(match[2].replace(/\s+/g, ""), "base64"));
    if (data.length === 0) continue;
    found.set(match[0], { id: createHash("sha256").update(data).digest("hex").slice(0, 32), mime: match[1], data });
  }
  if (found.size === 0) return html;

  await prisma.mailImage.createMany({
    data: [...new Map([...found.values()].map((image) => [image.id, image])).values()],
    skipDuplicates: true,
  });

  return html.replace(INLINE_IMAGE, (whole) => {
    const image = found.get(whole);
    return image ? `${env.appUrl}${MEDIA_PATH}${image.id}.${EXTENSIONS[image.mime]}` : whole;
  });
}

/** Aloja las imágenes pegadas de una campaña ya guardada y de sus seguimientos. */
export async function hostCampaignImages(campaignId: string): Promise<void> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { html: true, steps: { select: { id: true, html: true } } },
  });
  if (!campaign) return;

  if (hasInlineImages(campaign.html)) {
    await prisma.campaign.update({ where: { id: campaignId }, data: { html: await hostInlineImages(campaign.html) } });
  }
  for (const step of campaign.steps) {
    if (hasInlineImages(step.html)) {
      await prisma.sequenceStep.update({ where: { id: step.id }, data: { html: await hostInlineImages(step.html) } });
    }
  }
}
