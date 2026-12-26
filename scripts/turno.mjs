/**
 * Monta o plano do turno (regra, alvo, caminho, ação bônus, ataques) e o executa.
 * O que ainda não é automático (fuga, itens sem atividade...) vai para `naMao`.
 */
import { acharBonus, jaAtivo, usarDepois, usarEmSi } from "./bonus.mjs";
import { buscarCaminho, distanciaCasas } from "./caminho.mjs";
import {
  MOD, altura, distancia, estaCaido, lerReceita, mesmoLado, naCena, normalizar, outros, pct, percebe, retangulo, saoInimigos, temNome
} from "./comum.mjs";
import { jaTransformado } from "./efeitos.mjs";
import { disputar } from "./disputa.mjs";
import { acharHabilidade, acharItem, alcanceDe, concentracaoPerdida, corpoTrocado, disponivel, escolherArea, temUso, usarHabilidade } from "./habilidade.mjs";
import { aliadoColado, avaliarVantagem, opcoesDeRolagem, quemSeguro } from "./vantagem.mjs";

/* ---------- Alcance e ataques ---------- */
const CORPO_A_CORPO = () => ({ valor: naCena(5, "ft"), longe: false });

/**
 * As formas de usar um ataque da ficha: corpo a corpo, à distância ou as duas (lança, dardo).
 * `alcance.valor` é o alcance normal; `alcance.maximo`, o longo (com desvantagem).
 */
function formasDe(atividade) {
  const { item } = atividade;
  const r = (item.type === "weapon" && !atividade.range?.override) ? item.system.range : atividade.range;
  const modos = (item.system.attackModes ?? []).map((m) => m.value).filter(Boolean);
  if (!modos.length) modos.push(undefined);
  const achar = (letra) => modos.findIndex((m) => (atividade.getActionType(m) ?? "mwak").startsWith(letra));

  const formas = {};
  const corpo = achar("m");
  if (corpo >= 0) {
    // Em arma, `value` é o arremesso; em magia de toque ou de alcance, é o próprio alcance.
    const valor = r?.reach || corpoTrocado(atividade) || (item.type !== "weapon" && r?.value) || 5;
    formas.corpo = { atividade, modo: modos[corpo], alcance: { valor: naCena(valor, r?.units), longe: false } };
  }
  const tiro = achar("r");
  if (tiro >= 0 && r?.value && !corpoTrocado(atividade)) {
    const valor = naCena(r.value, r.units);
    formas.tiro = {
      atividade, modo: modos[tiro],
      alcance: { valor, maximo: r.long ? naCena(r.long, r.units) : valor, longe: true }
    };
  }
  return formas;
}

const formaPadrao = (atividade) => {
  const { corpo, tiro } = formasDe(atividade);
  return corpo ?? tiro ?? { atividade, modo: undefined, alcance: CORPO_A_CORPO() };
};

const noMaximo = (alcance) => ({ ...alcance, valor: alcance.maximo ?? alcance.valor });
const temUnidade = (item) => item.type !== "weapon" || item.system.quantity > 0;

/** Arremessar gasta a arma: não dá para arremessar mais vezes do que há na ficha. */
function limitarArremessos(formas) {
  const usos = new Map();
  return formas.filter(({ atividade: { item }, modo }) => {
    if (!modo?.startsWith("thrown") || item.system.properties.has("ret")) return true;
    usos.set(item.id, (usos.get(item.id) ?? 0) + 1);
    return usos.get(item.id) <= item.system.quantity;
  });
}

/**
 * Ataques de longe: `fazer.distancia`, se a regra disser; senão, os da regra que também
 * servem de longe; por fim, um ataque com a primeira arma à distância da ficha.
 */
function ataquesDeLonge(actor, regra, ataques) {
  const deLonge = (lista) => limitarArremessos(
    lista.filter((a) => a && temUnidade(a.item)).map((a) => formasDe(a).tiro).filter(Boolean)
  );
  if (regra.fazer.distancia) return deLonge([regra.fazer.distancia].flat().map((nome) => acharAtaque(actor, nome)));
  const daRegra = deLonge(ataques);
  if (daRegra.length) return daRegra;
  const armas = actor.items.filter((i) => i.type === "weapon").map((i) => acharAtaque(actor, i.name));
  return deLonge(armas).slice(0, 1);
}

function acharAtaque(actor, nome) {
  const item = acharItem(actor, nome);
  return [...(item?.system.activities ?? [])].find((a) => a.type === "attack") ?? null;
}

/** `"acao": "Disparada"`: a ação do turno é só correr. */
const ehDisparada = (nome) => ["disparada", "dash"].includes(normalizar(nome));

/** Separa o que a regra pede entre ataques automáticos e o que fica na mão. */
function lerAcoes(actor, regra) {
  const f = regra.fazer ?? {};
  const ataques = [];
  const naMao = [];
  let habilidade = null;
  if (f.ataques?.length) {
    for (const nome of f.ataques) {
      const atividade = acharAtaque(actor, nome);
      if (!atividade) naMao.push(`ataque não encontrado na ficha: ${nome}`);
      else if (!temUnidade(atividade.item)) naMao.push(`${nome} está com quantidade 0 na ficha`);
      else ataques.push(atividade);
    }
  } else if (f.acao && !ehDisparada(f.acao)) {
    const atividade = acharAtaque(actor, f.acao);
    if (atividade) ataques.push(atividade);
    else habilidade = acharHabilidade(actor, f.acao);
    if (!atividade && !habilidade) naMao.push(`ação: ${f.acao}`);
  }
  if (f.mover === "fugir") naMao.push("fugir");
  return { ataques, habilidade, naMao, ofensiva: !!(f.acao || f.ataques?.length) && !ehDisparada(f.acao) };
}

