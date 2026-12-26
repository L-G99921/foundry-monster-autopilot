/**
 * Magias e habilidades que não são ataque: teste de resistência e área de efeito.
 * Aqui ficam a escolha da área e o uso da atividade; a regra e o alvo único são do turno.mjs.
 */
import { atingidos, melhorArea, origensNaBorda } from "./area.mjs";
import { alcanceNoTexto } from "./multiplos.mjs";
import { MOD, altura, estaCaido, naCena, normalizar, outros, percebe, saoInimigos, temNome } from "./comum.mjs";

export const acharItem = (actor, nome) => actor.items.find((i) => i.name === nome)
  ?? actor.items.find((i) => normalizar(i.name) === normalizar(nome));

/** Forma da área da atividade. O dnd5e 6 chama de "emanation" o raio em volta de quem usa; para o piloto é círculo. */
export function formaDe(atividade) {
  const forma = CONFIG.DND5E.areaTargetTypes[atividade.target?.template?.type]?.template ?? null;
  return forma === "emanation" ? "circle" : forma;
}

/** Atividade que o piloto sabe usar sozinho. Cubo, invocação e disputa ficam na mão. */
export function acharHabilidade(actor, nome) {
  const atividades = [...(acharItem(actor, nome)?.system.activities ?? [])];
  const daParaUsar = (a) => {
    const forma = formaDe(a);
    if (forma) return ["circle", "cone", "ray"].includes(forma);
    return a.type === "save" && !a.target?.template?.type;
  };
  return atividades.find((a) => a.type === "save" && daParaUsar(a))
    ?? atividades.find((a) => a.type === "utility" && formaDe(a) && daParaUsar(a)) ?? null;
}

/**
 * Ficha com o alcance corporal gravado no campo de tiro (mordida "de longe" a 5 pés). Devolve esse alcance, ou null.
 * Acima de 20 pés é tiro ou arremesso mesmo.
 */
export function corpoTrocado({ item, attack }) {
  const { reach, value, long } = item.system.range ?? {};
  if (item.type !== "weapon" || attack?.type?.value !== "melee" || reach || long || item.system.properties?.has("thr")) return null;
  return value && value <= 20 ? value : null;
}

/** Alcance em pés da habilidade de alvo único: o da ficha ou, se ela só traz no texto, o do texto. Null se não diz. */
export function alcanceDe(atividade, texto = atividade.item.system.description?.value?.replace(/<[^>]+>/g, " ")) {
  const { value, units } = atividade.range ?? {};
  if (value) return dnd5e.utils.convertLength(Number(value), units || "ft", "ft", { strict: false });
  if (units === "touch") return 5;
  return atividade.item.system.range?.reach || alcanceNoTexto(texto);
}

/* ---------- Usos e espaços ---------- */
/** Menor espaço livre que serve para a magia, ou null. */
function espacoLivre(atividade) {
  const nivel = atividade.item.system.level;
  return Object.entries(atividade.actor.system.spells ?? {})
    .filter(([, e]) => e.value > 0 && e.level >= nivel)
    .sort(([, a], [, b]) => a.level - b.level)[0]?.[0] ?? null;
}

const semUso = (uses) => !!uses?.max && !(uses.value > 0);

/** `recargaPronta` e ação bônus: o item existe e tem uso sobrando, nele ou em alguma atividade. */
export function temUso(actor, nome) {
  const item = acharItem(actor, nome);
  if (!item || semUso(item.system.uses)) return false;
  const atividades = [...(item.system.activities ?? [])];
  return !atividades.length || atividades.some((a) => !semUso(a.uses));
}

/** Magia dada por uma característica (Conjuração de monstro) gasta o uso de lá, nunca espaço de magia. */
const precisaDeEspaco = (atividade) => atividade.requiresSpellSlot && !atividade.item.system.linkedActivity;

/** Dá para usar o item agora? Item sem usos nem espaços é sempre possível. */
export function disponivel(actor, nome) {
  const item = acharItem(actor, nome);
  if (!item) return true; // o cartão avisa que não achou
  if (semUso(item.system.uses) || semUso(item.system.linkedActivity?.uses)) return false;
  if (item.type === "spell" && item.system.properties.has("vocal") && actor.statuses.has("silenced")) return false;
  const atividade = acharHabilidade(actor, nome);
  if (!atividade) return true;
  // Relançar a magia em que já se concentra só encerraria a primeira.
  if (atividade.requiresConcentration && actor.concentration?.items.has(item)) return false;
  return !semUso(atividade.uses) && !(precisaDeEspaco(atividade) && !espacoLivre(atividade));
}

