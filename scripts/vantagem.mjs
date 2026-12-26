/**
 * Vantagem e desvantagem do ataque, com o motivo de cada uma.
 * O automated-conditions-5e (AC5e) já aplica as condições na rolagem. Aqui elas são
 * calculadas para aparecer no cartão, e só vai para a rolagem o que o AC5e não aplica.
 */
import { distanciaCasas } from "./caminho.mjs";
import { MOD, altura, enxerga, estaCaido, mesmoLado, normalizar, outros, retangulo, saoInimigos } from "./comum.mjs";

const AC5E = "automated-conditions-5e";

function ac5eCuidaDasCondicoes() {
  return !!game.modules.get(AC5E)?.active && game.settings.get(AC5E, "automateStatuses");
}

/* ---------- Condições ---------- */
const DESVANTAGEM_DO_ATACANTE = { poisoned: "envenenado", prone: "caído", restrained: "contido" };
const VANTAGEM_CONTRA = {
  restrained: "contido", paralyzed: "paralisado", petrified: "petrificado", stunned: "atordoado", unconscious: "inconsciente"
};

const origensDe = (actor, status) =>
  actor.appliedEffects.filter((e) => e.statuses.has(status)).map((e) => e.origin).filter(Boolean);

/** A origem de um efeito pode ser o ator, um item ou um efeito dele. */
const veioDe = (origem, token) => origem.startsWith(token.actor.uuid) || origem.startsWith(token.document.uuid);

/** Amedrontado só atrapalha enquanto a fonte do medo está à vista. Sem fonte registrada, vale sempre. */
function vendoFonteDoMedo(token) {
  const origens = origensDe(token.actor, "frightened");
  if (!origens.length) return true;
  return outros(token).some((t) => origens.some((o) => veioDe(o, t)) && enxerga(token, t)
    && !token.checkCollision(t.center, { origin: token.center, type: "sight", mode: "any" }));
}

/** Regras de 2024: agarrado, tem desvantagem contra todos menos quem o agarra. Igual ao AC5e, exige fonte registrada. */
const agarradoPorOutro = (token, alvo) => origensDe(token.actor, "grappled").some((o) => !veioDe(o, alvo));

/**
 * Quem este token está segurando. Vale a fonte da condição; se ela foi marcada à mão, sem fonte,
 * vale quem já tentou agarrar neste combate.
 */
export function quemSeguro(token) {
  const tentou = !!token.document.combatant?.getFlag(MOD, "feitas")?.agarrar;
  return outros(token).find((t) => {
    if (!t.actor.statuses.has("grappled") || altura(token, t) > canvas.grid.distance + 0.01) return false;
    if (distanciaCasas(retangulo(token.document), retangulo(t.document)) > 1) return false;
    const origens = origensDe(t.actor, "grappled");
    return origens.length ? origens.some((o) => veioDe(o, token)) : tentou;
  }) ?? null;
}

function motivosDeCondicao(token, alvo, casas) {
  const de = token.actor.statuses;
  const contra = alvo.actor.statuses;
  const lista = [];
  const mais = (texto) => lista.push({ vantagem: true, texto });
  const menos = (texto) => lista.push({ vantagem: false, texto });

  for (const [id, nome] of Object.entries(DESVANTAGEM_DO_ATACANTE)) if (de.has(id)) menos(`atacante ${nome}`);
  if (de.has("frightened") && vendoFonteDoMedo(token)) menos("atacante amedrontado");
  if (de.has("grappled") && agarradoPorOutro(token, alvo)) menos("atacante agarrado por outro");

  for (const [id, nome] of Object.entries(VANTAGEM_CONTRA)) if (contra.has(id)) mais(`alvo ${nome}`);
  if (contra.has("prone")) (casas <= 1 ? mais : menos)(casas <= 1 ? "alvo caído" : "alvo caído e longe");

  if (de.has("blinded")) menos("atacante cego");
  else if (!enxerga(token, alvo, casas)) menos("não vê o alvo");
  if (contra.has("blinded")) mais("alvo cego");
  else if (!enxerga(alvo, token, casas)) mais("o alvo não vê o atacante");
  return lista;
}

/* ---------- Táticas de Matilha ---------- */
const MATILHA = ["packtactics", "taticasdematilha", "taticasdebando"];
const temMatilha = (actor) =>
  actor.items.some((i) => i.type === "feat" && [i.name, i.identifier].some((n) => MATILHA.includes(normalizar(n))));