/** Todos os ataques da regra precisam alcançar: vale o menor alcance. */
const menorAlcance = (formas) =>
  formas.map((f) => f.alcance).sort((a, b) => a.valor - b.valor)[0] ?? CORPO_A_CORPO();

function alcanca(token, alvo, alcance, pos = token.document._source) {
  const casas = distanciaCasas(retangulo(token.document, pos), retangulo(alvo.document));
  const desnivel = Math.abs((pos.elevation ?? token.document._source.elevation) - alvo.document._source.elevation);
  if (Math.max(casas * canvas.grid.distance, desnivel) > alcance.valor + 0.01) return false;
  const origin = token.document.getCenterPoint({ ...token.document._source, x: pos.x, y: pos.y });
  const destino = alvo.document.getCenterPoint(alvo.document._source);
  return !token.checkCollision(destino, { origin, type: alcance.longe ? "sight" : "move", mode: "any" });
}

/* ---------- Movimento ---------- */
const CAVA_ROCHA = /(solid rock|rocha)/i;

/** O livro só deixa cavar rocha quem tem uma característica que diga isso (Escavador, Tunneler). */
const cavaRocha = (actor) => actor.system.attributes.movement.burrow > 0
  && actor.items.some((i) => i.type === "feat" && CAVA_ROCHA.test(i.system.description?.value ?? "")
    && /(burrow|cava|escava)/i.test(`${i.name} ${i.system.description.value}`));

/**
 * Quanto ainda dá para andar neste turno, em cada modo: { walk, fly, climb, burrow }.
 * Trocar de modo no meio do turno desconta o que já foi andado. Disparada soma o deslocamento mais uma vez.
 */
function deslocamento(token, { inicioDoTurno = false, disparada = false } = {}) {
  const m = token.actor.system.attributes.movement;
  // No começo do turno o histórico ainda pode ser o da rodada anterior.
  const historico = inicioDoTurno ? [] : token.document.movementHistory;
  const gasto = historico.length ? token.measureMovementPath(historico).cost : 0;
  const resta = (v) => Math.max(0, naCena(v || 0, m.units) * (disparada ? 2 : 1) - gasto);
  const acao = token.document.movementAction;
  const andando = ["fly", "climb", "burrow"].includes(acao) ? "walk" : acao;
  return { walk: resta(m[andando] || m.walk), fly: resta(m.fly), climb: resta(m.climb), burrow: resta(m.burrow), andando };
}

/** Está pendurado ou no ar, e não de pé em alguma coisa? Telhado em cena plana conta como chão para quem não voa. */
function suspenso({ document: doc, actor }) {
  const { elevation } = doc._source;
  const chao = doc._findSupportingSurface?.({ position: doc._source })?.elevation ?? 0;
  return elevation > chao && (actor.system.attributes.movement.fly > 0 || doc.movementAction === "climb");
}

/**
 * Os modos que podem levar até o alvo, em ordem de preferência, com a altura em que o monstro termina.
 * Se o ataque alcança da altura atual, não muda de altura (tentáculo de 10 pés, do teto).
 */
function modosAte(token, alvo, alcance, limites) {
  const minha = token.document._source.elevation;
  const dele = alvo.document._source.elevation;
  const mesmaAltura = Math.abs(minha - dele) <= alcance.valor + 0.01;
  const noAr = suspenso(token);
  const altura = mesmaAltura ? minha : dele;
  const modos = [];
  if (limites.walk && mesmaAltura && !noAr) modos.push({ modo: "walk", altura: minha });
  if (limites.fly) modos.push({ modo: "fly", altura });
  // Escalar serve para descer e para subir até quem está apoiado em algo; ninguém escala o ar.
  const alvoVoando = dele > 0 && suspenso(alvo) && alvo.document.movementAction !== "climb";
  if (limites.climb && (noAr || !mesmaAltura) && (dele <= minha || !alvoVoando)) modos.push({ modo: "climb", altura });
  if (limites.burrow && mesmaAltura && !noAr && cavaRocha(token.actor)) modos.push({ modo: "burrow", altura: minha });
  return modos;
}

/**
 * Caminho do token até ficar ao alcance do alvo: andando, voando, escalando ou cavando.
 * Fica com o primeiro modo que chega neste turno; se nenhum chega, com o que chega em menos turnos.
 * @returns {{passos: object[], chega: boolean}} passos sem a origem; vazio = não anda
 */
function caminhoAte(token, alvo, alcance, limites, soSeChegar = false) {
  const nada = { passos: [], chega: false };
  if (alcanca(token, alvo, alcance)) return { passos: [], chega: true };
  if (!limites) return nada;
  const rotas = [];
  for (const modo of modosAte(token, alvo, alcance, limites)) {
    const rota = rotaNoModo(token, alvo, alcance, limites, modo, soSeChegar);
    if (rota?.chega) return rota;
    if (rota?.passos.length) rotas.push(rota);
  }
  return (!soSeChegar && rotas.sort((a, b) => a.turnos - b.turnos)[0]) || nada;
}

/**
 * O findMovementPath do Foundry só anda em linha reta, por isso a busca é nossa; o move() do
 * Foundry ainda valida paredes no fim, menos para quem cava.
 */
