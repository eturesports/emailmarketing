/**
 * Eture Women's Soccer, founding class: secuencia de 4 correos (EN y ES).
 *
 *   node campaigns/wsoc-founding-class/build.mjs
 *
 * Genera out/<idioma>/<n>-<nombre>.html, listos para pegar en el editor de la
 * campaña (correo 1) y en los pasos de la secuencia (correos 2 a 4), y un
 * preview.html para revisarlos todos de un vistazo.
 *
 * El pie de baja no va aquí: lo añade el mailer al enviar.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = "https://www.eturesports.com";
const IMG = `${SITE}/images/womens-soccer`;
const CAMPAIGN = "wsoc-founding-class";

const RED = "#9f1b20";
const INK = "#1d1d1f";
const SOFT = "#6e6e73";
const LINE = "#e8e8ed";
const SURFACE = "#f5f5f7";
const FONT = "Helvetica,Arial,sans-serif";

const PATHS = {
  en: {
    program: "/programs/womens-soccer-program-spain",
    call: "/book-a-call/womens-soccer",
    apply: "/application/womens-soccer",
  },
  es: {
    program: "/es/programas/futbol-femenino-espana",
    call: "/es/reservar-llamada/futbol-femenino",
    apply: "/es/application/womens-soccer",
  },
};

/** Enlace con UTM: `content` dice qué correo y qué botón lo trajo. */
function link(lang, key, content) {
  const utm = `utm_source=mailer&utm_medium=email&utm_campaign=${CAMPAIGN}&utm_content=${lang}-${content}`;
  return `${SITE}${PATHS[lang][key]}?${utm}`;
}

// --- Piezas -----------------------------------------------------------------

const p = (text) =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.6;color:${INK};">${text}</p>`;

const eyebrow = (text) =>
  `<p style="margin:0 0 10px;font-family:${FONT};font-size:13px;line-height:1.3;font-weight:bold;color:${SOFT};">${text}</p>`;

const h1 = (text) =>
  `<h1 style="margin:0 0 20px;font-family:${FONT};font-size:30px;line-height:1.08;font-weight:bold;letter-spacing:-0.5px;text-transform:uppercase;color:${RED};">${text}</h1>`;

const h2 = (text) =>
  `<h2 style="margin:28px 0 12px;font-family:${FONT};font-size:18px;line-height:1.2;font-weight:bold;letter-spacing:-0.2px;text-transform:uppercase;color:${RED};">${text}</h2>`;

const button = (href, label) => `
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;">
  <tr>
    <td bgcolor="${RED}" style="background:${RED};border-radius:8px;">
      <a href="${href}" style="display:inline-block;padding:14px 28px;font-family:${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;">${label}</a>
    </td>
  </tr>
</table>`;

const textLink = (href, label) =>
  `<a href="${href}" style="color:${RED};font-weight:bold;text-decoration:underline;">${label}</a>`;

/** Tarjeta con filete rojo: las dos entradas al programa. */
const card = (name, when, body) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;">
  <tr>
    <td style="background:${SURFACE};border-left:4px solid ${RED};padding:16px 18px;">
      <p style="margin:0 0 2px;font-family:${FONT};font-size:17px;font-weight:bold;text-transform:uppercase;letter-spacing:-0.2px;color:${INK};">${name}</p>
      <p style="margin:0 0 8px;font-family:${FONT};font-size:13px;font-weight:bold;color:${RED};">${when}</p>
      <p style="margin:0;font-family:${FONT};font-size:15px;line-height:1.55;color:${INK};">${body}</p>
    </td>
  </tr>
</table>`;

/** Filas "etiqueta | texto": el horario de la semana. */
const rows = (items) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border-top:1px solid ${LINE};">
${items
  .map(
    ([label, text]) => `  <tr>
    <td width="110" valign="top" style="padding:12px 12px 12px 0;border-bottom:1px solid ${LINE};font-family:${FONT};font-size:13px;font-weight:bold;text-transform:uppercase;color:${RED};">${label}</td>
    <td valign="top" style="padding:12px 0;border-bottom:1px solid ${LINE};font-family:${FONT};font-size:15px;line-height:1.5;color:${INK};">${text}</td>
  </tr>`,
  )
  .join("\n")}
</table>`;

