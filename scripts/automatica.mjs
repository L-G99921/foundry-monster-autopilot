/**
 * Cartão universal: monta uma receita na hora, lendo a ficha, para quem não tem receita gravada.
 * O resultado tem o mesmo formato das receitas; o resto do piloto não sabe a diferença.
 * A receita gravada sempre vale mais, porque conhece a história do monstro.
 */
import { acharHabilidade, alcanceDe, corpoTrocado, formaDe } from "./habilidade.mjs";
import { lerMultiplos, simplificar } from "./multiplos.mjs";

const MULTIPLOS = /^(multiattack|ataques? multiplos?)/;
const ATAQUE_EXTRA = /^(extra attack|ataque extra)$/;
const FURTIVO = /^(sneak attack|ataque furtivo)/;
const APARAR = /^(parry|aparar)/;
const MATILHA = /^(pack tactics|taticas de (matilha|bando))/;

/** Texto da descrição, com os links do Foundry trocados pelo nome. */
function descricao(item) {
  const html = (item.system.description?.value ?? "")
    .replace(/(?:\[\[|@|&)[^\]{}\s]*[^\]{}]*\]\]?\{([^}]*)\}/g, "$1")
    .replace(/\[\[\/item \.?([^\]\s]+)[^\]]*\]\]/g, (_, id) => item.actor?.items.get(id)?.name ?? "")
    .replace(/<[^>]+>/g, " ");
  return html.replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

/** Dano médio de uma atividade. Serve para comparar opções, não para rolar. */
function media(atividade) {
  try {
    return atividade.getDamageConfig({}).rolls.reduce((soma, r) => {
      const formula = Roll.replaceFormulaData(r.parts.join(" + "), r.data ?? {}, { missing: "0" });
      const dados = formula.replace(/(\d*)d(\d+)[a-z0-9<>=]*/gi, (_, n, f) => (Number(n || 1) * (Number(f) + 1)) / 2);
      const valor = Roll.safeEval(dados);
      return soma + (Number.isFinite(valor) ? valor : 0);
    }, 0);
  } catch { return 0; }
}

const ativacao = (a) => a.activation?.type;
const limitada = (item, a) => !!(item.system.uses?.max || a.uses?.max || item.system.linkedActivity?.uses?.max || a.requiresSpellSlot);

/** Ataques que o piloto pode usar na ação. Ficha de personagem só usa arma equipada. */
function lerAtaques(actor) {
  const lista = [];
  for (const item of actor.items) {
    if (item.type === "weapon" && (!(item.system.quantity > 0) || (actor.type === "character" && !item.system.equipped))) continue;
    const a = [...(item.system.activities ?? [])].find((x) => x.type === "attack");
    if (!a || lista.some((x) => x.nome === item.name)) continue;
    if (item.type === "spell" && limitada(item, a)) continue;
    const modos = (item.system.attackModes ?? []).map((m) => m.value).filter(Boolean);
    const tipos = (modos.length ? modos : [undefined]).map((m) => a.getActionType(m) ?? "mwak");
    lista.push({
      nome: item.name, quando: ativacao(a), dano: media(a), limitado: limitada(item, a), arremesso: !!item.system.properties?.has("thr"),
      corpo: tipos.some((t) => t.startsWith("m")), longe: !corpoTrocado(a) && tipos.some((t) => t.startsWith("r"))
    });
  }
  return lista;
}

const melhor = (lista) => [...lista].sort((a, b) => b.dano - a.dano)[0] ?? null;
const repetir = (ataque, n) => (ataque ? Array(n).fill(ataque.nome) : []);

/** Quantos ataques e quais: `perto` para bater, `longe` para atirar. */
function lerSequencia(actor, ataques, habilidades) {
  const naAcao = ataques.filter((a) => a.quando === "action" && !a.limitado);
  const porNome = new Map(naAcao.map((a) => [a.nome, a]));
  const corpo = melhor(naAcao.filter((a) => a.corpo));
  const tiro = melhor(naAcao.filter((a) => a.longe));
  const feitico = actor.items.find((i) => MULTIPLOS.test(simplificar(i.name)));
  if (!feitico) {
    const extra = actor.items.some((i) => ATAQUE_EXTRA.test(simplificar(i.name))) ? 2 : 1;
    return { perto: repetir(corpo, extra), longe: repetir(tiro, extra), junto: [] };
  }

  const texto = descricao(feitico);
  const { alternativas, junto, total, soCorpo } = lerMultiplos(texto, naAcao.map((a) => a.nome), habilidades);
  const opcoes = alternativas.map((alt) => alt.flatMap(({ nome, vezes }) => Array(vezes).fill(porNome.get(nome))));
  const soma = (op) => op.reduce((s, a) => s + a.dano, 0);
  const daOpcao = (chave) => opcoes.filter((op) => op.every((a) => a[chave])).sort((a, b) => soma(b) - soma(a))[0]?.map((a) => a.nome);
  const n = total ?? 1;
  const perto = daOpcao("corpo") ?? (opcoes.length ? [] : repetir(corpo, n));
  const longe = daOpcao("longe") ?? repetir(tiro, opcoes.length || soCorpo ? 1 : n);
  // Mistura corpo a corpo e distância na mesma sequência: fica só o que dá para fazer de perto.
  const misto = !perto.length && opcoes.length ? opcoes[0].filter((a) => a.corpo).map((a) => a.nome) : perto;
  return { perto: misto, longe, junto, duvida: !opcoes.length && !total };
}