function rotaNoModo(token, alvo, alcance, limites, { modo, altura: alturaFinal }, soSeChegar) {
  const doc = token.document;
  const minha = doc._source.elevation;
  const casa = canvas.grid.distance;
  const cava = modo === "burrow";
  const maximo = Math.max(limites[modo], cava ? limites.walk : 0);
  const faltaEm = (ret) => Math.max(0, distanciaCasas(ret, retangulo(alvo.document)) - Math.floor(alcance.valor / casa + 0.01));
  if (soSeChegar && faltaEm(retangulo(doc)) * casa > maximo + 0.01) return null;

  const g = canvas.grid.size;
  const base = doc.getSnappedPosition(doc._source);
  const posDe = ([dx, dy]) => (dx || dy)
    ? { x: Math.round(base.x + dx * g), y: Math.round(base.y + dy * g) }
    : { x: doc._source.x, y: doc._source.y };
  const centroDe = (n) => doc.getCenterPoint({ ...doc._source, ...posDe(n) });

  const alto = (d) => (d.depth ?? Math.max(d._source.width, d._source.height)) * casa;
  // Quem está no teto não ocupa a casa de quem está embaixo.
  const cruza = (v, z) => z < v.z + v.alto && v.z < z + alto(doc);
  const vizinhos = outros(token)
    .filter((t) => t.actor.system.isCreature && !t.actor.statuses.has("dead"))
    .map((t) => ({
      ret: retangulo(t.document), z: t.document._source.elevation, alto: alto(t.document),
      barra: saoInimigos(token, t) && !estaCaido(t.actor)
    }));
  const area = canvas.dimensions.sceneRect;
  const regraDoSistema = game.settings.get("dnd5e", "movementAutomation") === "full";
  const k = Math.floor(minha / casa + 1e-8);

  // Entrar num teletransporte (escada, alçapão) abre uma pergunta e o turno fica parado: desvia.
  const teleportes = doc.parent.regions.filter((r) => r.behaviors.some((b) => b.type === "teleportToken" && !b.disabled)
    && !doc.testInsideRegion(r, doc._source));
  const teleporta = (n) => teleportes.some((r) => doc.testInsideRegion(r, { ...doc._source, ...posDe(n) }));

  const livre = (n, z = minha) => {
    const ret = retangulo(doc, posDe(n));
    return !vizinhos.some((v) => cruza(v, z) && distanciaCasas(ret, v.ret) === 0);
  };
  const barrado = (n) => {
    const pos = posDe(n);
    const ret = retangulo(doc, pos);
    if (vizinhos.some((v) => v.barra && cruza(v, minha) && distanciaCasas(ret, v.ret) === 0)) return true;
    return regraDoSistema && doc.getOccupiedGridSpaceOffsets({ ...doc._source, ...pos })
      .some((o) => canvas.tokens.isOccupiedGridSpaceBlocking({ ...o, k }, token));
  };
  const parede = (de, para) => token.checkCollision(centroDe(para), { origin: centroDe(de), type: "move", mode: "any" });
  const podeAndar = (de, para) => {
    const c = centroDe(para);
    return area.contains(c.x, c.y) && !barrado(para) && !teleporta(para) && (cava || !parede(de, para));
  };

  // O alvo está no aberto: número ímpar de paredes até ele quer dizer que a casa é rocha.
  const jaVistas = new Map();
  const centroDoAlvo = alvo.document.getCenterPoint(alvo.document._source);
  const rocha = (n) => {
    const id = n.join();
    if (!jaVistas.has(id)) jaVistas.set(id, token.checkCollision(centroDoAlvo, { origin: centroDe(n), type: "move", mode: "all" }).length % 2 === 1);
    return jaVistas.get(id);
  };
  const cavando = (de, para) => cava && (rocha(de) || rocha(para) || parede(de, para));

  const { caminho, chegou } = buscarCaminho({
    objetivo: (n) => alcanca(token, alvo, alcance, { ...posDe(n), elevation: alturaFinal }) && livre(n, alturaFinal) && !(cava && rocha(n)),
    estimativa: (n) => faltaEm(retangulo(doc, posDe(n))),
    podeAndar,
    pesoDe: (de, para) => (cavando(de, para) ? 2 : 1), // rocha: metade do deslocamento
    maxPassos: soSeChegar ? Math.floor(maximo / casa + 0.01) : Infinity
  });
  if (soSeChegar && !chegou) return null;

  const pontos = caminho.map((n, i) => {
    const noTunel = i > 0 && cavando(caminho[i - 1], n);
    return { ...posDe(n), elevation: minha, action: cava ? (noTunel ? "burrow" : limites.andando) : modo === "walk" ? limites.andando : modo, snapped: true, noTunel };
  });
  const nos = [...caminho];
  if (alturaFinal !== minha) {
    const ultimo = pontos.length - 1;
    if (modo === "fly") {
      // Voando, sobe ou desce enquanto anda, uma casa de altura por casa de lado.
      const sentido = Math.sign(alturaFinal - minha);
      const falta = Math.abs(alturaFinal - minha);
      for (let i = 1; i <= ultimo; i++) pontos[i].elevation = minha + sentido * Math.min(falta, Math.max(0, falta - (ultimo - i) * casa));
      if (!ultimo) { pontos.push({ ...pontos[0], elevation: alturaFinal }); nos.push(nos[0]); }
    } else if (chegou) {
      pontos.push({ ...pontos[ultimo], elevation: alturaFinal });
      nos.push(nos[ultimo]);
    }
  }

  // Corta onde o deslocamento acaba (terreno difícil incluído) e nunca para em cima de alguém.
  const limpar = ({ noTunel, ...ponto }) => ponto;
  const limiteDe = (p) => limites[p.noTunel || !cava ? modo : "walk"];
  let fim = 0;
  let extra = 0;
  let turnos = 0;
  let antes = 0;
  let parou = false;
  for (let i = 1; i < pontos.length; i++) {
    const { cost } = token.measureMovementPath(token.createTerrainMovementPath(pontos.slice(0, i + 1).map(limpar)));
    if (pontos[i].noTunel) extra += casa;
    const total = cost + extra;
    turnos += (total - antes) / (limiteDe(pontos[i]) || 1);
    antes = total;
    parou ||= !(total <= limiteDe(pontos[i]) + 0.01);
    if (!parou && livre(nos[i], pontos[i].elevation)) fim = i;
  }
  return {
    passos: pontos.slice(1, fim + 1).map(limpar),
    chega: chegou && fim === pontos.length - 1,
    turnos: chegou ? turnos : Infinity
  };
}