const list = (items) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;">
${items
  .map(
    (text) => `  <tr>
    <td width="18" valign="top" style="padding:0 0 10px;font-family:${FONT};font-size:15px;line-height:1.5;color:${RED};font-weight:bold;">&bull;</td>
    <td valign="top" style="padding:0 0 10px;font-family:${FONT};font-size:15px;line-height:1.5;color:${INK};">${text}</td>
  </tr>`,
  )
  .join("\n")}
</table>`;

/** Cifras grandes, en dos columnas. */
const stats = (items) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;">
  <tr>
${items
  .map(
    ([figure, label]) => `    <td width="50%" valign="top" style="padding:16px 14px;background:${SURFACE};border-right:4px solid #ffffff;">
      <p style="margin:0 0 4px;font-family:${FONT};font-size:34px;line-height:1;font-weight:bold;letter-spacing:-1px;color:${RED};">${figure}</p>
      <p style="margin:0;font-family:${FONT};font-size:13px;line-height:1.4;color:${INK};">${label}</p>
    </td>`,
  )
  .join("\n")}
  </tr>
</table>`;

const signature = (name, role) =>
  `<p style="margin:24px 0 0;font-family:${FONT};font-size:15px;line-height:1.5;color:${INK};">${name}<br /><span style="color:${SOFT};">${role}</span></p>`;

// --- Marcos -----------------------------------------------------------------

const preheader = (text) =>
  `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${text}${"&nbsp;&zwnj;".repeat(40)}</div>`;

/** Correo de marca: cabecera con logo, foto y cuerpo. */
function branded({ lang, title, pre, image, imageAlt, body }) {
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:${SURFACE};">
${preheader(pre)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SURFACE};">
  <tr>
    <td align="center" style="padding:24px 12px;">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;">
        <tr>
          <td bgcolor="${INK}" style="background:${INK};padding:20px 28px;">
            <a href="${SITE}"><img src="${SITE}/logotype-white.png" width="132" alt="Eture" style="display:block;border:0;width:132px;height:auto;" /></a>
          </td>
        </tr>
        <tr>
          <td>
            <img src="${IMG}/${image}" width="600" alt="${imageAlt}" style="display:block;border:0;width:100%;max-width:600px;height:auto;" />
          </td>
        </tr>
        <tr>
          <td style="padding:32px 28px 28px;">
${body}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
`;
}

/** Correo personal: sin cabecera ni foto, como escrito a mano. */
function plain({ lang, title, pre, body }) {
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#ffffff;">
${preheader(pre)}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  <tr>
    <td style="padding:24px 16px;">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;">
        <tr>
          <td>
${body}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
`;
}

// --- Contenido --------------------------------------------------------------

