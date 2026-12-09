#!/usr/bin/env node
/**
 * Builds the five newsletter emails from `emails.mjs`:
 *   html/<slug>.html  paste into the campaign editor (Campañas → Editor HTML)
 *   txt/<slug>.txt    the plain-text alternative
 *
 * Eture email rules (eturewebsite/.claude/skills/eture-brand/references/email.md):
 * 600px card, literal hex, table layout, one red CTA with a VML fallback,
 * light colour scheme declared. The platform appends its own unsubscribe
 * footer and tracking at send time, so neither is written here.
 *
 *   node campanas/id-summer-camp-2027/build.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { emails, PS, SIGNERS } from "./emails.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const FONT = "Poppins,'Helvetica Neue',Helvetica,Arial,sans-serif";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** **bold** and [text](url) to HTML; everything else escaped. */
function inline(text) {
  return esc(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong style="font-weight:600;color:#1d1d1f;">$1</strong>')
    .replace(
      /\[(.+?)\]\((.+?)\)/g,
      '<a href="$2" style="color:#9f1b20;text-decoration:underline;">$1</a>',
    );
}

/** **bold** dropped, [text](url) as "text (url)". */
function plain(text) {
  return text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\[(.+?)\]\((.+?)\)/g, "$1 ($2)");
}

const p = (html, extra = "") =>
  `<p style="margin:0 0 18px 0;font-family:${FONT};font-size:16px;line-height:1.6;font-weight:400;color:#1d1d1f;${extra}">${html}</p>`;

/** A section label inside the letter: "For the player", "For the parents". */
const h2 = (text) =>
  `<p style="margin:30px 0 6px 0;font-family:${FONT};font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:#9f1b20;">${esc(text)}</p>`;

/** A brand line set apart: grey card, large bold ink. */
const quote = (text) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f5f5f7;border-radius:18px;margin:6px 0 24px 0;"><tr><td style="padding:22px 24px;font-family:${FONT};font-size:20px;line-height:1.35;font-weight:700;letter-spacing:-0.3px;color:#1d1d1f;">${inline(text)}</td></tr></table>`;

/** A full-width photo with a caption, 536px inside the card. */
const image = ({ src, alt, caption }) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 22px 0;"><tr><td>
  <img src="${src}" width="536" alt="${esc(alt)}" style="display:block;border:0;width:100%;max-width:536px;height:auto;border-radius:18px;">
  ${caption ? `<p style="margin:10px 0 0 0;font-family:${FONT};font-size:13px;line-height:1.5;color:#86868b;">${esc(caption)}</p>` : ""}
</td></tr></table>`;

function signature(who) {
  const lines = who.lines.map(esc).join("<br>");
  const text = `<p style="margin:0 0 4px 0;font-family:${FONT};font-size:16px;line-height:1.6;color:#1d1d1f;">Made in Adversity,</p>
  <p style="margin:0;font-family:${FONT};font-size:16px;line-height:1.5;color:#1d1d1f;"><strong style="font-weight:600;">${esc(who.name)}</strong><br><span style="font-size:14px;color:#6e6e73;">${lines}</span></p>`;
  if (!who.photo) return `<tr><td class="pad" style="padding:0 32px 24px 32px;">${text}</td></tr>`;
  return `<tr><td class="pad" style="padding:0 32px 24px 32px;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
    <td valign="middle" style="padding-right:16px;"><img src="${who.photo}" width="64" height="64" alt="${esc(who.name)}" style="display:block;border:0;width:64px;height:64px;border-radius:32px;object-fit:cover;object-position:center top;"></td>
    <td valign="middle">${text}</td>
  </tr></table>
</td></tr>`;
}

function paragraphs(list) {
  return list
    .map((item) => {
      if (Array.isArray(item)) return p(item.map(inline).join("<br>"));
      if (item.h) return h2(item.h);
      if (item.quote) return quote(item.quote);
      if (item.img) return image(item.img);
      return p(inline(item));
    })
    .join("\n");
}

function box({ title, rows }) {
  const lines = rows
    .map(
      ([k, v]) =>
        `<strong style="color:#1d1d1f;font-weight:600;">${esc(k)}</strong> · ${inline(v)}`,
    )
    .join("<br>");
  return `
<tr><td class="pad" style="padding:8px 32px 8px 32px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f5f5f7;border-radius:18px;">
    <tr><td style="padding:20px 22px;font-family:${FONT};font-size:14px;line-height:1.8;color:#6e6e73;">
      <p style="margin:0 0 8px 0;font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:#9f1b20;">${esc(title)}</p>
      ${lines}
    </td></tr>
  </table>
</td></tr>`;
}

function faq(list) {
  const items = list
    .map(
      ([q, a]) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f5f5f7;border-radius:18px;margin:0 0 12px 0;">
    <tr><td style="padding:18px 22px;font-family:${FONT};">
      <p style="margin:0 0 6px 0;font-size:16px;line-height:1.4;font-weight:600;color:#1d1d1f;">${inline(q)}</p>
      <p style="margin:0;font-size:15px;line-height:1.6;font-weight:400;color:#6e6e73;">${inline(a)}</p>
    </td></tr>
  </table>`,
    )
    .join("");
  return `<tr><td class="pad" style="padding:0 32px 8px 32px;">${items}</td></tr>`;
}