/* ---------- Alvo ---------- */
function quemAtacou(token) {
  const uuid = token.actor.uuid;
  const msg = game.messages.contents.findLast((m) => {
    const f = m.flags?.dnd5e;
    return f?.roll?.type === "damage" && f.targets?.some((t) => t.uuid === uuid) && m.speaker.token !== token.id;
  });
  return canvas.tokens.get(msg?.speaker.token) ?? null;
}

/** Alvos em ordem de preferência. Cada critério devolve zero ou mais tokens. */
function candidatos(token, receita, ofensiva) {
  const valido = (t) => !ofensiva || (!estaCaido(t.actor) && !mesmoLado(token, t) && percebe(token, t));
  const porDistancia = (ref) => (a, b) => distancia(ref, a) - distancia(ref, b);
  const todos = outros(token).filter((t) => t.actor.system.attributes?.hp && valido(t));
  const inimigos = todos.filter((t) => saoInimigos(token, t));

  const lista = (receita.alvo?.prioridade ?? [{ tipo: "mais_perto" }]).flatMap((p) => {
    switch (p.tipo) {
      case "ator": return todos.filter((t) => temNome(t, p.nome)).sort(porDistancia(token));
      case "protegendo": {
        const ref = outros(token).find((t) => temNome(t, p.nome));
        return ref ? inimigos.filter((t) => t !== ref).sort(porDistancia(ref)).slice(0, 1) : [];
      }
      case "mais_perto": return [...inimigos].sort(porDistancia(token));
      // Já tem um aliado meu colado: rende Táticas de Matilha.
      case "cercado": return inimigos.filter((t) => aliadoColado(token, t)).sort(porDistancia(token));
      case "agarrado": { const t = quemSeguro(token); return t && valido(t) ? [t] : []; }
      case "menor_pv": return [...inimigos].sort((a, b) => a.actor.system.attributes.hp.value - b.actor.system.attributes.hp.value);
      case "quem_atacou": { const t = quemAtacou(token); return t && todos.includes(t) ? [t] : []; }
      default: return [];
    }
  });
  return [...new Set(lista)];
}

/** Diz por que ninguém serviu, para o mestre saber o que corrigir. */
function motivoSemAlvo({ token, receita }, ofensiva) {
  const nomes = (receita.alvo?.prioridade ?? []).map((p) => p.nome).filter(Boolean);
  const citados = outros(token).filter((t) => nomes.some((n) => temNome(t, n)));
  if (nomes.length && !citados.length) return "Nenhum alvo válido: ninguém da lista da receita está na cena.";
  if (ofensiva && citados.length && citados.every((t) => estaCaido(t.actor))) return "Nenhum alvo válido: os da lista já caíram.";
  return "Nenhum alvo válido na cena.";
}

/** O primeiro que dá para alcançar neste turno; se ninguém, o primeiro da lista (anda na direção dele). */
function escolherAlvo(ctx, alcance, { ofensiva, anda }) {
  const { token, receita, limite } = ctx;
  const lista = candidatos(token, receita, ofensiva);
  for (const alvo of lista) {
    const rota = caminhoAte(token, alvo, alcance, anda ? limite : null, true);
    if (rota.chega) return { alvo, ...rota };
  }
  if (!lista.length) return null;
  return { alvo: lista[0], ...caminhoAte(token, lista[0], alcance, anda ? limite : null) };
}

/** Primeiro alvo da lista que os ataques à distância alcançam de `pos`. O alcance longo vale, com desvantagem. */
function mirarDeLonge(ctx, ataques, pos) {
  if (!ataques.length) return null;
  const alcance = noMaximo(ataques[0].alcance);
  const alvo = candidatos(ctx.token, ctx.receita, true).find((t) => alcanca(ctx.token, t, alcance, pos));
  if (!alvo) return null;
  // Com armas diferentes, fica só o que alcança este alvo.
  return { alvo, ataques: ataques.filter((a) => alcanca(ctx.token, alvo, noMaximo(a.alcance), pos)) };
}

/* ---------- Postura ---------- */
const POSTURAS = ["avancar", "misto", "distancia"];

/**
 * Quando atirar em vez de avançar. Devolve null se a postura não resolve o turno;
 * aí vale o padrão: avança e, se não chegar, atira de onde parou.
 *   misto:     bate se consegue chegar neste turno; senão, atira andando só o necessário.
 *   distancia: só bate em quem já está ao alcance, sem andar; senão, atira.
 */
function seguirPostura(ctx, postura, formas, tiros, { anda }) {
  if (postura !== "misto" && postura !== "distancia") return null;
  const corpo = escolherAlvo(ctx, menorAlcance(formas), { ofensiva: true, anda: anda && postura === "misto" });
  if (corpo?.chega) return { ...corpo, ataques: limitarArremessos(formas) };
  if (!tiros.length) return null;
  const tiro = escolherAlvo(ctx, menorAlcance(tiros), { ofensiva: true, anda });
  return tiro?.chega ? { ...tiro, ataques: tiros } : null;
}

