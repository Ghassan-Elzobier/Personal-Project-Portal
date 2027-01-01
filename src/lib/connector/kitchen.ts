import "server-only";
import { err, ok, type Json, type Tool } from "../mcp/tool";
import { heldNow, type CupboardEdit } from "../life/cupboard-edit";
import type { Unit } from "../life/ingredients";
import { asLeftover } from "../life/leftovers";
import { loadLife } from "../life/load";
import { recipe } from "../life/recipes";
import * as ops from "../portal/life";

// The kitchen put right by Claude, from what the owner says is there: the cupboard,
// fridge and freezer's food and staples, and the cooked portions. Reading it is
// get_kitchen and get_life_day (life.ts). Writes go through the same operations as
// the Kitchen page's buttons.

const STATUS = { in: "have", low: "low", out: "out" } as const;

const toEdit = (x: Json): CupboardEdit => ({
  item: String(x.item),
  ...(typeof x.amount === "number" ? { amount: x.amount } : {}),
  ...(typeof x.unit === "string" ? { unit: x.unit as Unit } : {}),
  ...(x.good_until === null || typeof x.good_until === "string" ? { goodUntil: x.good_until } : {}),
  ...(x.frozen === true ? { frozen: true } : {}),
  ...(typeof x.status === "string" ? { status: STATUS[x.status as keyof typeof STATUS] } : {}),
});

export const KITCHEN_TOOLS: Tool[] = [
  {
    name: "update_cupboard",
    title: "Correct what is in the cupboard, fridge and freezer",
    description:
      "Set what the owner really has in, as the Cupboard tab's Edit and Have, Low, Out do: for 'no onions left', 'I have 200 g of butter', 'the milk is new', 'we're out of honey', or a whole stock check in one call. Read get_kitchen first and use its names; an item not in stock can be added by its name. Each item says what is left now, not the change. amount is all that is left, in unit, which must be the item's own (g, ml, or each for things counted; garlic in cloves, ten to a bulb); 0 means none left or thrown away. Fewer than recorded comes off the pack that goes off first and the rest keeps its dates. good_until or frozen: true moves all of it: fresh food that is new or more than recorded needs one of them, and good_until can be no later than a pack bought today would keep. Tins and jars have a date only once opened: good_until null says they are sealed. Staples (cupboard.staples) take only status. All the items are saved, or none when one is wrong. The reply gives each item before and after, so a mistake can be set back. When the owner's amount is a guess, say what you put down. Not for a shop or a cook: the Kitchen page ticks a shop off, and log_cook takes out what a cook used.",
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          minItems: 1,
          maxItems: 60,
          description: "Each item to correct, once.",
          items: {
            type: "object",
            properties: {
              item: { type: "string", minLength: 1, maxLength: 80, description: "Its name, as in get_kitchen." },
              amount: {
                type: "number",
                minimum: 0,
                maximum: 50000,
                description: "How much is left in all; 0 for none.",
              },
              unit: {
                type: "string",
                enum: ["g", "ml", "each"],
                description: "The unit of amount; needed unless it is 0.",
              },
              good_until: {
                type: ["string", "null"],
                pattern: "^\\d{4}-\\d{2}-\\d{2}$",
                description: "The last day it is good, YYYY-MM-DD; null for a sealed tin or jar.",
              },
              frozen: {
                type: "boolean",
                description: "true when it is in the freezer; give good_until for the fridge.",
              },
              status: { type: "string", enum: ["in", "low", "out"], description: "For a staple only." },
            },
            required: ["item"],
            additionalProperties: false,
          },
        },
      },
      required: ["items"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async run(args, { base }) {
      const done = await ops.editCupboard((args.items as Json[]).map(toEdit));
      if (done.error !== undefined) return err(done.error);
      const after = await loadLife();
      return ok({
        updated: done.before.map(({ item, name, held }) => ({
          name,
          before: held,
          ...(after.error === undefined ? { now: heldNow(after.state.stock, item, after.state.today) } : {}),
        })),
        page: `${base}/life/kitchen?tab=cupboard`,
      });
    },
  },
  {
    name: "update_cooked_food",
    title: "Correct cooked portions in the fridge or freezer",
    description:
      "Set how many portions are left of something cooked, or move it between fridge and freezer, as the Kitchen's Cooked food buttons do: for leftovers thrown away (portions_left 0), given away or miscounted. Take batch from get_life_day's kitchen or get_kitchen's cooked_food. Only bin what the owner says is gone. A portion the owner ate is log_meal, with from_batch when it wasn't the plan, so the day counts it. Only food still in date should go in the freezer. The reply gives the batch before and after; the same call sets it back.",
    inputSchema: {
      type: "object",
      properties: {
        batch: { type: "string", pattern: "^\\d{1,20}$", description: "batch of some cooked food in get_kitchen." },
        portions_left: { type: "integer", minimum: 0, maximum: ops.MOST_PORTIONS, description: "Portions left now." },
        where: { type: "string", enum: ["fridge", "freezer"], description: "Where it is now." },
      },
      required: ["batch"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async run(args, { base }) {
      const left = typeof args.portions_left === "number" ? args.portions_left : null;
      const where = args.where === "fridge" || args.where === "freezer" ? args.where : null;
      if (left === null && where === null) return err("Give portions_left, where, or both.");
      const read = async () => {
        const loaded = await loadLife();
        if (loaded.error !== undefined) return { error: loaded.error };
        const b = loaded.state.batches.find((x) => x.gid === args.batch);
        const r = b ? recipe(b.recipe) : undefined;
        if (!b || !r) return { error: "No such cooked food. Take batch from get_kitchen's cooked_food." };
        const x = asLeftover(b, r);
        return { name: r.name, made: b.portions, held: { portions_left: x.left, where: x.where, eat_by: x.eatBy } };
      };
      const before = await read();
      if (before.error !== undefined) return err(before.error);
      if (left !== null && left > before.made)
        return err(`${before.name} made ${before.made} portions, so no more than that can be left.`);
      const done = await ops.setBatch(String(args.batch), left, where);
      if (done.error !== undefined) return err(done.error);
      const after = await read();
      return ok({
        recipe: before.name,
        before: before.held,
        ...(after.error === undefined ? { now: after.held } : {}),
        page: `${base}/life/kitchen?tab=fridge`,
      });
    },
  },
];

export const KITCHEN_INSTRUCTIONS =
  "When the owner says what food they have, ran out of or threw away, put the kitchen right yourself: get_kitchen, then update_cupboard for ingredients and staples, and update_cooked_food for cooked portions.";
