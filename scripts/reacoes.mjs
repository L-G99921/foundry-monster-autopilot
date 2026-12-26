/**
 * Reações: o piloto só avisa. Receita:
 *   `{ quando: "cura", em: "nome", acao: "Counterspell", texto: "..." }`
 *   `{ quando: "acertado", acao: "Parry", ca: 2 }`: um ataque corpo a corpo acertou por pouco
 */
import { estaCaido, lerReceita, naCena, percebe, retangulo, temNome } from "./comum.mjs";
import { distanciaCasas } from "./caminho.mjs";
import { acharItem, disponivel } from "./habilidade.mjs";

/** Magia de cura que acabou de ser conjurada (o cartão de uso, não a rolagem). */
function lerCura(message) {
  const f = message.flags?.dnd5e;
  if (f?.activity?.type !== "heal" || f.item?.type !== "spell" || f.roll) return null;
  const conjurador = canvas.tokens.get(message.speaker.token)
    ?? canvas.tokens.placeables.find((t) => t.actor && t.document.actorId === message.speaker.actor);
  return conjurador ? { conjurador, uuids: (f.targets ?? []).map((t) => t.uuid) } : null;
}

function podeReagir(token, conjurador, acao) {
  const { actor } = token;
  if (estaCaido(actor) || actor.statuses.has("incapacitated") || !disponivel(actor, acao)) return false;
  const { range } = acharItem(actor, acao)?.system ?? {};
  const casas = distanciaCasas(retangulo(token.document), retangulo(conjurador.document));
  if (range?.value && casas * canvas.grid.distance > naCena(range.value, range.units)) return false;
  return percebe(token, conjurador)
    && !token.checkCollision(conjurador.center, { origin: token.center, type: "sight", mode: "any" });
}

/** Só avisa se o bônus de CA transforma o acerto em erro. Crítico acerta sempre. */
async function avisarAparar(message) {
  const f = message.flags?.dnd5e;
  const rolagem = message.rolls?.[0];
  if (f?.roll?.type !== "attack" || !rolagem || rolagem.isCritical || rolagem.isFumble) return;
  const atividade = fromUuidSync(f.activity?.uuid ?? "", { strict: false });
  if (!(atividade?.getActionType?.(f.roll.attackMode) ?? "").startsWith("m")) return;
  for (const alvo of f.targets ?? []) {
    const token = canvas.tokens.placeables.find((t) => t.actor?.uuid === alvo.uuid);
    if (!token || estaCaido(token.actor) || token.actor.statuses.has("incapacitated")) continue;
    const ca = rolagem.options.target ?? alvo.ac;
    for (const r of lerReceita(token.actor)?.reacoes ?? []) {
      if (r.quando !== "acertado" || !disponivel(token.actor, r.acao)) continue;
      if (!(rolagem.total >= ca && rolagem.total < ca + r.ca)) continue;
      await avisar(r.texto ?? `${token.name} pode usar ${r.acao}`,
        `O ataque tirou ${rolagem.total} contra CA ${ca}. Com ${r.acao} (+${r.ca}), erra. Só se ainda tiver a reação.`);
    }
  }
}

const avisar = (titulo, detalhe) => {
  const esc = foundry.utils.escapeHTML;
  return ChatMessage.create({
    content: `<div class="monster-autopilot-card"><h3>⚡ ${esc(titulo)}</h3><p class="aviso">${esc(detalhe)}</p></div>`,
    whisper: [game.user.id],
    speaker: { alias: "Piloto automático" }
  });
};

export async function avisarReacoes(message) {
  const combate = game.combat;
  if (!combate?.started || !canvas.ready) return;
  await avisarAparar(message);
  const cura = lerCura(message);
  // Só interessa a magia de um personagem de jogador.
  if (!cura?.conjurador.actor.hasPlayerOwner) return;
  const curados = canvas.tokens.placeables.filter((t) => t.actor && cura.uuids.includes(t.actor.uuid));

  for (const c of combate.combatants) {
    const token = canvas.tokens.get(c.tokenId);
    for (const r of lerReceita(token?.actor)?.reacoes ?? []) {
      if (r.quando !== "cura" || !podeReagir(token, cura.conjurador, r.acao)) continue;
      // Sem alvo marcado não dá para saber quem é curado: avisa mesmo assim, dizendo isso.
      if (cura.uuids.length && !curados.some((t) => temNome(t, r.em))) continue;
      const detalhe = `${cura.conjurador.name} conjurou uma cura${cura.uuids.length ? "" : " sem alvo marcado"}.`;
      await avisar(r.texto ?? `${c.name} pode usar ${r.acao}`, detalhe);
    }
  }
}
