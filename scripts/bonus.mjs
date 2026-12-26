/**
 * Ação bônus da receita (`fazer.bonus`). Três tipos são automáticos:
 *   disputa  atividade "check" (Arrasto): vai para disputa.mjs
 *   ataque   atividade "attack"
 *   proprio  atividade "utility" em si mesmo (Fúria, Mudar de Forma)
 *   poder    atividade "save", de alvo único ou área (Olhar Confuso); vale também para o que vem junto do ataque
 * O resto fica na mão.
 */
import { terminarTroca } from "./efeitos.mjs";
import { acharHabilidade, acharItem } from "./habilidade.mjs";

const TIPOS = {
  check: () => "disputa",
  attack: () => "ataque",
  utility: (a) => ((a.target?.affects?.type || a.range?.units) === "self" && !a.target.template?.type ? "proprio" : null)
};

/** @returns {{tipo: string, atividade: object}|null} */
export function acharBonus(actor, nome) {
  for (const atividade of acharItem(actor, nome)?.system.activities ?? []) {
    const tipo = TIPOS[atividade.type]?.(atividade);
    if (tipo) return { tipo, atividade };
  }
  const poder = acharHabilidade(actor, nome);
  return poder?.type === "save" ? { tipo: "poder", atividade: poder } : null;
}

/** Só efeitos com duração são ligados sozinhos. Sem duração, a escolha é do mestre (ex.: a forma de lobo). */
const efeitosComDuracao = (atividade) =>
  (atividade.effects ?? []).map((e) => e.effect).filter((e) => e && (e.duration.seconds || e.duration.rounds || e.duration.turns));

export const jaAtivo = (atividade) => efeitosComDuracao(atividade)
  .some((e) => atividade.actor.effects.some((x) => x.active && x.name === e.name));

/** Bônus que vem depois do ataque (esconder-se). Só o mestre vê: a CD e o que os jogadores percebem são com ele. */
export async function usarDepois(token, { atividade, pericia }) {
  if (!pericia) return usarEmSi(token, atividade);
  const uso = await atividade.use({ subsequentActions: false }, { configure: false }, { create: false });
  if (!uso) return false;
  const speaker = ChatMessage.getSpeaker({ token: token.document });
  await token.actor.rollSkill({ skill: pericia }, { configure: false }, { rollMode: CONST.DICE_ROLL_MODES.PRIVATE, data: { speaker } });
  return true;
}

export async function usarEmSi(token, atividade) {
  const { actor } = token;
  const efeitos = efeitosComDuracao(atividade);
  const speaker = ChatMessage.getSpeaker({ token: token.document });
  const uso = await atividade.use({ subsequentActions: false }, { configure: false }, { create: true, data: { speaker } });
  if (!uso) return false;
  await terminarTroca();
  // Mesmo caminho do botão "aplicar" do dnd5e: religa o efeito antigo ou cria um novo.
  for (const efeito of efeitos) {
    const antigo = actor.effects.find((e) => e.origin === efeito.uuid);
    if (antigo) await antigo.update({ ...efeito.constructor.getInitialDuration(), disabled: false });
    else {
      await ActiveEffect.implementation.create(
        { ...efeito.toObject(), disabled: false, transfer: false, origin: efeito.uuid }, { parent: actor }
      );
    }
  }
  return true;
}