/** Nome da magia que perde a concentração se esta for usada. */
export function concentracaoPerdida(atividade) {
  const { actor } = atividade;
  if (!atividade.requiresConcentration || !actor.concentration?.effects.size) return null;
  const item = actor.concentration.items.first();
  return item?.name ?? "outra magia";
}

/* ---------- Onde pôr a área ---------- */
const emPixels = (valor) => valor * canvas.dimensions.distancePixels;

function celulasDe(token) {
  const doc = token.document;
  return doc.getOccupiedGridSpaceOffsets(doc._source).map((o) => canvas.grid.getCenterPoint(o));
}

const semParede = (token, origem, destino) =>
  !token.checkCollision(destino, { origin: origem, type: "sight", mode: "any" });

/**
 * @param {object} [pedido]  `fazer.area` da receita: { centro: "nome do token" }
 * @returns {{area, atingidos: Token[], centro: Token|null} | {motivo: string}}
 */
export function escolherArea(token, atividade, pedido = {}) {
  const forma = formaDe(atividade);
  const t = atividade.target.template;
  const raio = emPixels(naCena(Number(t.size), t.units));
  const meu = token.document.getCenterPoint(token.document._source);
  const alcance = atividade.range?.value ? emPixels(naCena(atividade.range.value, atividade.range.units)) : 0;

  const criaturas = outros(token)
    .filter((c) => c.actor.system.isCreature && !estaCaido(c.actor) && !c.document.hidden)
    // Do teto, a área só pega quem está embaixo se couber na altura. Área lançada longe não faz essa conta.
    .filter((c) => alcance || emPixels(altura(token, c)) <= raio)
    .map((c) => ({ token: c, celulas: celulasDe(c), lado: saoInimigos(token, c) ? "inimigo" : "aliado" }));
  const resposta = (area, dentro, centro = null) => ({ area, atingidos: dentro.map((c) => c.token), centro });

  if (forma !== "circle") {
    const { x, y } = token.document._source;
    const { width, height } = token.document._source;
    const g = canvas.grid.size;
    const areas = origensNaBorda({ x, y, w: width * g, h: height * g }).map((o) => ({
      ...o, raio,
      angulo: CONFIG.MeasuredTemplate.defaults.angle,
      largura: emPixels(naCena(Number(t.width) || 5, t.units))
    }));
    // Quem está atrás de parede não conta.
    const melhor = melhorArea(forma, areas, criaturas.filter((c) => semParede(token, meu, c.token.center)));
    return melhor ? resposta(melhor.area, melhor.dentro) : { motivo: "Nenhum inimigo na área." };
  }

  // Área que sai do próprio conjurador: conta a partir da borda do token.
  if (!alcance) {
    const { width, height } = token.document._source;
    const area = { ...meu, raio: raio + (Math.max(width, height) * canvas.grid.size) / 2 };
    const dentro = atingidos(forma, area, criaturas).filter((c) => c.lado === "inimigo" && semParede(token, meu, c.token.center));
    return dentro.length ? resposta(area, dentro) : { motivo: "Nenhum inimigo na área." };
  }

  const cabe = (p) => Math.hypot(p.x - meu.x, p.y - meu.y) <= alcance + canvas.grid.size / 2 && semParede(token, meu, p);
  if (pedido.centro) {
    const centro = [token, ...outros(token)].find((c) => temNome(c, pedido.centro));
    if (!centro) return { motivo: `Não achei "${pedido.centro}" na cena para centrar a área.` };
    const ponto = centro.document.getCenterPoint(centro.document._source);
    if (!cabe(ponto)) return { motivo: `${centro.name} está fora do alcance ou atrás de uma parede.` };
    const area = { ...ponto, raio };
    return resposta(area, atingidos(forma, area, criaturas), centro);
  }
  const areas = criaturas.filter((c) => c.lado === "inimigo" && percebe(token, c.token))
    .map((c) => ({ ...c.token.document.getCenterPoint(c.token.document._source), raio })).filter(cabe);
  const melhor = melhorArea(forma, areas, criaturas);
  return melhor ? resposta(melhor.area, melhor.dentro) : { motivo: "Nenhum inimigo ao alcance da área." };
}

