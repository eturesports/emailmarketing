/**
 * Eture ID Summer Camp 2027: newsletter campaign, five weekly emails.
 *
 * The copy lives here once; `build.mjs` turns it into the HTML the campaign
 * editor takes and the plain-text alternative.
 *
 * Inline markup in paragraphs: **bold**, [text](url). A paragraph that is an
 * array is a run of one-line sentences, set with line breaks.
 *
 * Rules this copy keeps (see ../../docs/copywriting/guia-eture.md):
 * - No em dash anywhere. The business reads it as machine-written.
 * - No promise of a scholarship, a roster spot or a result.
 * - Every fact is from the live camp page or the operations database
 *   (checked 9 Dec 2026). Lines marked VERIFY in CHECKLIST.md need a human.
 */

export const LINKS = {
  camp: "https://www.eturesports.com/programs/eture-id-camp",
  landing: "https://www.eturesports.com/lp/summer-camp",
  catalog: "https://www.eturesports.com/programs/eture-id-camp#catalog",
  call: "https://firstcall-eturesports.youcanbook.me/",
};

/** The same P.S. closes every email: a fixed anchor, repeated on purpose. */
export const PS =
  "P.S. Places open in a single intake and the squad is capped. When it fills, the camp closes. Dates, what is included and the application are [here](" +
  LINKS.camp +
  ").";

/** Two voices: a person writes, the team stands behind it. */
export const SIGNATURE = {
  name: "[NOMBRE Y APELLIDO]",
  role: "[Cargo], Eture Sports",
  team: "and the whole Eture team in Vinaròs",
};

export const EDITION = [
  ["Edition", "6th · Summer 2027"],
  ["Dates", "Mon 28 June to Fri 16 July 2027 (18 nights)"],
  ["Extension", "Optional, two more weeks, to Fri 30 July"],
  ["Where", "Vinaròs, on Spain's Mediterranean coast"],
  ["Who", "Players in 9th, 10th and 11th grade"],
];

