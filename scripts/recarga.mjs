/** Recarga 5–6: rola o d6 no começo do turno, quando o dnd5e está configurado para não rolar. */
import { MOD, estaCaido, lerReceita } from "./comum.mjs";

const temRecarga = (uses) => !!uses?.recovery?.some((r) => r.period === "recharge");

/** O uso pode estar no item ou na atividade. */
const comRecarga = (actor) => actor.items.contents
  .flatMap((item) => [item, ...(item.system.activities ?? [])])
  .filter((d) => temRecarga(d.system?.uses ?? d.uses));

/** Rola uma vez por rodada, mesmo que o mestre volte o turno. Só o mestre vê: recarga é informação dele. */
export async function rolarRecargas(combatant) {
  const { actor, combat } = combatant ?? {};
  if (!lerReceita(actor) || !actor.system.isNPC || estaCaido(actor)) return;
  if (game.settings.get("dnd5e", "autoRecharge") !== "no") return;
  const lista = comRecarga(actor);
  if (!lista.length || combatant.getFlag(MOD, "recarga") === combat.round) return;
  await combatant.setFlag(MOD, "recarga", combat.round);
  for (const doc of lista) {
    if ((doc.system?.uses ?? doc.uses).spent > 0) {
      await dnd5e.dataModels.shared.UsesField.rollRecharge.call(doc, {}, {}, { rollMode: CONST.DICE_ROLL_MODES.PRIVATE });
    }
  }
}