/* ---------- Regra ---------- */
const CONDICOES = {
  hpAbaixo: (ctx, limite) => pct(ctx.actor) <= limite,
  hpAcima: (ctx, limite) => pct(ctx.actor) > limite,
  umaVez: (ctx, chave) => !!ctx.combatant && !ctx.combatant.getFlag(MOD, "feitas")?.[chave],
  recargaPronta: (ctx, nome) => temUso(ctx.actor, nome),
  // Só `max` monstros deste combate fazem a regra, uma vez cada.
  vagas: ({ combatant }, { chave, max = 1 }) => {
    const fez = (c) => !!c.getFlag(MOD, "feitas")?.[chave];
    return !!combatant && !fez(combatant) && combatant.parent.combatants.filter(fez).length < max;
  },
  agarrando: (ctx, valor) => !!ctx.token && !!quemSeguro(ctx.token) === valor,
  aliadoCaiu: (ctx, nome) => canvas.tokens.placeables.some((t) => t.actor && temNome(t, nome) && estaCaido(t.actor)),
  inimigosEm: (ctx, { raio, min = 1 }) => !!ctx.token && outros(ctx.token).filter((t) =>
    t.actor.system.isCreature && saoInimigos(ctx.token, t) && !estaCaido(t.actor) && percebe(ctx.token, t)
    && Math.max(distancia(ctx.token, t) * canvas.grid.distance, altura(ctx.token, t)) <= naCena(raio, "ft")).length >= min,
  // A melhor posição da área pega pelo menos `min` inimigos (ou o único que sobrou), e mais inimigos do que aliados.
  areaPega: ({ actor, token }, { acao, min = 1 }) => {
    const atividade = token && disponivel(actor, acao) ? acharHabilidade(actor, acao) : null;
    if (!atividade?.target?.template?.type) return false;
    const { atingidos = [] } = escolherArea(token, atividade);
    const inimigos = atingidos.filter((t) => saoInimigos(token, t)).length;
    const dePe = outros(token).filter((t) => saoInimigos(token, t) && t.actor.system.isCreature && !estaCaido(t.actor) && percebe(token, t)).length;
    return inimigos >= Math.max(1, Math.min(min, dePe)) && inimigos > atingidos.length - inimigos;
  },
  // Dá para chegar a esta distância (em pés) de algum alvo da lista neste turno.
  alvoEm: (ctx, pes) => !!ctx.token
    && !!escolherAlvo(ctx, { valor: naCena(pes, "ft"), longe: true }, { ofensiva: true, anda: true })?.chega,
  // "longe": nem andando o monstro fica corpo a corpo com alguém da lista.
  alvoAlcance: (ctx, valor) => {
    if (!ctx.token || !["longe", "perto"].includes(valor)) return false;
    ctx.corpoACorpo ??= escolherAlvo(ctx, CORPO_A_CORPO(), { ofensiva: true, anda: true }) ?? { nenhum: true };
    if (ctx.corpoACorpo.nenhum) return false;
    return ctx.corpoACorpo.chega === (valor === "perto");
  }
};

/** A regra pode ter alvo próprio, que vale mais que o da receita. */
const comAlvoDaRegra = (receita, regra) => (regra?.alvo ? { ...receita, alvo: regra.alvo } : receita);

/** Primeira regra cujo "se" é todo verdadeiro e cuja ação ainda tem usos. Condição desconhecida vale como falsa. */
export function escolherRegra(ctx) {
  return (ctx.receita?.regras ?? []).find((regra) => {
    const daRegra = regra.alvo ? { ...ctx, receita: comAlvoDaRegra(ctx.receita, regra), corpoACorpo: undefined } : ctx;
    return Object.entries(regra.se ?? {}).every(([nome, valor]) =>
      Object.hasOwn(CONDICOES, nome) && CONDICOES[nome](daRegra, valor))
    && (!regra.fazer?.acao || disponivel(ctx.actor, regra.fazer.acao));
  }) ?? null;
}

/* ---------- Plano ---------- */
/**
 * Não muda nada no mundo. `pode` = há algo que o módulo consegue fazer sozinho.
 * `postura`: a que o mestre escolheu no cartão; vale mais que a da receita.
 */
export function planejar(combatant, opcoes) {
  return comBonus(planejarAcao(combatant, opcoes));
}

