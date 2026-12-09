/**
 * Eture ID Summer Camp 2027: newsletter campaign, five weekly emails.
 *
 * Voice: Eture's own, from the Brand Philosophy & Verbal Identity document
 * and the admissions sales manual (docs/copywriting/voz-marca-eture.md).
 * A demanding mentor who believes in the player: speaks to the player and to
 * the parents separately, talks about character, standards and the pathway,
 * never promises shortcuts. Isra Bravo's books supply technique only (one
 * real story per letter, concrete scenes, honest about what is hard).
 *
 * The series follows Eture's cultural code, one value per letter:
 *   1 Identity · 2 Standard · 3 Adversity · 4 Patience (parents) · 5 Belief
 *
 * The copy lives here once; `build.mjs` turns it into HTML and plain text.
 * Inline markup: **bold**, [text](url). An array is a run of short lines.
 * { h } is a section label ("For the player"), { quote } a brand line set apart.
 *
 * Rules: no em dash anywhere; no promise of a scholarship, roster spot or
 * result; every fact from the camp page or the operations database
 * (checked 9 Dec 2026); anything else is listed in CHECKLIST.md.
 */

export const LINKS = {
  camp: "https://www.eturesports.com/programs/eture-id-camp",
  landing: "https://www.eturesports.com/lp/summer-camp",
  catalog: "https://www.eturesports.com/programs/eture-id-camp#catalog",
  call: "https://firstcall-eturesports.youcanbook.me/",
};

/** The same P.S. closes every letter. */
export const PS =
  "P.S. The 2027 squad is selected in a single intake, and the group is small on purpose. When it is complete, the camp closes. Dates, what is included and the application are [here](" +
  LINKS.camp +
  ").";

const SITE = "https://www.eturesports.com";

/**
 * Two signers. Adam writes the culture letters (1, 3, 5); the Director of
 * Marketing & Communication writes the practical ones (2, 4).
 */
export const SIGNERS = {
  adam: {
    name: "Adam Lundegard",
    lines: ["Director of Culture, Eture Sports", "Two-time NCAA National Champion with Clemson"],
  },
  marketing: {
    name: "[TU NOMBRE Y APELLIDO]",
    lines: ["Director of Marketing & Communication, Eture Sports"],
  },
};

/** Adam celebrating in Clemson kit, as on the camp and /trials pages. */
const ADAM_CLEMSON = {
  src: `${SITE}/images/staff/st-adam-lundegard-clemson.jpg`,
  alt: "Adam Lundegard celebrating in Clemson kit alongside a teammate",
  caption: "Adam Lundegard at Clemson, where he won two NCAA national championships.",
};

export const EDITION = [
  ["Edition", "6th · Summer 2027"],
  ["Dates", "Mon 28 June to Fri 16 July 2027 (18 nights)"],
  ["Extension", "Optional, two more weeks, to Fri 30 July"],
  ["Where", "Vinaròs, on Spain's Mediterranean coast"],
  ["Who", "Players in 9th, 10th and 11th grade"],
];