/** Aliado consciente do atacante a até 1,5 m do alvo. */
export function aliadoColado(token, alvo) {
  const perto = canvas.grid.distance + 0.01;
  return outros(token).find((t) => t !== alvo && t.actor.system.isCreature && mesmoLado(token, t)
    && !estaCaido(t.actor) && !t.actor.statuses.has("incapacitated")
    && distanciaCasas(retangulo(t.document), retangulo(alvo.document)) <= 1
    && altura(t, alvo) <= perto);
}

/* ---------- Ataque à distância ---------- */
/** O AC5e só cuida destas duas regras se a opção estiver marcada nas configurações dele. */
const ac5eCuidaDe = (opcao) =>
  !!game.modules.get(AC5E)?.active && !!game.settings.get(AC5E, "autoRangeChecks")?.has?.(opcao);

function motivosDeDistancia(token, casas, casasEntre, alcance, z) {
  const lista = [];
  if (casas * canvas.grid.distance > alcance.valor + 0.01) {
    lista.push({ vantagem: false, texto: "alcance longo", naRolagem: !ac5eCuidaDe("rangedLongDisadvantage") });
  }
  const colado = outros(token).find((t) => saoInimigos(token, t) && !estaCaido(t.actor)
    && !t.actor.statuses.has("incapacitated") && casasEntre(t) <= 1
    && Math.abs(z - t.document._source.elevation) <= canvas.grid.distance + 0.01 && enxerga(t, token, 1));
  if (colado) {
    lista.push({ vantagem: false, texto: `inimigo colado (${colado.name})`, naRolagem: !ac5eCuidaDe("rangedNearbyFoes") });
  }
  return lista;
}

/* ---------- Resultado ---------- */
/**
 * @param {object} [opcoes.pos]      Onde o atacante vai estar ao atacar (padrão: onde está)
 * @param {object} [opcoes.alcance]  Alcance do ataque; com `longe`, valem as regras de ataque à distância
 * @returns {{modo: number, motivos: {vantagem: boolean, texto: string, naRolagem: boolean}[]}}
 *   modo: 1 vantagem, 0 normal, -1 desvantagem. naRolagem: o piloto precisa aplicar, porque o AC5e não aplica.
 */
export function avaliarVantagem(token, alvo, { pos = token.document._source, alcance } = {}) {
  const casasEntre = (t) => distanciaCasas(retangulo(token.document, pos), retangulo(t.document));
  const casas = casasEntre(alvo);
  const nossas = !ac5eCuidaDasCondicoes();
  const motivos = motivosDeCondicao(token, alvo, casas).map((m) => ({ ...m, naRolagem: nossas }));
  if (alcance?.longe) motivos.push(...motivosDeDistancia(token, casas, casasEntre, alcance, pos.elevation ?? token.document._source.elevation));
  const aliado = temMatilha(token.actor) ? aliadoColado(token, alvo) : null;
  if (aliado) motivos.push({ vantagem: true, texto: `Táticas de Matilha (${aliado.name})`, naRolagem: true });

  const mais = motivos.some((m) => m.vantagem);
  const menos = motivos.some((m) => !m.vantagem);
  return { modo: Number(mais) - Number(menos), motivos };
}

/**
 * O que passar ao rollAttack. Com vantagem e desvantagem nossas juntas, o AC5e descartaria as duas
 * e contaria só as dele; por isso `anularVantagem`, lida por fixarAnulacao().
 */
export function opcoesDeRolagem({ motivos }) {
  const nossos = motivos.filter((m) => m.naRolagem);
  if (nossos.some((m) => m.vantagem) && nossos.some((m) => !m.vantagem)) return { [MOD]: { anularVantagem: true } };
  return {
    ...(nossos.some((m) => m.vantagem) && { advantage: true }),
    ...(nossos.some((m) => !m.vantagem) && { disadvantage: true })
  };
}

/** Roda depois do AC5e (registrado no "ready"): uma vantagem e uma desvantagem dão rolagem normal, sempre. */
export function fixarAnulacao(config) {
  if (config[MOD]?.anularVantagem) config.advantage = config.disadvantage = true;
}

/** "vantagem: Táticas de Matilha (Fulano)". Vazio se nada muda a rolagem. */
export function descreverVantagem({ modo, motivos }) {
  if (!motivos.length) return "";
  const rotulo = { 1: "vantagem", 0: "normal, um anula o outro", "-1": "desvantagem" }[modo];
  return `${rotulo}: ${motivos.map((m) => `${m.vantagem ? "+" : "−"} ${m.texto}`).join("; ")}`;
}