/* ---------- Uso ---------- */
/** Cria o modelo de área sem pedir clique. Os dados vêm do dnd5e; só a posição é nossa. */
async function colocarModelo(atividade, area, concentracao) {
  const onde = {
    x: Math.round(area.x), y: Math.round(area.y), direction: area.direcao ?? 0,
    distance: area.raio / canvas.dimensions.distancePixels
  };
  let dados;
  if (CONFIG.DND5E.areaTargetTypes[atividade.target.template.type]?.template === "emanation") {
    // O Foundry não tem modelo de emanação: vai um círculo no lugar.
    dados = { ...onde, t: "circle", user: game.user.id, fillColor: game.user.color, flags: { dnd5e: { origin: atividade.uuid, item: atividade.item.uuid } } };
  } else {
    const [modelo] = dnd5e.canvas.AbilityTemplate.fromActivity(atividade, onde) ?? [];
    if (!modelo) return;
    dados = modelo.document.toObject();
    modelo.destroy();
  }
  // Com concentração, some junto com ela; sem, some quando o turno passar.
  foundry.utils.setProperty(dados, `flags.${MOD}`, concentracao ? { concentracao } : { atePassarTurno: true });
  await canvas.scene.createEmbeddedDocuments("MeasuredTemplate", [dados]);
}

/**
 * Usa a atividade, põe a área, rola a resistência dos NPCs e o dano.
 * Os personagens dos jogadores rolam a deles pelo botão do cartão do dnd5e.
 */
export async function usarHabilidade(token, { atividade, area, atingidos: alvos }) {
  const { item } = atividade;
  canvas.tokens.setTargets(alvos.map((t) => t.id));
  const speaker = ChatMessage.getSpeaker({ token: token.document });
  const config = { subsequentActions: false, create: { measuredTemplate: false } };
  if (precisaDeEspaco(atividade)) config.spell = { slot: espacoLivre(atividade) };
  else if (atividade.requiresSpellSlot) config.consume = { spellSlot: false };
  const ligada = item.system.linkedActivity;
  const gastosAntes = ligada?.uses?.spent;
  const uso = await atividade.use(config, { configure: false }, { create: true, data: { speaker } });
  if (!uso) return false;

  // Nas fichas dos NPCs, o item ou a atividade tem usos, mas usá-la não os consome.
  const consome = (tipo) => atividade.consumption.targets.some((c) => c.type === tipo);
  const { uses } = item.system;
  const daAtividade = atividade.uses;
  if (uses?.max && !consome("itemUses")) await item.update({ "system.uses.spent": uses.spent + 1 });
  if (daAtividade?.max && !consome("activityUses")) await atividade.update({ "uses.spent": daAtividade.spent + 1 });
  // Magia que vem de uma característica ("1/dia"): o uso está lá. O dnd5e às vezes já desconta sozinho.
  if (ligada?.uses?.max && ligada.uses.spent === gastosAntes) await ligada.update({ "uses.spent": ligada.uses.spent + 1 });
  if (area) await colocarModelo(atividade, area, uso.effects?.find((e) => e.statuses?.has("concentrating"))?.uuid);

  const mensagem = (quem) => ({ data: { speaker: quem, flags: { dnd5e: { originatingMessage: uso.message?.id } } } });
  if (atividade.type !== "save") return true;
  for (const alvo of alvos.filter((t) => !t.actor.hasPlayerOwner)) {
    // Com duas opções (Agarrar: Força ou Destreza), quem escolhe é o alvo: usa a melhor.
    const bonus = (a) => alvo.actor.system.abilities[a]?.save?.value ?? 0;
    const ability = [...atividade.save.ability].sort((a, b) => bonus(b) - bonus(a))[0];
    await alvo.actor.rollSavingThrow(
      { ability, target: atividade.save.dc.value },
      { configure: false }, mensagem(ChatMessage.getSpeaker({ token: alvo.document }))
    );
  }
  if (atividade.damage?.parts.length) await atividade.rollDamage({}, { configure: false }, mensagem(speaker));
  return true;
}

/** Apaga os modelos de área que o piloto criou e que já não valem. */
export async function limparModelos(cena, serve) {
  const ids = cena?.templates.filter((t) => t.flags[MOD] && serve(t.flags[MOD])).map((t) => t.id) ?? [];
  if (ids.length) await cena.deleteEmbeddedDocuments("MeasuredTemplate", ids);
}