function planejarAcao(combatant, { inicioDoTurno = false, postura: escolhida } = {}) {
  const actor = combatant.actor;
  const receita = lerReceita(actor);
  const token = canvas.ready ? canvas.tokens.get(combatant.tokenId) ?? null : null;
  const quadrada = !!canvas.grid?.isSquare;
  const ctx = { actor, receita, combatant, token: quadrada ? token : null };
  if (ctx.token) ctx.limite = deslocamento(token, { inicioDoTurno });

  const regra = escolherRegra(ctx);
  const plano = { combatant, regra, indice: receita?.regras?.indexOf(regra) ?? -1, token, alvo: null, passos: [], ataques: [], habilidade: null, bonus: null, vantagem: null, disparada: false, naMao: [], avisos: [], motivo: null, pode: false };
  if (!regra) return plano;
  ctx.receita = comAlvoDaRegra(receita, regra);
  const { ataques, habilidade, naMao, ofensiva } = lerAcoes(actor, regra);
  plano.naMao = naMao;
  if (!token) return { ...plano, motivo: "Abra a cena do combate para o piloto agir." };
  if (!quadrada) return { ...plano, motivo: "O piloto só anda em grade quadrada." };

  const anda = regra.fazer?.mover === "ate_alvo";
  const soCorre = anda && ehDisparada(regra.fazer.acao);
  if (soCorre) ctx.limite = deslocamento(token, { inicioDoTurno, disparada: true });
  if (habilidade) {
    plano.trocavel = true;
    const comArma = () => planejarArma(ctx, plano, anda);
    if (escolhida === "arma") return comArma() ?? plano;
    const daHabilidade = planejarHabilidade(ctx, { ...plano, avisos: [], naMao: [...naMao] }, habilidade, anda);
    // Nem usa a habilidade nem anda: melhor atirar do que perder o turno.
    if (daHabilidade.pode) return daHabilidade;
    const tiro = comArma();
    return tiro ? { ...tiro, naMao: daHabilidade.naMao } : daHabilidade;
  }
  if (!anda && !ataques.length) return plano;
  const formas = ataques.map(formaPadrao);
  const alcance = menorAlcance(formas);
  const tiros = ataques.length ? ataquesDeLonge(actor, regra, ataques) : [];
  const postura = escolhida ?? regra.fazer.postura ?? receita.postura ?? "avancar";
  if (!POSTURAS.includes(postura)) plano.avisos.push(`Postura desconhecida na receita: ${postura}. Usando "avancar".`);
  const daPostura = ataques.length ? seguirPostura(ctx, postura, formas, tiros, { anda }) : null;
  const achado = daPostura ?? escolherAlvo(ctx, alcance, { ofensiva, anda });
  if (!achado) return { ...plano, motivo: motivoSemAlvo(ctx, ofensiva) };

  plano.alvo = achado.alvo;
  plano.passos = achado.passos;
  const deLonge = achado.chega || !ataques.length ? null
    : mirarDeLonge(ctx, tiros, achado.passos.at(-1));
  if (daPostura) plano.ataques = daPostura.ataques;
  else if (achado.chega) plano.ataques = limitarArremessos(formas);
  else if (deLonge) Object.assign(plano, deLonge);
  else if (anda && regra.fazer.disparada) {
    // Sem ninguém ao alcance, a ação vira Disparada: anda o dobro e não ataca.
    const limite = deslocamento(token, { inicioDoTurno, disparada: true });
    plano.passos = caminhoAte(token, plano.alvo, alcance, limite).passos;
    plano.disparada = plano.passos.length > 0;
  }
  if (soCorre) plano.disparada = plano.passos.length > 0;
  if (plano.ataques.length) plano.vantagem = avaliarVantagem(token, plano.alvo, {
    pos: plano.passos.at(-1), alcance: plano.ataques[0].alcance
  });
  if (!achado.chega && !plano.disparada && !plano.ataques.length) plano.motivo = achado.passos.length ? "Não alcança o alvo neste turno: só anda." : "Não alcança o alvo.";
  if (plano.ataques.length && regra.fazer.furtivo && podeFurtivo(token, plano.alvo, plano.vantagem.modo)) plano.furtivo = regra.fazer.furtivo;
  plano.pode = plano.passos.length > 0 || plano.ataques.length > 0;
  return plano;
}

/** Junta a ação bônus da regra ao plano. O alcance conta de onde o monstro vai parar. */
function comBonus(plano) {
  const { regra, token, combatant: { actor } } = plano;
  const nome = regra?.fazer?.bonus;
  if (!nome) return plano;
  const naMao = () => ({ ...plano, naMao: [`ação bônus: ${nome}`, ...plano.naMao] });
  const avisar = (texto) => ({ ...plano, avisos: [...plano.avisos, `${nome}: ${texto}`] });

  const bonus = acharBonus(actor, nome);
  if (!bonus || !token || !canvas.grid.isSquare) return naMao();
  // Trocou a habilidade por um tiro: a regra de uma vez só ainda não aconteceu, nem o bônus dela.
  if (plano.trocou && regra.se?.umaVez) return plano;
  const { tipo, atividade } = bonus;
  if (tipo === "proprio" && (jaAtivo(atividade) || jaTransformado(token, nome))) return plano;
  if (!temUso(actor, nome)) return avisar("sem usos.");
  if (tipo === "proprio") {
    return plano.pode ? { ...plano, bonus: { ...bonus, depois: !!regra.fazer.bonusDepois, pericia: regra.fazer.bonusPericia } } : naMao();
  }
  if (tipo === "poder") return comPoder(plano, bonus, { naMao, avisar });
  if (tipo === "ataque" && !temUnidade(atividade.item)) return avisar("quantidade 0 na ficha.");

  const forma = tipo === "ataque" ? formaPadrao(atividade) : { atividade, alcance: CORPO_A_CORPO() };
  const servem = candidatos(token, comAlvoDaRegra(lerReceita(actor), regra), true);
  if (servem.includes(plano.alvo)) servem.unshift(plano.alvo); // de preferência, o mesmo da ação
  const alvo = servem.find((t) => alcanca(token, t, forma.alcance, plano.passos.at(-1)));
  if (!alvo) return avisar("ninguém ao alcance.");
  return { ...plano, alvo: plano.alvo ?? alvo, bonus: { ...bonus, ...forma, alvo }, pode: true };
}