export const emails = [
  // ───────────────────────────── 1 ─────────────────────────────
  {
    slug: "01-isaac",
    week: 1,
    subject: "He came back for a second summer",
    subjectB: "Why Isaac flew back to Spain",
    preheader:
      "Most kids go to a camp once. Isaac came twice. Today he plays at Northwestern.",
    eyebrow: "Eture ID Summer Camp · Letter 1 of 5",
    title: "The kid who came back",
    body: [
      "Hi {{firstName | there}},",
      [
        "Most kids go to a summer camp once.",
        "They get the shirt, the photos, a few new friends.",
        "Then they fly home and the camp becomes a memory.",
      ],
      "Isaac Rosenthal came to Vinaròs, on the Spanish coast.",
      "**And the next summer, he came back.**",
      "Not for the beach, although the beach is right there. He came back because something happened in those three weeks that he wanted more of. Two sessions a day. Spanish coaches who did not care what his club ranking was back home, only what he did with the ball that morning.",
      "After his second summer he stayed with us for a gap year in Spain.",
      "Today he is on the roster at **Northwestern University. NCAA Division I.**",
      "I am not going to tell you the camp got him there. Isaac got himself there. What the camp gave him was the first look: at how football is taught in Spain, at living away from home, at what the next level actually asks of a player.",
      "At Eture we describe our work in three verbs: identify potential, build character, produce talent. The ID Summer Camp is the first one. Three weeks in Spain for 9th, 10th and 11th graders, where we get to know your player, and your player gets to know us. **Come and develop. Get identified.**",
      "Once a week, until the squad is full, I will write to you about it. What a day there looks like. The hard parts no brochure mentions. The questions parents ask us most. If that is not for you, the link to unsubscribe is at the bottom, and no hard feelings.",
    ],
    box: { title: "The 2027 edition", rows: EDITION },
    cta: { label: "See the camp", url: LINKS.camp },
  },

  // ───────────────────────────── 2 ─────────────────────────────
  {
    slug: "02-un-dia",
    week: 2,
    subject: "A Tuesday in Vinaròs",
    subjectB: "What your player's day looks like in Spain",
    preheader:
      "Two sessions, one Spanish class and the Mediterranean down the road.",
    eyebrow: "Eture ID Summer Camp · Letter 2 of 5",
    title: "A Tuesday in Vinaròs",
    body: [
      "Hi {{firstName | there}},",
      "Last week I told you about Isaac. This week, instead of telling you what the camp is, let me walk you through one ordinary day of it.",
      "**Morning.** The first session starts before the heat does. Professional-level grass and a Spanish coach. Nobody runs laps for the sake of it. Every drill has a question inside it: where is the space, who is free, what happens if you take one more touch?",
      "Your player will hear the word **“pausa”** a lot. It means: slow down, look, then play. It is the first thing Spanish football teaches and the last thing most players learn.",
      "**Midday.** Lunch together. Then the hottest hours of a Spanish July, which is when the whole town slows down. So do we.",
      "**Afternoon.** Spanish class with local teachers. Not a language course, an introduction: enough to order food, joke with a teammate, and understand what the coach just shouted. Then the second session.",
      "**Evening.** The sea. Vinaròs is a fishing town on the Mediterranean, and at this hour the whole squad tends to end up by the water.",
      "Some days there is a match instead: friendlies between the squad and against local clubs. Every one of them is filmed, which means your player goes home with footage of themselves competing in Spain, with Eture's name on it.",
      "And on free days: Valencia, Barcelona, the coast around them.",
      "Then you do it again. For three weeks.",
      "By the second week something changes. Players stop asking what the drill is for. They start seeing it.",
      "We have a name for that: **embrace the standard**. It is not punishment, it is preparation. The next level has a standard, and three weeks is long enough to feel what it is.",
      "The full daily schedule, the facilities and the pricing are in the program catalog. Ask for it and it lands in your inbox.",
    ],
    box: {
      title: "What a day holds",
      rows: [
        ["Training", "Double sessions, ETURE Spanish Methodology"],
        ["Matches", "Friendlies in-squad and against local clubs, filmed"],
        ["Classes", "Introductory Spanish with local teachers"],
        ["Trips", "Vinaròs, Valencia, Barcelona and around"],
      ],
    },
    cta: { label: "Request the catalog", url: LINKS.catalog },
  },

  // ───────────────────────────── 3 ─────────────────────────────
  {
    slug: "03-malas-noticias",
    week: 3,
    subject: "Bad news first",
    subjectB: "What we leave out of the brochure",
    preheader:
      "Three hard things about the camp, and who it is not for.",
    eyebrow: "Eture ID Summer Camp · Letter 3 of 5",
    title: "Bad news first",
    body: [
      "Hi {{firstName | there}},",
      "Every camp shows you the sunset photos. Fair enough, we have those too.",
      "Today I want to tell you the other part, because you will find out anyway and I would rather you heard it from me.",
      "**One: it is hot.** July on the Spanish coast is July on the Spanish coast. We train around the heat, we hydrate, we rest when the town rests. But your player will sweat more than they ever have on a pitch.",
      "**Two: the training is hard.** Two sessions a day, for three weeks. Around day four, most players hit a wall. Legs heavy, head full. That is normal. What they do on day five is the interesting part.",
      "**Three: nobody here knows who they are.** Back home your player might be the captain, the one with the trophies, the name every coach in the league knows. In Vinaròs that resets to zero. For some players that is uncomfortable. For most, it is the first time they find out what they are worth without the reputation.",
      "Our motto is **Made in Adversity**. It is not a slogan for a shirt. It is what happens on day five.",
      "So let me be clear about who this camp is not for.",
      [
        "It is not for a player who wants a holiday with a ball.",
        "It is not for a family looking for a guaranteed scholarship. Nobody can promise that. If someone does, walk away.",
        "And it is not for a player who is only coming because their parents want them to.",
      ],
      "It is for a 9th, 10th or 11th grader who wants to know, honestly, how good they are and what the next step asks of them. And who is willing to be uncomfortable for three weeks to find out.",
      "If your player is reading over your shoulder, here are two questions for them. They are the same two we ask on every first call. **What do you want? And what are you willing to do for it?**",
      "If the answers come quickly, the application takes a few minutes. Fill it in properly: it is the first thing our staff reads about them.",
      "Not for everyone. Built for the committed.",
    ],
    cta: { label: "Apply for the 2027 camp", url: LINKS.camp },
  },

  // ───────────────────────────── 4 ─────────────────────────────
  {
    slug: "04-dos-jugadores",
    week: 4,
    subject: "Two players, same level",
    subjectB: "The questions parents ask us most",
    preheader:
      "Same club, same talent. Two years later, two very different emails.",
    eyebrow: "Eture ID Summer Camp · Letter 4 of 5",
    title: "Two players, same level",
    body: [
      "Hi {{firstName | there}},",
      "Picture two sixteen-year-olds. Same club, same position, same level. Both dream of playing college soccer. Both have parents who would do anything to help.",
      "Two years later, one of them is on a college roster.",
      "The other is still emailing coaches who never write back.",
      "What was the difference? Usually not talent. We have placed more than 700 players in US colleges since 2015, and when we look back, the ones who made it tend to have three things the others did not:",
      "**Footage with context.** Not a highlight reel from a local tournament, but matches against good opposition, in a setting a college coach recognises.",
      "**Someone credible who has seen them play** and can say so.",
      "**Proof they can live away from home.** Coaches recruit people, not just players.",
      "The ID Summer Camp gives your player a first, real version of all three. And since you are the one deciding, here is how the work is split.",
      "**Our part** is the environment, the coaching, the footage and, when the level is there, putting your player in front of the right people. **Your player's part** is to earn that level. **The college coach** decides who they recruit. Nobody else does, and nobody honest will tell you otherwise.",
      "Talent gets a player noticed. Character takes them further.",
      "This is the letter for parents, so here are the questions you ask us most.",
    ],
    faq: [
      [
        "Who looks after them?",
        "Our staff, the whole time. Accommodation, transport and insurance are included, and we pick players up and drop them off at Barcelona, Castellón or Valencia airport.",
      ],
      [
        "Do they need to speak Spanish?",
        "No. Coaching works in English, and the camp includes introductory Spanish classes with local teachers.",
      ],
      [
        "Will college coaches be watching?",
        "Not at the camp, and we will not pretend otherwise. College coaches see our players every February at the Eture Showcase in Valencia. The camp is how your player meets the program that takes players there, and the footage and the staff's reference go with them.",
      ],
      [
        "Does it commit us to the gap year?",
        "No. Many camp players go home and carry on with high school. Some, like Isaac, come back for a gap year. That is a separate decision for later.",
      ],
      [
        "And if the soccer goal changes later?",
        "Then they still come home with something: some Spanish, friends from other states and countries, three weeks of living away from home and a clear idea of what the next level asks. The result is what happens. The outcome is who they become.",
      ],
      [
        "How much is it?",
        "The price, and exactly what it includes, are in the catalog. It is all-inclusive, so there are no surprises in Spain.",
      ],
    ],
    after: [
      "If your question is not here, the fastest way is a short call. Fifteen minutes, no pressure, and you will know whether the camp makes sense for your player.",
    ],
    cta: { label: "Book a call", url: LINKS.call },
  },

  // ───────────────────────────── 5 ─────────────────────────────
  {
    slug: "05-es-para-el",
    week: 5,
    subject: "Is the camp for your player?",
    subjectB: "One honest answer",
    preheader:
      "Four questions, four honest answers. And Hussein's story, in his own words.",
    eyebrow: "Eture ID Summer Camp · Letter 5 of 5",
    title: "Is it for your player?",
    body: [
      "Hi {{firstName | there}},",
      "This is the last letter about the 2027 camp. So let me make it simple.",
      "**Is the ID Summer Camp for a player who wants a summer holiday in Spain?** No. There are better holidays. This one has two sessions a day.",
      "**Is it for a senior who has already committed to a college?** Probably not. The camp is built for 9th, 10th and 11th graders, the years when what you do still changes where you end up.",
      "**Is it for a player whose family wants a scholarship promised in writing?** No. Nobody honest can promise that.",
      "**Is it for a player who wants to find out how good they really are, away from home, against Spanish football?**",
      "Yes.",
      "Talent opens the conversation. Character decides the fit. That is why the application asks about both, and why it works both ways: we choose players, and families choose us.",
      "Hussein Abdulaziz was that player. He came to the ID Summer Camp, stayed with us for a gap year, and today plays at Tyler Junior College in Texas. He tells it better than I can, in his own words, in a short video [on this page](" +
        LINKS.landing +
        ").",
      "His path did not end at the camp. It started there.",
      "I am not going to send you a countdown or a “last chance” email. The camp has a real limit: one intake and a small squad, and when it is full it closes until 2028. Your player's dream has no deadline. It needs a pathway, and this is a good place to start one.",
      "One last question, for your player this time. Twenty years from now, would you rather wonder how good you could have been, or know?",
      "If the answer is know, apply now.",
    ],
    box: { title: "The 2027 edition", rows: EDITION },
    cta: { label: "Apply now", url: LINKS.camp },
  },
];