const EMAILS = {
  en: [
    {
      file: "1-one-season",
      when: "Day 0 · everyone",
      subject: "One season in Spain to find out how far you can go",
      pre: "Eture Women's Soccer opens in Valencia for the 2027–28 season. The first class is deliberately small.",
      html: (l) =>
        branded({
          lang: "en",
          title: "Eture Women's Soccer",
          pre: "Eture Women's Soccer opens in Valencia for the 2027–28 season. The first class is deliberately small.",
          image: "ws-culture-bg.jpg",
          imageAlt: "Eture Women's Soccer players training in Valencia",
          body: [
            eyebrow("Eture Women's Soccer · Valencia, Spain · Season 2027–28"),
            h1("One season to find out how far you can go"),
            p("Hi {{firstName | there}},"),
            p(
              "Eture Women's Soccer is a full season in Valencia, starting with 2027–28, for players who want an honest answer to one question: how far can my game actually go?",
            ),
            p(
              "You live at the Eture residence, train every morning with our staff and compete with a Spanish club matched to your level. By the end of the season you know where you stand: a pathway into the professional game in Europe, or U.S. college soccer from a stronger position.",
            ),
            h2("Two ways in"),
            card(
              "High School",
              "Still in school",
              "You want to keep studying while your soccer develops somewhere it will be tested. You continue your education in Spain and train daily, years before the decisions that matter start arriving.",
            ),
            card(
              "Gap Year",
              "Between school and college",
              "You are finishing high school and you would rather raise your level for a year than arrive at college as the player you were at seventeen. Compete a full Spanish season, then choose from a stronger position.",
            ),
            p(
              "This is the founding class, for the 2027–28 season, and it is deliberately small. The quickest way to find out whether it fits you is a call with admissions: bring your questions, and your parents.",
            ),
            button(l("call", "e1-button"), "Talk to admissions"),
            p(`Or ${textLink(l("program", "e1-link"), "read about the program first")}.`),
            signature("Eture Admissions", "Eture Women's Soccer"),
          ].join("\n"),
        }),
    },
    {
      file: "2-your-week",
      when: "Day 4 · did not click",
      subject: "What your week in Valencia looks like",
      pre: "Training in the morning, Spanish at midday, your Spanish club at night, matchday at the weekend.",
      html: (l) =>
        branded({
          lang: "en",
          title: "Your week in Valencia",
          pre: "Training in the morning, Spanish at midday, your Spanish club at night, matchday at the weekend.",
          image: "ws-gallery-02.jpg",
          imageAlt: "Eture Women's Soccer players in the centre of Valencia",
          body: [
            eyebrow("Eture Women's Soccer · The week"),
            h1("Built for athletes, not for tourists"),
            p("Hi {{firstName | there}},"),
            p(
              "A season abroad can mean many things. Here it means a routine, the same one every week, because that is what moves a player forward.",
            ),
            h2("A normal week"),
            rows([
              ["Morning", "Training with the Eture Women's Soccer group, Monday to Friday, on natural grass and turf."],
              ["Midday", "Spanish classes five days a week, plus your academic work."],
              ["Afternoon", "Gym: individual and team strength and conditioning."],
              ["Evening", "Training with your Spanish club."],
              ["Weekend", "Matchday."],
            ]),
            p(
              "High School players continue their schooling in Spain alongside the training. Admissions will explain how that works for your year.",
            ),
            h2("What is taken care of"),
            list([
              "A shared room at the Eture residence in Valencia, three meals a day, laundry and weekly cleaning.",
              "Placement in a Spanish club matched to your level, with the licence and international transfer paperwork done for you.",
              "Sessions and matches recorded on video, a personal development plan and a career assessment at the end.",
              "Guidance with the visa, annual health insurance, and medical and physiotherapy services on campus.",
              "Airport pick-up in Valencia and transport to every program activity.",
              "College recruitment through Eture Sports Agency, and a professional pathway through our FIFA-licensed agency.",
            ]),
            p("You do not need to speak Spanish to come. You will learn it in a dressing room."),
            button(l("call", "e2-button"), "Talk to admissions"),
            p(`Or ${textLink(l("program", "e2-link"), "see the full program")}.`),
            signature("Eture Admissions", "Eture Women's Soccer"),
          ].join("\n"),
        }),
    },
    {
      file: "3-college",
      when: "Day 9 · did not click",
      subject: "College is not the fallback",
      pre: "It is one of two good answers. And a season in Spain helps you get there.",
      html: (l) =>
        branded({
          lang: "en",
          title: "College is not the fallback",
          pre: "It is one of two good answers. And a season in Spain helps you get there.",
          image: "ws-spain.jpg",
          imageAlt: "A match between two Spanish women's clubs",
          body: [
            eyebrow("Eture Women's Soccer · Where this can take you"),
            h1("College is not the fallback. It is one of two good answers."),
            p("Hi {{firstName | there}},"),
            p(
              "The question we hear most from parents: does a year in Spain hurt her chances of playing in college? No. It helps. A player who has competed a full Spanish season arrives with more football, more video and a clearer idea of her level.",
            ),
            p("And getting players into U.S. college soccer is what Eture has done for more than a decade:"),
            stats([
              ["729", "players guided into U.S. college soccer"],
              ["437", "placements in NCAA Division I"],
            ]),
            p(
              "Those numbers were built on the men's side. The women's program runs on the same standards, on the same campus and with the same agency behind it, and the women's college game is the bigger market: more than 1,000 NCAA programs, over 340 of them in Division I.",
            ),
            p(
              "So the season ends with a real choice. If the professional game in Europe is within reach, our FIFA-licensed agency works on it with you. If college is the better answer, you go there as a stronger player than the one who would have enrolled straight from high school.",
            ),
            button(l("call", "e3-button"), "Talk to admissions"),
            p(`Or ${textLink(l("program", "e3-link"), "read how the pathway works")}.`),
            signature("Eture Admissions", "Eture Women's Soccer"),
          ].join("\n"),
        }),
    },
    {
      file: "4-founders",
      when: "Day 15 · did not open",
      subject: "A short note from the founders",
      pre: "No promises, no guarantees. A real season, and a small first class.",
      html: (l) =>
        plain({
          lang: "en",
          title: "A short note from the founders",
          pre: "No promises, no guarantees. A real season, and a small first class.",
          body: [
            p("Hi {{firstName | there}},"),
            p("A short note from the two of us, and then we will leave you in peace."),
            p(
              "We both grew up in the Villarreal CF academy and both went to college in the United States, at Oregon State and Clemson. Eture exists because of what those years taught us: you grow by getting through difficulty, not by avoiding it. We call it Made in Adversity, and it is the culture of this program.",
            ),
            p(
              "So we will be straight with you. We do not offer false promises or guarantees. Nobody can promise a club, or minutes. What we can offer is a real season: daily training, a Spanish club, people who work in the professional game watching you, and an honest assessment at the end.",
            ),
            p(
              "The first class of Eture Women's Soccer in Valencia, for the 2027–28 season, is deliberately small. It is open to High School and Gap Year players. It is not for everyone. It is built for the committed.",
            ),
            p(
              `If that sounds like you, or like your daughter, reply to this email or ${textLink(l("call", "e4-link"), "book a call with admissions")}.`,
            ),
            signature("Jaime and Ximo Miralles", "Founders, Eture Sports"),
          ].join("\n"),
        }),
    },
  ],

  es: [
    {
      file: "1-una-temporada",
      when: "Día 0 · a todos",
      subject: "Una temporada en España para saber hasta dónde puedes llegar",
      pre: "Eture Women's Soccer abre en Valencia en la temporada 2027–28. La primera promoción es pequeña a propósito.",
      html: (l) =>
        branded({
          lang: "es",
          title: "Eture Women's Soccer",
          pre: "Eture Women's Soccer abre en Valencia en la temporada 2027–28. La primera promoción es pequeña a propósito.",
          image: "ws-culture-bg.jpg",
          imageAlt: "Jugadoras de Eture Women's Soccer entrenando en Valencia",
          body: [
            eyebrow("Eture Women's Soccer · Valencia, España · Temporada 2027–28"),
            h1("Una temporada para saber hasta dónde puedes llegar"),
            p("Hola, {{firstName | ¿qué tal?}}"),
            p(
              "Eture Women's Soccer es una temporada completa en Valencia, a partir de la 2027–28, para jugadoras que quieren una respuesta honesta a una pregunta: ¿hasta dónde puede llegar mi fútbol?",
            ),
            p(
              "Vives en la residencia de Eture, entrenas cada mañana con nuestro cuerpo técnico y compites con un club español de tu nivel. Al acabar la temporada sabes dónde estás: un camino hacia el fútbol profesional en Europa, o el fútbol universitario en Estados Unidos desde una posición más fuerte.",
            ),
            h2("Dos formas de entrar"),
            card(
              "High School",
              "Sigues en el colegio",
              "Quieres seguir estudiando mientras tu fútbol crece en un sitio donde se le va a poner a prueba. Continúas tus estudios en España y entrenas a diario, años antes de que lleguen las decisiones importantes.",
            ),
            card(
              "Gap Year",
              "Entre el colegio y la universidad",
              "Terminas el bachillerato y prefieres subir tu nivel durante un año antes que llegar a la universidad siendo la jugadora que eras a los diecisiete. Compites una temporada española completa y después eliges desde una posición más fuerte.",
            ),
            p(
              "Es la primera promoción, la de la temporada 2027–28, y es pequeña a propósito. La forma más rápida de saber si encaja contigo es una llamada con admisiones: trae tus preguntas, y a tus padres.",
            ),
            button(l("call", "e1-button"), "Habla con admisiones"),
            p(`O ${textLink(l("program", "e1-link"), "lee antes sobre el programa")}.`),
            signature("Admisiones de Eture", "Eture Women's Soccer"),
          ].join("\n"),
        }),
    },
    {
      file: "2-tu-semana",
      when: "Día 4 · no hizo clic",
      subject: "Así es tu semana en Valencia",
      pre: "Entreno por la mañana, clases a mediodía, tu club español por la noche y partido el fin de semana.",
      html: (l) =>
        branded({
          lang: "es",
          title: "Tu semana en Valencia",
          pre: "Entreno por la mañana, clases a mediodía, tu club español por la noche y partido el fin de semana.",
          image: "ws-gallery-02.jpg",
          imageAlt: "Jugadoras de Eture Women's Soccer en el centro de Valencia",
          body: [
            eyebrow("Eture Women's Soccer · La semana"),
            h1("Hecho para deportistas, no para turistas"),
            p("Hola, {{firstName | ¿qué tal?}}"),
            p(
              "Una temporada fuera de casa puede ser muchas cosas. Aquí es una rutina, la misma cada semana, porque eso es lo que hace avanzar a una jugadora.",
            ),
            h2("Una semana normal"),
            rows([
              ["Mañana", "Entrenamiento con el grupo de Eture Women's Soccer, de lunes a viernes, en césped natural y artificial."],
              ["Mediodía", "Clases cinco días a la semana y tu trabajo académico."],
              ["Tarde", "Gimnasio: fuerza y preparación física, individual y en equipo."],
              ["Noche", "Entrenamiento con tu club español."],
              ["Fin de semana", "Partido."],
            ]),
            p(
              "Las jugadoras de High School continúan sus estudios en España junto con los entrenamientos. Admisiones te explicará cómo funciona en tu curso.",
            ),
            h2("De lo que nos ocupamos"),
            list([
              "Habitación compartida en la residencia de Eture en Valencia, tres comidas al día, lavandería y limpieza semanal.",
              "Plaza en un club español de tu nivel, con la ficha y el transfer internacional tramitados por nosotros.",
              "Entrenamientos y partidos grabados en vídeo, un plan de desarrollo personal y una valoración de carrera al final.",
              "Asesoramiento con el visado, seguro médico anual, y servicio médico y fisioterapia en el campus.",
              "Recogida en el aeropuerto de Valencia y transporte a todas las actividades del programa.",
              "Becas universitarias en Estados Unidos a través de Eture Sports Agency, y el camino profesional con nuestra agencia con licencia FIFA.",
            ]),
            button(l("call", "e2-button"), "Habla con admisiones"),
            p(`O ${textLink(l("program", "e2-link"), "mira el programa completo")}.`),
            signature("Admisiones de Eture", "Eture Women's Soccer"),
          ].join("\n"),
        }),
    },
    {
      file: "3-universidad",
      when: "Día 9 · no hizo clic",
      subject: "La universidad no es el plan B",
      pre: "Es una de dos buenas respuestas. Y una temporada en España te ayuda a llegar.",
      html: (l) =>
        branded({
          lang: "es",
          title: "La universidad no es el plan B",
          pre: "Es una de dos buenas respuestas. Y una temporada en España te ayuda a llegar.",
          image: "ws-spain.jpg",
          imageAlt: "Un partido entre dos clubes femeninos españoles",
          body: [
            eyebrow("Eture Women's Soccer · Adónde te puede llevar"),
            h1("La universidad no es el plan B. Es una de dos buenas respuestas."),
            p("Hola, {{firstName | ¿qué tal?}}"),
            p(
              "La pregunta que más nos hacen los padres: ¿un año en España le quita opciones de jugar en la universidad? No. Le da más. Una jugadora que ha competido una temporada española completa llega con más fútbol, más vídeo y una idea más clara de su nivel.",
            ),
            p("Y llevar jugadores al fútbol universitario de Estados Unidos es lo que Eture hace desde hace más de diez años:"),
            stats([
              ["729", "jugadores llevados al fútbol universitario de EE. UU."],
              ["437", "plazas en la División I de la NCAA"],
            ]),
            p(
              "Esas cifras se construyeron en el fútbol masculino. El programa femenino trabaja con el mismo nivel de exigencia, en el mismo campus y con la misma agencia detrás, y el fútbol universitario femenino es el mercado más grande: más de 1.000 programas en la NCAA, más de 340 en División I.",
            ),
            p(
              "Así que la temporada termina con una elección real. Si el fútbol profesional en Europa está al alcance, nuestra agencia con licencia FIFA lo trabaja contigo. Si la universidad es la mejor respuesta, llegas siendo mejor jugadora que la que se habría matriculado al acabar el colegio.",
            ),
            button(l("call", "e3-button"), "Habla con admisiones"),
            p(`O ${textLink(l("program", "e3-link"), "lee cómo funciona el camino")}.`),
            signature("Admisiones de Eture", "Eture Women's Soccer"),
          ].join("\n"),
        }),
    },
    {
      file: "4-fundadores",
      when: "Día 15 · no abrió",
      subject: "Una nota breve de los fundadores",
      pre: "Sin promesas ni garantías. Una temporada de verdad y una primera promoción pequeña.",
      html: (l) =>
        plain({
          lang: "es",
          title: "Una nota breve de los fundadores",
          pre: "Sin promesas ni garantías. Una temporada de verdad y una primera promoción pequeña.",
          body: [
            p("Hola, {{firstName | ¿qué tal?}}"),
            p("Una nota breve de los dos, y no te molestamos más."),
            p(
              "Los dos crecimos en la cantera del Villarreal CF y los dos fuimos a la universidad en Estados Unidos, a Oregon State y a Clemson. Eture existe por lo que nos enseñaron aquellos años: se crece superando la dificultad, no evitándola. Lo llamamos Made in Adversity, y es la cultura de este programa.",
            ),
            p(
              "Por eso te hablamos claro. No ofrecemos falsas promesas ni garantías. Nadie puede prometer un club, ni minutos. Lo que sí podemos ofrecer es una temporada de verdad: entrenamiento diario, un club español, gente del fútbol profesional viéndote jugar y una valoración honesta al final.",
            ),
            p(
              "La primera promoción de Eture Women's Soccer en Valencia, la de la temporada 2027–28, es pequeña a propósito. Está abierta a jugadoras de High School y Gap Year. No es para todo el mundo. Está hecha para las que se comprometen.",
            ),
            p(
              `Si te reconoces ahí, o reconoces a tu hija, responde a este correo o ${textLink(l("call", "e4-link"), "reserva una llamada con admisiones")}.`,
            ),
            signature("Jaime y Ximo Miralles", "Fundadores, Eture Sports"),
          ].join("\n"),
        }),
    },
  ],
};