function cta({ label, url }) {
  const width = Math.max(200, label.length * 10 + 64);
  return `
<tr><td class="pad" align="left" style="padding:16px 32px 24px 32px;">
  <!--[if mso]>
  <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:50px;v-text-anchor:middle;width:${width}px;" arcsize="50%" stroke="f" fillcolor="#9f1b20">
    <w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:16px;font-weight:500;">${esc(label)}</center>
  </v:roundrect>
  <![endif]-->
  <!--[if !mso]><!-- -->
  <a href="${url}" style="display:inline-block;background:#9f1b20;color:#ffffff;text-decoration:none;font-family:${FONT};font-size:16px;font-weight:500;line-height:1;padding:17px 30px;border-radius:30px;">${esc(label)}</a>
  <!--<![endif]-->
</td></tr>`;
}

function html(e) {
  const section = (inner) => `<tr><td class="pad" style="padding:0 32px;">${inner}</td></tr>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(e.subject)}</title>
<!--[if mso]><style>* { font-family: Arial, sans-serif !important; } td { mso-line-height-rule: exactly; }</style><![endif]-->
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  body { margin:0; padding:0; width:100% !important; background:#f5f5f7; }
  img { border:0; outline:none; text-decoration:none; -ms-interpolation-mode:bicubic; }
  a { color:#9f1b20; }
  @media only screen and (max-width:620px) {
    .shell { width:100% !important; }
    .pad { padding-left:20px !important; padding-right:20px !important; }
    .h1 { font-size:26px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#f5f5f7;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(e.preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f5f7">
<tr><td align="center" style="padding:32px 12px;">
<table role="presentation" class="shell" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;border:1px solid #e8e8ed;border-radius:20px;overflow:hidden;">

<tr><td class="pad" bgcolor="#ffffff" style="padding:28px 32px 8px 32px;">
  <a href="https://www.eturesports.com" style="text-decoration:none;"><img src="https://www.eturesports.com/wordmark.png" width="160" height="56" alt="Eture Sports" style="display:block;border:0;width:160px;height:auto;"></a>
</td></tr>

<tr><td class="pad" style="padding:24px 32px 4px 32px;">
  <p style="margin:0 0 12px 0;font-family:${FONT};font-size:12px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:#9f1b20;">${esc(e.eyebrow)}</p>
  <h1 class="h1" style="margin:0 0 22px 0;font-family:${FONT};font-size:30px;line-height:1.12;font-weight:700;letter-spacing:-0.6px;color:#1d1d1f;">${esc(e.title)}</h1>
</td></tr>

${section(paragraphs(e.body))}
${e.faq ? faq(e.faq) : ""}
${e.after ? section(paragraphs(e.after)) : ""}
${e.box ? box(e.box) : ""}
${cta(e.cta)}

${signature(SIGNERS[e.signer])}

<tr><td class="pad" style="padding:0 32px;"><div style="height:1px;background:#e8e8ed;line-height:1px;font-size:0;">&nbsp;</div></td></tr>
<tr><td class="pad" style="padding:20px 32px 8px 32px;">${p(inline(PS), "font-size:15px;color:#6e6e73;")}</td></tr>

<tr><td class="pad" style="padding:8px 32px 28px 32px;">
  <p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.5;color:#86868b;">
    Eture Sports · Made in Adversity · We maximize who you are<br>
    <a href="https://www.eturesports.com" style="color:#9f1b20;text-decoration:none;">eturesports.com</a>
  </p>
</td></tr>

</table>
</td></tr>
</table>
</body>
</html>
`;
}

function text(e) {
  const out = [];
  for (const item of e.body) {
    if (Array.isArray(item)) out.push(item.map(plain).join("\n"));
    else if (item.h) out.push(`-- ${item.h.toUpperCase()} --`);
    else if (item.quote) out.push(`"${plain(item.quote)}"`);
    else if (item.img) continue;
    else out.push(plain(item));
  }
  if (e.faq) for (const [q, a] of e.faq) out.push(`${plain(q)}\n${plain(a)}`);
  if (e.after) out.push(...e.after.map(plain));
  if (e.box) out.push(`${e.box.title.toUpperCase()}\n${e.box.rows.map(([k, v]) => `${k}: ${plain(v)}`).join("\n")}`);
  out.push(`${e.cta.label}: ${e.cta.url}`);
  const who = SIGNERS[e.signer];
  out.push(`Made in Adversity,\n${who.name}\n${who.lines.join("\n")}`);
  out.push(plain(PS));
  return out.join("\n\n") + "\n";
}

mkdirSync(join(here, "html"), { recursive: true });
mkdirSync(join(here, "txt"), { recursive: true });

for (const e of emails) {
  const h = html(e);
  const t = text(e);
  for (const [name, s] of [["html", h], ["txt", t]]) {
    if (s.includes("—")) throw new Error(`${e.slug}.${name}: em dash found`);
  }
  writeFileSync(join(here, "html", `${e.slug}.html`), h);
  writeFileSync(join(here, "txt", `${e.slug}.txt`), t);
  console.log(`${e.slug}  "${e.subject}"`);
}
