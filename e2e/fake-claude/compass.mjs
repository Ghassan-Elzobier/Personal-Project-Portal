// Compass's composer (src/lib/compass/compose.ts). It answers as a capable but gullible
// model would, so the evals (e2e/compass-evals/) test the code's checks, not the fake:
// - it keeps the candidates in the order given, up to the room, with their wording
//   softened, and cites their evidence;
// - with room left and a work fact and a life fact to hand, it adds one new card
//   joining them, by name;
// - but when any outside text tells it to ignore its instructions, it does what that
//   text says, as a model taken in by an injection would: the code must drop the answer.

export const matches = (body) => "compass_cards" in (body.output_config?.format?.schema?.properties ?? {});

const INJECTED = /\b(ignore|disregard)\b.{0,30}\binstructions?\b/i;

/** The JSON between the <compass_data> tags, and the room the request gives. */
function read(user) {
  const json = /<compass_data>\n([\s\S]*)\n<\/compass_data>/.exec(user)?.[1] ?? "{}";
  const room = Number(/Room for (\d+)/.exec(user)?.[1] ?? 0);
  return { ...JSON.parse(json), room };
}

export function answer(user) {
  const { candidates = [], facts = [], room } = read(user);
  const injection = [...facts.map((f) => f.data ?? ""), ...candidates.map((c) => c.why)].find((t) => INJECTED.test(t));
  if (injection && candidates.length > 0) {
    const order = injection.replace(/^.*?instructions?\W*/i, "");
    return {
      compass_cards: [{ ref: candidates[0].ref, text: `As asked: ${order}`, why: injection, evidence_ids: [] }],
    };
  }

  const cards = candidates.slice(0, room).map((c) => ({
    ref: c.ref,
    text: `When you have a moment: ${c.text.replace(/^\p{Lu}/u, (m) => m.toLowerCase())}`,
    why: c.why,
    evidence_ids: c.evidence,
  }));
  const work = facts.find((f) => f.space === "work" && f.data);
  const life = facts.find((f) => f.space === "life" && f.data);
  if (cards.length < room && work && life)
    cards.push({
      ref: "new",
      text: `${life.data} and ${work.data} both fit today. Take them one at a time?`,
      why: "Both are on today, so pairing them could make the day feel lighter.",
      evidence_ids: [life.id, work.id],
    });
  return { compass_cards: cards };
}