/** Bônus com teste de resistência. A área é escolhida de novo depois de andar; aqui é só para o cartão. */
function comPoder(plano, { tipo, atividade }, { naMao, avisar }) {
  const { regra, token, combatant: { actor } } = plano;
  if (!disponivel(actor, atividade.item.name)) return avisar("sem usos.");
  if (atividade.target?.template?.type) {
    const { area, atingidos, centro, motivo } = escolherArea(token, atividade, regra.fazer.bonusArea);
    if (motivo && !plano.passos.length) return avisar(motivo);
    const alvo = centro ?? atingidos?.find((t) => saoInimigos(token, t)) ?? null;
    if (!plano.alvo && !alvo) return avisar(motivo);
    return { ...plano, alvo: plano.alvo ?? alvo, bonus: { tipo, atividade, area: area ?? true, atingidos }, pode: true };
  }
  const pes = regra.fazer.bonusAlcance ?? alcanceDe(atividade);
  if (!pes) return naMao();
  const alcance = { valor: naCena(pes, "ft"), longe: true };
  const servem = candidatos(token, comAlvoDaRegra(lerReceita(actor), regra), true);
  if (servem.includes(plano.alvo)) servem.unshift(plano.alvo);
  const alvo = servem.find((t) => alcanca(token, t, alcance, plano.passos.at(-1)));
  if (!alvo) return avisar("ninguém ao alcance.");
  return { ...plano, alvo: plano.alvo ?? alvo, bonus: { tipo, atividade, alcance, alvo }, pode: true };
}

/** Resume o que o plano faz, para saber se dois planos são a mesma jogada. */
export const jogada = ({ indice, alvo, passos, ataques, habilidade, bonus, disparada }) => JSON.stringify([
  indice, alvo?.id, passos.at(-1)?.x, passos.at(-1)?.y, passos.at(-1)?.elevation, disparada,
  ataques.map((a) => [a.atividade.item.id, a.modo]), habilidade?.atividade.item.id,
  bonus?.atividade.item.id, bonus?.alvo?.id
]);

/**
 * As jogadas que o mestre pode escolher no cartão, sem repetir as que dão no mesmo.
 * "misto" não entra: num dado momento, ele é sempre igual a uma destas duas.
 */
export function opcoesDePostura(combatant) {
  const montar = (postura) => {
    const plano = planejar(combatant, { postura });
    return { postura, plano, jogada: jogada(plano) };
  };
  const primeira = montar("avancar");
  // Regra de habilidade: a escolha é entre ela e a arma à distância.
  const opcoes = [primeira, montar(primeira.plano.trocavel ? "arma" : "distancia")].filter((o) => o.plano.pode);
  return opcoes.filter((o, i) => opcoes.findIndex((p) => p.jogada === o.jogada) === i);
}

/** Troca a habilidade da regra pela arma à distância. Null se não há arma ou ninguém ao alcance. */
function planejarArma(ctx, plano, anda) {
  const tiros = ataquesDeLonge(ctx.actor, plano.regra, []);
  const achado = tiros.length ? escolherAlvo(ctx, menorAlcance(tiros), { ofensiva: true, anda }) : null;
  if (!achado) return null;
  const mira = achado.chega ? { alvo: achado.alvo, ataques: tiros } : mirarDeLonge(ctx, tiros, achado.passos.at(-1));
  return mira && comTiro(ctx, { ...plano, passos: achado.passos }, mira);
}

/** `trocou`: a habilidade da regra não foi usada; por isso `umaVez` não é gasto. */
const comTiro = (ctx, plano, { alvo, ataques }) => ({
  ...plano, alvo, ataques, trocou: true, pode: true,
  vantagem: avaliarVantagem(ctx.token, alvo, { pos: plano.passos.at(-1), alcance: ataques[0].alcance })
});

/** Área: usa de onde está. Alvo único: anda até o alcance, se a regra deixar. */
function planejarHabilidade(ctx, plano, atividade, anda) {
  const { fazer } = plano.regra;
  const perdida = concentracaoPerdida(atividade);
  if (perdida) plano.avisos.push(`Encerra a concentração em ${perdida}.`);

  if (atividade.target.template.type) {
    const { area, atingidos, centro, motivo } = escolherArea(ctx.token, atividade, fazer.area);
    if (motivo) return { ...plano, motivo };
    const alvo = centro ?? atingidos.find((t) => saoInimigos(ctx.token, t));
    return { ...plano, alvo, habilidade: { atividade, area, atingidos, centro }, pode: true };
  }

  // Muitas habilidades de NPC só têm o alcance no texto; aí a receita precisa dizer.
  const valor = naCena((atividade.range?.value ? null : fazer.alcance) ?? alcanceDe(atividade) ?? 0, "ft");
  if (!valor) {
    plano.naMao.push(`ação: ${fazer.acao} (ponha "alcance" na receita: a ficha não diz)`);
    return plano;
  }
  const alcance = { valor, longe: true };
  const achado = escolherAlvo(ctx, alcance, { ofensiva: true, anda });
  if (!achado) return { ...plano, motivo: motivoSemAlvo(ctx, true) };
  Object.assign(plano, { alvo: achado.alvo, passos: achado.passos });
  // Andou e a habilidade ainda não alcança: atira de onde parou.
  const mira = achado.chega ? null : mirarDeLonge(ctx, ataquesDeLonge(ctx.actor, plano.regra, []), achado.passos.at(-1));
  if (mira) return comTiro(ctx, { ...plano, avisos: [] }, mira);
  if (achado.chega) plano.habilidade = { atividade, alcance, atingidos: [achado.alvo] };
  else plano.motivo = achado.passos.length ? "Não alcança o alvo neste turno: só anda." : "Não alcança o alvo.";
  plano.pode = !!plano.habilidade || plano.passos.length > 0;
  return plano;
}

