/**
 * Queda automática do dnd5e: ele só conhece o voo, e marca "Caindo" em aranha parada no teto.
 * Aqui, quem anda de cabeça para baixo fica preso, até ficar incapacitado ou caído, a mesma regra de quem voa.
 */
const NO_TETO = /(spider climb|patas de aranha|escalada de aranha|upside down|ceiling|de cabe[cç]a para baixo|pelo teto|no teto)/i;

export function presoNoTeto({ actor }) {
  if (!(actor?.system.attributes?.movement?.climb > 0)) return false;
  if (actor.statuses.has("incapacitated") || actor.statuses.has("prone")) return false;
  return actor.items.some((i) => i.type === "feat" && NO_TETO.test(`${i.name} ${i.system.description?.value ?? ""}`));
}

export function corrigirQueda() {
  const classe = CONFIG.Token.documentClass.prototype;
  const original = classe._isFalling;
  if (typeof original !== "function") return; // versão do dnd5e sem queda automática
  classe._isFalling = function (...args) {
    return !presoNoTeto(this) && original.apply(this, args);
  };
  // Marca que ficou de antes (outro cliente, versão antiga): reavalia ao abrir a cena.
  Hooks.on("canvasReady", () => {
    if (game.users.activeGM !== game.user) return;
    for (const token of canvas.scene.tokens) {
      if (token.actor?.statuses.has("falling") && presoNoTeto(token)) token.actor.toggleStatusEffect("falling", { active: false });
    }
  });
}