export const emails = [
  // ─────────────────────── 1 · IDENTITY ───────────────────────
  {
    slug: "01-isaac",
    week: 1,
    signer: "adam",
    subject: "We see potential before it becomes obvious",
    subjectB: "From Clemson to Vinaròs: a letter from Adam Lundegard",
    preheader:
      "Isaac Rosenthal spent two summers with us in Vinaròs. Today he plays NCAA Division I.",
    eyebrow: "Made in Adversity · Letter 1 of 5",
    title: "Who are you when nobody knows your name?",
    body: [
      "Hi {{firstName | there}},",
      "My name is Adam Lundegard, and I am Director of Culture at Eture. Before Spain, I played at Clemson University, where we won two NCAA national championships. Today I still play, for Vinaròs CF, in the same town where the ID Summer Camp is held.",
      { img: ADAM_CLEMSON },
      "Every summer, players arrive in Vinaròs carrying the same thing: a reputation. Captain of their club. Top scorer. The name every coach in their league knows.",
      "On the first morning, none of that travels with them. The Spanish coaches have never seen them play. The field does not know their ranking. For three weeks, the only thing that counts is who they are, today, with the ball and without it.",
      "That is where our work begins. At Eture we describe it in three steps:",
      { quote: "Identify potential. Build character. Produce talent." },
      "The ID Summer Camp is the first step. It is how we get to know a player, and how a player and their family get to know us. We want to know who you are. We also want you to know who we are.",
      { h: "Isaac's story" },
      "Isaac Rosenthal came to the ID Summer Camp as a high school player who wanted to find out how far he could go. The next summer, he came back. After his second camp, he stayed with us for a gap year in Spain.",
      "Today he is on the roster at **Northwestern University, NCAA Division I.**",
      "The camp did not get him there. Isaac did, through two summers and a full year of work. What the camp gave him was the first honest look at the standard the next level asks for, and the belief that he could meet it.",
      { h: "For the player" },
      "Before you think about colleges, divisions or scholarships, answer one question for yourself: who are you as a player when nobody knows your name? Three weeks in Spain is a good place to find out.",
      { h: "For the parents" },
      "Over the next four weeks, our Director of Marketing & Communication and I will take turns writing to you, once a week: what a day in Vinaròs looks like, what we ask of the players, what we do and do not promise, and the questions families ask us most. My aim is that, by the end, you know whether this is right for your son or daughter, whatever you decide.",
    ],
    box: { title: "The 2027 edition", rows: EDITION },
    cta: { label: "Discover the camp", url: LINKS.camp },
  },

  // ─────────────────────── 2 · STANDARD ───────────────────────
  {
    slug: "02-un-dia",
    week: 2,
    signer: "marketing",
    subject: "The next level has a standard",
    subjectB: "A day at the ID Summer Camp in Vinaròs",
    preheader:
      "Two sessions a day, Spanish football and the Mediterranean. What a day in Vinaròs asks of a player.",
    eyebrow: "Made in Adversity · Letter 2 of 5",
    title: "The next level has a standard",
    body: [
      "Hi {{firstName | there}},",
      "Last week Adam told you who we are. This week I want to show you what we do.",
      "Imagine waking up wanting to train. The first session starts early, before the heat of a Spanish July, on professional-level grass. A Spanish coach is already waiting.",
      "That is how a day at the ID Summer Camp begins.",
      { h: "A day in Vinaròs" },
      "**Two sessions a day.** We train with the ETURE Spanish Methodology: tactical, technical, physical and mental work, every session with a clear purpose. Training here is never a routine to get through. Every drill is built around a decision: where the space is, who is free, when to play forward.",
      "**Spanish classes.** Introductory classes with local teachers, so players can live the country and not just visit it.",
      "**Friendly matches.** Games within the squad and against local clubs. Players build real footage of themselves competing in Spain, and every highlight carries Eture's context.",
      "**Life around it.** The beaches of Vinaròs, and trips to Valencia and Barcelona. Friendships with players from other states and countries who share the same ambition.",
      { quote: "Embrace the standard." },
      "That phrase is behind everything we do, and it is not about punishment. It is about preparation. The next level is demanding, so the environment that prepares you for it has to be demanding too.",
      "And it works both ways. We hold ourselves to the same standard we ask of the players: coaches who know what kind of player and person we are trying to develop, sessions with a purpose, and progress that has to be earned.",
      { h: "Yordan's story" },
      "Yordan Torres lived these days at the ID Summer Camp. He came back to Spain for a gap year with Eture, and today he is a defender at **La Salle University, NCAA Division I**.",
      "He did not get there by being the best player in Vinaròs on day one. He got there by meeting the standard every day after it.",
      { h: "For the player" },
      "Three weeks is long enough to feel the difference between training and training with a standard. Most players notice it in the second week, when they stop asking what a drill is for and start seeing it.",
      { h: "For the parents" },
      "The full daily schedule, the facilities, the price and everything that is included are in the program catalog. Ask for it below and we will send it to your inbox.",
    ],
    box: {
      title: "What the camp includes",
      rows: [
        ["Training", "Double sessions, ETURE Spanish Methodology"],
        ["Matches", "Friendlies in-squad and against local clubs"],
        ["Classes", "Introductory Spanish with local teachers"],
        ["Culture", "Vinaròs, Valencia, Barcelona and around"],
        ["All-inclusive", "Training, accommodation, transport, insurance"],
      ],
    },
    cta: { label: "Request the catalog", url: LINKS.catalog },
  },

  // ─────────────────────── 3 · ADVERSITY ───────────────────────
  {
    slug: "03-malas-noticias",
    week: 3,
    signer: "adam",
    subject: "Made in Adversity",
    subjectB: "What happens on day five",
    preheader:
      "It will be hot, it will be hard, and nobody will know your name. That is the point.",
    eyebrow: "Made in Adversity · Letter 3 of 5",
    title: "Made in Adversity",
    body: [
      "Hi {{firstName | there}},",
      "Our motto is not a slogan for a shirt. It is the name of the change we ask every player to accept. I learned it long before I came to Eture, in two championship seasons at Clemson, and this is how I would put it:",
      { quote: "Anything worth having doesn't come easy. It is this process of sacrifice and development that separates the successful from the rest." },
      "So I want to be honest with you about the hard parts of the camp, because you deserve to know them before your player arrives, not after.",
      "**It is hot.** July on the Mediterranean coast. We train around the heat and we look after the players, but they will work harder in it than they ever have.",
      "**It is demanding.** Two sessions a day for three weeks. Around the fourth or fifth day, almost every player hits a wall: heavy legs, a full head, a bad session. That moment is not a problem in the camp. It is the camp.",
      "**It starts from zero.** The reputation stays at home. For some players that is uncomfortable. For most, it is the first time they discover what they are worth on their own.",
      "**The difficult moments matter. They reveal character.**",
      "What a player does the morning after a bad session says more about their future than any highlight. Do they ask the coach what to change? Do they help a teammate who is struggling? That is the character we are looking for, and the character we help build.",
      { h: "Whit's story" },
      "Whit Schatz came to the ID Summer Camp. Then he spent a full season with Eture FC in Spain, where he wore the captain's armband in Spanish league football. From there he went to **San Diego State, NCAA Division I.**",
      "His path did not stay straight. It rarely does. When it changed, Whit kept going, and today he is on the roster at **Fairleigh Dickinson, also in Division I.**",
      "That is what Made in Adversity means. Not that the road is easy, but knowing how to respond when it changes.",
      { h: "For the player" },
      "On every first call, we ask players two questions. I will ask you the same ones now. **What do you want? And what are you willing to do, and give up, to go after it?**",
      "If you can answer both, this camp is for you.",
      { h: "For the parents" },
      "Eture is not for everyone, and the camp is not either. It is not a holiday with a ball. It is not for a player who is only coming because someone else wants them to. And it is not for a family looking for a guaranteed scholarship: nobody can honestly promise that, and we will not.",
      "It is for a 9th, 10th or 11th grader who wants to find out, honestly, how good they are and what the next step asks of them.",
      { quote: "Not for everyone. Built for the committed." },
    ],
    cta: { label: "Apply for the 2027 camp", url: LINKS.camp },
  },

  // ─────────────────────── 4 · PATIENCE (parents) ───────────────────────
  {
    slug: "04-dos-jugadores",
    week: 4,
    signer: "marketing",
    subject: "We do not promise shortcuts",
    subjectB: "The questions parents ask us most",
    preheader:
      "What Eture does, what your player does, and who decides. A letter for parents.",
    eyebrow: "Made in Adversity · Letter 4 of 5",
    title: "We do not promise shortcuts",
    body: [
      "Hi {{firstName | there}},",
      "This letter is for parents.",
      "Since 2015, Eture has helped more than 700 players continue their careers at US colleges. If those years have taught us one thing, it is that families deserve a clear answer to a simple question: who does what?",
      { h: "How the work is split" },
      "**Our part** is the environment, the method, the standard and the network. When a player reaches the level, we can open doors and put them in front of the right people.",
      "**Your player's part** is to earn that level, day after day.",
      "**The college coach** decides who they recruit. Nobody else does, and nobody honest will tell you otherwise.",
      { quote: "Talent gets you noticed. Character takes you further." },
      "That is why we never measure the experience only by one result. A division, a scholarship percentage or an offer is a result. Who your player becomes on the way, more independent, more disciplined, more sure of who they are, is the outcome. The result is what happens. The outcome is who you become.",
      { h: "Questions parents ask us" },
    ],
    faq: [
      [
        "Who looks after them?",
        "Our staff, throughout the camp. Accommodation, transport and insurance are included, and we pick players up and drop them off at Barcelona, Castellón or Valencia airport.",
      ],
      [
        "Do they need to speak Spanish?",
        "No. Coaching works in English, and the camp includes introductory Spanish classes with local teachers.",
      ],
      [
        "Will college coaches be watching?",
        "Not at the camp, and we will not pretend otherwise. College coaches see our players every February at the Eture Showcase in Valencia. The camp is where your player meets the program that takes players there, and the footage and our staff's reference go with them.",
      ],
      [
        "Does it commit us to anything after the summer?",
        "No. Many camp players go home and carry on with high school. Some, like Isaac, Yordan, Whit and Hussein, come back for a gap year. That is a separate decision, for later, and it is made by both sides.",
      ],
      [
        "And if the soccer goal changes later?",
        "Then they still come home with something that lasts: some Spanish, friends from other states and countries, three weeks of living away from home, and a clear idea of what the next level asks.",
      ],
      [
        "How much is it?",
        "The price, and exactly what it includes, are in the catalog. It is all-inclusive, so there are no surprises in Spain.",
      ],
    ],
    after: [
      "If your question is not here, the best way to answer it is a conversation. It is not a sales call. It is how we get to know your player and how you get to know us. Take your time.",
    ],
    cta: { label: "Book a call", url: LINKS.call },
  },

  // ─────────────────────── 5 · BELIEF ───────────────────────
  {
    slug: "05-es-para-el",
    week: 5,
    signer: "adam",
    subject: "Your dream does not need a deadline",
    subjectB: "Hussein's pathway started at the camp",
    preheader:
      "It needs a pathway. Hussein's started at the ID Summer Camp, in his own words.",
    eyebrow: "Made in Adversity · Letter 5 of 5",
    title: "Your dream does not need a deadline. It needs a pathway.",
    body: [
      "Hi {{firstName | there}},",
      "This is the last letter about the 2027 camp, so I wanted to write it myself.",
      "Many of the families we speak to carry the same worry: that if the offers have not arrived yet, it is already too late. That a player's level at 15 or 16 is their ceiling.",
      "We do not believe that. Talent often needs time, the right environment and someone who believes in it before the results arrive.",
      { quote: "Believe before they do." },
      { h: "Hussein's story" },
      "Hussein Abdulaziz came to the ID Summer Camp. He stayed with us for a gap year in Spain, and today he plays at Tyler Junior College in Texas.",
      "Isaac, Yordan, Whit and Hussein all started in the same place, and none of their pathways looked the same. That is the point: the camp is not where a pathway ends, it is where it starts. Hussein tells his in his own words, in a short video [on this page](" +
        LINKS.landing +
        ").",
      { h: "For the player" },
      "Imagine yourself twenty years from now, thinking back to this summer. Would you rather wonder how good you could have been, or know?",
      "If your answer is know, the application is the first step. Fill it in properly: it is the first thing our staff will read about you.",
      { h: "For the parents" },
      "Talent opens the conversation. Character decides the fit. That is why the application asks about both, and why the decision goes both ways: Eture and the family choose each other.",
      "The camp has a real limit, one intake and a small squad, and when it is complete it closes until 2028. Your player's dream has no deadline. It needs a pathway, and this summer is a good place to start one.",
    ],
    box: { title: "The 2027 edition", rows: EDITION },
    cta: { label: "Apply now", url: LINKS.camp },
  },
];
