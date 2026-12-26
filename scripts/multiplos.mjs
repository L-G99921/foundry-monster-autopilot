/**
 * Lê o texto de "Ataques Múltiplos" (português ou inglês). Sem nada do Foundry aqui, para testar no Node.
 */
const NUMEROS = {
  um: 1, uma: 1, one: 1, dois: 2, duas: 2, two: 2, tres: 3, three: 3, quatro: 4, four: 4,
  cinco: 5, five: 5, seis: 6, six: 6, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6
};
const VEZES = { twice: 2, "duas vezes": 2, "two times": 2, "three times": 3, "tres vezes": 3 };
/** Daqui em diante o texto fala de trocas e casos especiais, não do padrão do turno. */
const CORTE = /\b(can replace|may replace|pode trocar|podem trocar|pode substituir|na forma|in \w+ form|uma vez por turno|once per turn)\b/;

export const simplificar = (s) => (s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^a-z0-9,:.;]+/g, " ").replace(/\s+/g, " ").trim();

const semParenteses = (nome) => nome.replace(/\([^)]*\)/g, " ");
const ultimoNumero = (trecho) => {
  const achados = trecho.split(/[^a-z0-9]+/).filter((p) => Object.hasOwn(NUMEROS, p));
  return achados.length ? NUMEROS[achados.at(-1)] : null;
};

/** Onde cada nome aparece. Nome maior primeiro, para "Garra" não casar dentro de "Garra Fria". */
function mencoes(texto, nomes) {
  const lista = [];
  let resto = texto;
  const chaves = nomes.map((nome) => ({ nome, chave: simplificar(semParenteses(nome)).replace(/[,:.;]/g, " ").trim() }))
    .filter((c) => c.chave).sort((a, b) => b.chave.length - a.chave.length);
  for (const { nome, chave } of chaves) {
    const re = new RegExp(`\\b${chave.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:s|es)?\\b`, "g");
    resto = resto.replace(re, (achado, pos) => {
      lista.push({ nome, inicio: pos, fim: pos + achado.length });
      return "#".repeat(achado.length);
    });
  }
  return lista.sort((a, b) => a.inicio - b.inicio);
}

/**
 * @param {string} descricao      texto sem HTML
 * @param {string[]} ataques      nomes dos ataques da ficha
 * @param {string[]} habilidades  nomes das outras ações da ficha
 * @returns {{alternativas: {nome, vezes}[][], junto: string[], total: number|null, soCorpo: boolean}}
 */
export function lerMultiplos(descricao, ataques, habilidades = []) {
  const inteiro = simplificar(descricao);
  const corte = inteiro.search(CORTE);
  const texto = corte > 0 ? inteiro.slice(0, corte) : inteiro;
  const ehAtaque = new Set(ataques);
  const lista = mencoes(texto, [...ataques, ...habilidades.filter((h) => !ehAtaque.has(h))]);

  const alternativas = [];
  const junto = [];
  let atual = null;
  let fim = 0;
  lista.forEach((m, i) => {
    const antes = texto.slice(fim, m.inicio);
    const depois = texto.slice(m.fim, lista[i + 1]?.inicio ?? m.fim + 24).trim();
    fim = m.fim;
    const repete = Object.entries(VEZES).find(([v]) => depois.startsWith(v))?.[1];
    if (!ehAtaque.has(m.nome)) return void junto.push(...Array(repete ?? 1).fill(m.nome));
    const n = repete ?? ultimoNumero(antes);
    const ou = /\b(or|ou)\b/.test(antes) || (/^[\s,]*$/.test(antes) && /^(attacks?|ataques?)?[\s,]*(or|ou)\b/.test(depois));
    if (!atual) return void alternativas.push(atual = [{ nome: m.nome, vezes: n ?? 1 }]);
    if (!ou) return void atual.push({ nome: m.nome, vezes: n ?? 1 });
    atual = n ? [{ nome: m.nome, vezes: n }] : [...atual.slice(0, -1), { nome: m.nome, vezes: atual.at(-1).vezes }];
    alternativas.push(atual);
  });

  const achado = texto.match(/\b([a-z0-9]+) (?:melee |ranged |weapon |spell )*(?:attacks?|ataques?)\b/);
  const total = achado ? NUMEROS[achado[1]] ?? null : null;
  // "dois ataques, com Espada e Arco em qualquer combinação": cada um serve para todos os ataques.
  const nomes = [...new Set(alternativas.flat().map((a) => a.nome))];
  const livre = total && nomes.length > 1 && /\b(any combination|qualquer combinacao)\b/.test(texto);
  return {
    alternativas: livre ? nomes.map((nome) => [{ nome, vezes: total }]) : alternativas,
    junto, total,
    soCorpo: /\bmelee attacks?\b|\bataques? corpo a corpo\b/.test(texto)
  };
}

/** Alcance em pés escrito no texto da habilidade ("within 30 feet", "a até 9 m"). Null se não diz. */
export function alcanceNoTexto(descricao) {
  const t = (descricao ?? "").replace(/\s+/g, " ").replace(/(\d),(\d)/g, "$1.$2");
  const pes = t.match(/(?:within|a até|até|alcance(?: de)?|range)\s+(\d+)\s*(?:feet|foot|ft\b|pés|pe\b)/i);
  if (pes) return Number(pes[1]);
  const metros = t.match(/(?:a até|até|alcance(?: de)?)\s+(\d+(?:\.\d+)?)\s*(?:m\b|metros?)/i);
  return metros ? Math.round(Number(metros[1]) / 1.5) * 5 : null;
}