// --- Salida -----------------------------------------------------------------

const built = [];
for (const [lang, emails] of Object.entries(EMAILS)) {
  mkdirSync(join(HERE, "out", lang), { recursive: true });
  for (const email of emails) {
    const html = email.html((key, content) => link(lang, key, content));
    if (html.includes("\u2014")) throw new Error(`Raya larga en ${lang}/${email.file}`);
    const path = join("out", lang, `${email.file}.html`);
    writeFileSync(join(HERE, path), html);
    built.push({ lang, path, doc: html, ...email });
  }
}

// Vista previa: cada correo en su marco, con asunto, preheader y momento.
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const preview = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8" /><title>Eture Women's Soccer: secuencia</title>
<style>
body{margin:0;padding:32px;background:#ececf0;font-family:Helvetica,Arial,sans-serif;color:#1d1d1f}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:40px 0 16px;text-transform:uppercase;color:#9f1b20}
.row{display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start}
.mail{width:640px;background:#fff;border:1px solid #d8d8de;border-radius:10px;overflow:hidden}
.meta{padding:14px 18px;border-bottom:1px solid #e8e8ed;font-size:13px;line-height:1.5}
.meta b{display:block;font-size:15px}.meta span{color:#6e6e73}
iframe{display:block;width:100%;height:1500px;border:0}
</style></head><body>
<h1>Eture Women's Soccer, founding class</h1>
<p>Secuencia de 4 correos. El pie de baja lo añade el mailer al enviar.</p>
${Object.keys(EMAILS)
  .map(
    (lang) => `<h2>${lang === "en" ? "English" : "Español"}</h2><div class="row">
${built
  .filter((e) => e.lang === lang)
  .map(
    (e) => `<div class="mail"><div class="meta"><span>${esc(e.when)}</span><b>${esc(e.subject)}</b><span>${esc(e.pre)}</span></div><iframe srcdoc="${e.doc.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"></iframe></div>`,
  )
  .join("\n")}
</div>`,
  )
  .join("\n")}
</body></html>
`;
writeFileSync(join(HERE, "preview.html"), preview);

console.log(built.map((e) => `${e.path}  ·  ${e.subject}`).join("\n"));
