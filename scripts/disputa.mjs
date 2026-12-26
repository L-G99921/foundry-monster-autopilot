/**
 * Disputa de perícia (Arrasto): o monstro rola, o alvo responde com Atletismo ou Acrobacia.
 * NPC responde sozinho. Personagem de jogador responde por um botão, no cliente do jogador;
 * só o cliente do mestre responsável fecha o resultado. O empate é do alvo.
 */
import { MOD } from "./comum.mjs";

const RESPOSTAS = ["ath", "acr"];
const esc = (s) => foundry.utils.escapeHTML(String(s));
const rotulo = (pericia) => CONFIG.DND5E.skills[pericia]?.label ?? pericia;
const fechando = new Set(); // disputas em fechamento, enquanto a flag não é gravada

/** Não espera o jogador: o turno continua e o cartão se completa quando ele rolar. */
export async function disputar(token, alvo, atividade) {
  // Gasta usos, se houver. O cartão do dnd5e não serve: o botão dele não liga a resposta à disputa.
  const uso = await atividade.use({ subsequentActions: false }, { configure: false }, { create: false });
  if (!uso) return false;
  const speaker = ChatMessage.getSpeaker({ token: token.document });
  const [skill = "ath"] = [...(atividade.check?.associated ?? [])].filter((p) => p in CONFIG.DND5E.skills);
  const rolagem = (await token.actor.rollSkill({ skill }, { configure: false }, { data: { speaker } }))?.[0];
  if (!rolagem) return false;

  const disputa = { item: atividade.item.name, atacante: token.name, defensor: alvo.name, alvo: alvo.document.uuid, total: rolagem.total };
  if (!alvo.actor.hasPlayerOwner) {
    const melhor = RESPOSTAS.reduce((a, b) => (total(alvo, b) > total(alvo, a) ? b : a));
    const resposta = (await alvo.actor.rollSkill({ skill: melhor }, { configure: false },
      { data: { speaker: ChatMessage.getSpeaker({ token: alvo.document }) } }))?.[0];
    if (!resposta) return false;
    disputa.resposta = resposta.total;
  }
  await ChatMessage.create({
    speaker,
    content: `<div class="monster-autopilot-card monster-autopilot-disputa"><h3>${esc(disputa.item)}</h3>
      <p>${esc(disputa.atacante)} contra ${esc(disputa.defensor)}: tirou <strong>${disputa.total}</strong>.</p></div>`,
    flags: { [MOD]: { disputa } }
  });
  return true;
}

const total = (alvo, pericia) => alvo.actor.system.skills?.[pericia]?.total ?? -Infinity;

/* ---------- Cartão ---------- */
/** Roda em todos os clientes: é o jogador quem clica. */
export function desenharDisputa(message, html) {
  const d = message.getFlag(MOD, "disputa");
  const cartao = html.querySelector(".monster-autopilot-disputa");
  if (!d || !cartao) return;
  const paragrafo = (classe, texto) => {
    const p = document.createElement("p");
    p.className = classe;
    p.textContent = texto;
    cartao.append(p);
  };

  if (d.resposta !== undefined) {
    const venceu = d.total > d.resposta;
    paragrafo("resumo", `${d.defensor} tirou ${d.resposta}. ${venceu ? d.atacante : d.defensor} venceu a disputa.`);
    if (venceu && game.user.isGM) paragrafo("aviso", `Só você vê: aplique o efeito de ${d.item} na mão.`);
    return;
  }
  const actor = fromUuidSync(d.alvo)?.actor;
  if (!actor?.isOwner) return paragrafo("aviso", `Esperando ${d.defensor} rolar.`);
  const botoes = document.createElement("div");
  botoes.className = "botoes";
  for (const skill of RESPOSTAS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = rotulo(skill);
    b.addEventListener("click", async () => {
      const todos = botoes.querySelectorAll("button");
      todos.forEach((x) => { x.disabled = true; });
      const rolou = await actor.rollSkill({ skill }, {}, { data: { flags: { [MOD]: { respostaDe: message.id } } } });
      if (!rolou?.length) todos.forEach((x) => { x.disabled = false; }); // fechou a janela sem rolar
    });
    botoes.append(b);
  }
  cartao.append(botoes);
}

/** Só no cliente do mestre responsável. Vale a primeira resposta de quem controla o alvo. */
export async function fecharDisputa(resposta) {
  const id = resposta.getFlag(MOD, "respostaDe");
  const message = id && game.messages.get(id);
  const d = message?.getFlag(MOD, "disputa");
  if (!d || d.resposta !== undefined || fechando.has(id)) return;
  const actor = fromUuidSync(d.alvo)?.actor;
  const valor = resposta.rolls[0]?.total;
  if (!actor?.testUserPermission(resposta.author, "OWNER") || !Number.isFinite(valor)) return;
  fechando.add(id);
  try {
    await game.dice3d?.waitFor3DAnimationByMessageID?.(resposta.id);
    await message.setFlag(MOD, "disputa.resposta", valor);
  } finally {
    fechando.delete(id);
  }
}
