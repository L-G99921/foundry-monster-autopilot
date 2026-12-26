/** Ajudas usadas por todo o piloto: receita, nomes, lados, posição e percepção. */
import { montarReceita } from "./automatica.mjs";
import { distanciaCasas } from "./caminho.mjs";

export const MOD = "monster-autopilot";

/* ---------- Ajudas ---------- */
const receitaGravada = (actor) => actor?.getFlag(MOD, "receita") ?? null;

/** A receita gravada na ficha ou, sem ela, a do cartão universal. Ficha de jogador nunca entra no universal. */
export function lerReceita(actor) {
  const gravada = receitaGravada(actor);
  if (gravada || !actor || actor.hasPlayerOwner || !game.settings.get(MOD, "universal")) return gravada;
  try {
    return montarReceita(actor);
  } catch (erro) {
    console.error(`${MOD} | cartão universal de ${actor.name}:`, erro);
    return null;
  }
}

export const pct = (actor) => {
  const hp = actor.system.attributes.hp;
  return hp.max ? hp.value / hp.max : 1;
};

export const estaCaido = (actor) => {
  const hp = actor?.system.attributes?.hp;
  // O mestre também pode marcar "morto" sem zerar os PV.
  return !!hp && ((hp.max > 0 && hp.value <= 0) || actor.statuses.has("dead"));
};

/** "R.O.B - 1" e "R.O.B-1" são o mesmo nome. */
export const normalizar = (s) => (s ?? "").normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();

export const temNome = (token, nome) => {
  const alvo = normalizar(nome);
  return [token.name, token.actor?.name, game.actors.get(token.document.actorId)?.name]
    .some((n) => normalizar(n) === alvo);
};

/** Converte para a unidade da cena (pés ou metros). */
export const naCena = (valor, unidade) =>
  dnd5e.utils.convertLength(valor, unidade || "ft", canvas.grid.units || "ft", { strict: false });

/* ---------- Posição ---------- */
export function retangulo(doc, pos = doc._source) {
  const g = canvas.grid.size;
  const { width, height } = doc._source;
  return {
    x0: Math.floor(pos.x / g + 0.01), y0: Math.floor(pos.y / g + 0.01),
    x1: Math.ceil(pos.x / g + width - 0.01), y1: Math.ceil(pos.y / g + height - 0.01)
  };
}

export const distancia = (a, b) => distanciaCasas(retangulo(a.document), retangulo(b.document));
/** Diferença de altura, na unidade da cena. Quem está no telhado não está colado em quem está na rua. */
export const altura = (a, b) => Math.abs(a.document._source.elevation - b.document._source.elevation);
export const outros = (token) => canvas.tokens.placeables.filter((t) => t !== token && t.actor);

/* ---------- Lados ---------- */
/** Nomes que a receita manda atacar. Receita sem ação nomeia quem ela protege. */
function alvosDaReceita(token) {
  const receita = receitaGravada(token.actor); // o universal não nomeia ninguém
  if (!receita?.regras?.some((r) => r.fazer?.acao || r.fazer?.ataques?.length)) return [];
  return [receita, ...receita.regras].flatMap((r) => r.alvo?.prioridade ?? [])
    .filter((p) => p.tipo === "ator").map((p) => p.nome);
}

const mandaAtacar = (a, b) => alvosDaReceita(a).some((nome) => temNome(b, nome));

/**
 * O lado é relativo a quem age. A receita vale mais que a cor do token: guardas e assassinos
 * podem ser "hostis" aos jogadores e inimigos entre si. Sem receita que diga, vale a disposição.
 */
export const saoInimigos = (a, b) =>
  a.document.disposition * b.document.disposition < 0 || mandaAtacar(a, b) || mandaAtacar(b, a);

export const mesmoLado = (a, b) => a.document.disposition === b.document.disposition && !saoInimigos(a, b);

/** O observador enxerga o alvo invisível? Paredes são outra conta. */
export function enxerga(token, alvo, casas = distancia(token, alvo)) {
  if (!alvo.actor.statuses.has("invisible")) return true;
  const s = token.actor.system.attributes.senses;
  const visao = Math.max(s?.ranges?.truesight ?? 0, s?.ranges?.blindsight ?? 0);
  return casas * canvas.grid.distance <= naCena(visao, s?.units);
}

/** Como enxerga(), mas token oculto pelo mestre não existe para os outros. */
export const percebe = (token, alvo) => !alvo.document.hidden && enxerga(token, alvo);