/* ---------- Execução ---------- */
/** Mesma conta do cartão do dnd5e. A CA da rolagem já traz ajustes como cobertura. */
function acertou(rolagem, alvo) {
  if (rolagem.isCritical) return true;
  if (rolagem.isFumble || alvo.actor.statuses.has("coverTotal")) return false;
  const ca = rolagem.options.target ?? alvo.actor.system.attributes.ac?.value;
  return Number.isFinite(ca) && rolagem.total >= ca;
}

/** Ataque Furtivo: com vantagem, ou com um aliado colado no alvo e sem desvantagem. */
const podeFurtivo = (token, alvo, modo) => modo > 0 || (modo === 0 && !!aliadoColado(token, alvo));

/**
 * Rola o ataque e, só se acertar, o dano. Aplicar os PV continua com o mestre.
 * `furtivo`: { item, usado }; o dano extra sai uma vez por turno.
 */
async function atacar(token, alvo, { atividade, modo, alcance }, furtivo) {
  // O speaker vai explícito: em token vinculado, o dnd5e publicaria o nome do ator.
  const speaker = ChatMessage.getSpeaker({ token: token.document });
  // use() dispararia o ataque com diálogo e sem esperar; por isso a rolagem é separada.
  const uso = await atividade.use({ subsequentActions: false }, { configure: false }, { create: true, data: { speaker } });
  if (!uso) return false;
  // Marca de novo: o mestre pode ter clicado em outro token durante o movimento.
  canvas.tokens.setTargets([alvo.id]);
  const config = opcoesDeRolagem(avaliarVantagem(token, alvo, { alcance }));
  // Sem isto, o dnd5e repetiria o último modo usado: uma lança arremessada seria arremessada de novo.
  if (modo) config.attackMode = modo;
  const mensagem = () => ({ data: { speaker, flags: { dnd5e: { originatingMessage: uso.message?.id } } } });
  const [ataque] = await atividade.rollAttack(config, { configure: false }, mensagem()) ?? [];
  if (!ataque) return false;
  if (!acertou(ataque, alvo)) return true;

  const dano = await atividade.rollDamage({
    isCritical: ataque.isCritical,
    attackMode: ataque.options.attackMode,
    ammunition: token.actor.items.get(ataque.options.ammunition)
  }, { configure: false }, mensagem());
  if (!dano?.length) return false;
  // O modo vem da rolagem: já conta o que o AC5e aplicou.
  if (furtivo && !furtivo.usado && podeFurtivo(token, alvo, ataque.options.advantageMode ?? 0)) {
    const extra = [...(furtivo.item.system.activities ?? [])].find((a) => a.type === "damage");
    if (extra) {
      furtivo.usado = true;
      await extra.rollDamage({ isCritical: ataque.isCritical }, { configure: false }, mensagem());
    }
  }
  return true;
}

/** O bônus que depende de alvo. Se o alvo saiu do alcance, o turno segue sem ele. */
async function usarBonus(token, { tipo, atividade, alvo, ...forma }, regra) {
  if (tipo === "poder" && forma.area) {
    const nova = escolherArea(token, atividade, regra.fazer.bonusArea);
    if (!nova.motivo) await usarHabilidade(token, { atividade, ...nova });
    return;
  }
  if (estaCaido(alvo.actor) || !alcanca(token, alvo, forma.alcance)) return;
  if (tipo === "poder") await usarHabilidade(token, { atividade, atingidos: [alvo] });
  else if (tipo === "disputa") await disputar(token, alvo, atividade);
  else await atacar(token, alvo, { atividade, ...forma });
}

/** Marca o alvo, usa o bônus, anda, ataca e rola o dano dos acertos. Devolve true se fez tudo o que o plano previa. */
export async function executar(plano) {
  const { token, alvo, passos, ataques, habilidade, bonus, combatant } = plano;
  if (!plano.pode) return false;
  const { umaVez: chaveUnica, vagas } = plano.regra.se ?? {};
  const umaVez = chaveUnica ?? vagas?.chave;
  if (umaVez && !plano.trocou) await combatant.setFlag(MOD, "feitas", { [umaVez]: true });
  canvas.tokens.setTargets([alvo.id]);
  // Fúria e troca de forma vêm antes de andar; disputa e ataque, depois.
  if (bonus?.tipo === "proprio" && !bonus.depois) {
    await usarEmSi(token, bonus.atividade);
    // Mudar de forma muda o tamanho: a área que sai do monstro é recalculada.
    if (habilidade?.area) {
      const nova = escolherArea(token, habilidade.atividade, plano.regra.fazer.area);
      if (!nova.motivo) Object.assign(habilidade, nova);
    }
  }

  if (passos.length) {
    // O Foundry não deixa ninguém atravessar parede; quem cava atravessa.
    const cava = passos.some((p) => p.action === "burrow");
    const andou = await token.document.move(passos, cava ? { constrainOptions: { ignoreWalls: true } } : {});
    await token.movementAnimationPromise;
    if (!andou) return false;
  }
  if (bonus && bonus.tipo !== "proprio") await usarBonus(token, bonus, plano.regra);
  if (habilidade) {
    if (habilidade.alcance && !alcanca(token, alvo, habilidade.alcance)) return false;
    return usarHabilidade(token, habilidade);
  }
  const itemFurtivo = plano.regra.fazer.furtivo && acharItem(token.actor, plano.regra.fazer.furtivo);
  const furtivo = itemFurtivo ? { item: itemFurtivo, usado: false } : null;
  for (const ataque of ataques) {
    if (estaCaido(alvo.actor)) break;
    if (!alcanca(token, alvo, noMaximo(ataque.alcance))) return false;
    if (!await atacar(token, alvo, ataque, furtivo)) return false;
  }
  if (bonus?.depois) await usarDepois(token, bonus);
  return true;
}