/** Habilidades e magias com teste de resistência, da mais forte para a mais fraca. */
function lerPoderes(actor) {
  const lista = [];
  for (const item of actor.items) {
    if (MULTIPLOS.test(simplificar(item.name)) || item.type === "consumable" || lista.some((x) => x.nome === item.name)) continue;
    const a = acharHabilidade(actor, item.name);
    if (a?.type !== "save") continue;
    // Magia que fica horas no lugar (Guardião da Fé) é preparo, não ação de turno.
    if (item.type === "spell" && ["hour", "day", "perm", "disp"].includes(a.duration?.units)) continue;
    const texto = descricao(item);
    lista.push({
      nome: item.name, quando: ativacao(a), area: !!formaDe(a), dano: media(a), limitado: limitada(item, a),
      magia: item.type === "spell", recarga: [item.system.uses, a.uses].some((u) => u?.recovery?.some((r) => r.period === "recharge")),
      alcance: alcanceDe(a, texto)
    });
  }
  return lista.sort((a, b) => b.dano - a.dano);
}

/** Uma regra por poder com uso limitado. Os de uso livre só entram se a ficha não tem ataque. */
function regrasDePoder(poderes, temAtaque) {
  const usar = poderes.filter((p) => p.quando === "action" && (p.area || p.alcance)
    && (temAtaque ? (p.recarga || (p.limitado && p.dano > 0)) : true));
  // Primeiro quem pega o grupo; depois, o que vale mesmo com um alvo só.
  const grupo = usar.filter((p) => p.area).map((p) => ({
    se: { areaPega: { acao: p.nome, min: 2 } },
    fazer: { mover: "nenhum", acao: p.nome },
    texto: `${p.nome} em 2 ou mais inimigos, ou no único que sobrou.`
  }));
  const sozinho = usar.filter((p) => (p.area ? p.recarga || !temAtaque : true)).map((p) => (p.area
    ? { se: { areaPega: { acao: p.nome, min: 1 } }, fazer: { mover: "nenhum", acao: p.nome }, texto: `${p.nome} em quem estiver ao alcance.` }
    : { se: { alvoEm: p.alcance }, fazer: { mover: "ate_alvo", acao: p.nome, alcance: p.alcance }, texto: `${p.nome} no alvo.` }));
  return [...grupo, ...sozinho];
}

const contar = (nomes) => [...new Set(nomes)].map((n) => {
  const vezes = nomes.filter((x) => x === n).length;
  return vezes > 1 ? `${vezes}× ${n}` : n;
}).join(" + ");

/** @returns {object|null} receita com `universal: true`, ou null se a ficha não tem o que o piloto saiba usar */
export function montarReceita(actor) {
  if (!actor?.system.isCreature) return null;
  const ataques = lerAtaques(actor);
  const poderes = lerPoderes(actor);
  const { perto, longe, junto, duvida } = lerSequencia(actor, ataques, poderes.map((p) => p.nome));
  const temAtaque = perto.length > 0 || longe.length > 0;
  const regras = regrasDePoder(poderes, temAtaque);

  const dano = (nomes) => nomes.reduce((s, n) => s + (ataques.find((a) => a.nome === n)?.dano ?? 0), 0);
  const bonus = junto[0]
    ?? melhor([...ataques, ...poderes].filter((x) => x.quando === "bonus" && !x.magia))?.nome;
  const furtivo = actor.items.find((i) => FURTIVO.test(simplificar(i.name)) && [...(i.system.activities ?? [])].some((a) => a.type === "damage"));
  if (temAtaque) {
    const principal = perto.length ? perto : longe;
    const deLonge = perto.length && longe.length && longe.join() !== perto.join();
    // Raio que serve de perto e de longe com o mesmo dano: melhor não se expor. Lança e machadinha não contam.
    const raio = perto.length && perto.join() === longe.join() && !ataques.some((a) => a.nome === perto[0] && a.arremesso);
    const partes = [`${contar(principal)}`];
    if (deLonge) partes.push(`de longe, ${contar(longe)}`);
    if (bonus) partes.push(`${junto[0] ? "junto" : "bônus"}, ${bonus}`);
    regras.push({
      se: {},
      fazer: {
        mover: "ate_alvo", ataques: principal, disparada: true,
        // Atirador fica longe; quem faz os dois bate se chegar e, senão, atira.
        postura: !perto.length || raio || dano(longe) > dano(perto) * 1.25 ? "distancia" : longe.length ? "misto" : "avancar",
        ...(longe.length && perto.length && { distancia: longe }),
        ...(bonus && { bonus }),
        ...(furtivo && { furtivo: furtivo.name })
      },
      texto: `${partes.join("; ")}.`
    });
  }
  if (!regras.length) return null;

  const usados = new Set([...perto, ...longe, bonus, ...regras.map((r) => r.fazer.acao)]);
  const lembrar = actor.items.filter((i) => !usados.has(i.name) && ["feat", "weapon"].includes(i.type)
    && !MULTIPLOS.test(simplificar(i.name)) && !FURTIVO.test(simplificar(i.name))
    && [...(i.system.activities ?? [])].some((a) => ["action", "bonus", "reaction", "legendary", "special"].includes(ativacao(a)))).map((i) => i.name);
  const aparar = actor.items.find((i) => APARAR.test(simplificar(i.name)));
  const ca = aparar && Number(descricao(aparar).match(/(?:adds|adiciona|soma|\+)\s*(\d+)/i)?.[1]);
  const matilha = actor.items.some((i) => MATILHA.test(simplificar(i.name)));
  return {
    versao: 1, universal: true, papel: "chefe", // sempre pede confirmação
    alvo: { prioridade: [...(matilha ? [{ tipo: "cercado" }] : []), { tipo: "mais_perto" }] },
    regras,
    ...(ca && { reacoes: [{ quando: "acertado", acao: aparar.name, ca }] }),
    lembrar: [...new Set(lembrar)], duvida: !!duvida
  };
}
