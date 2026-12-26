/**
 * Geometria e busca de caminho em grade quadrada. Sem nada do Foundry aqui,
 * para poder testar no Node. Um retângulo é { x0, y0, x1, y1 } em casas (x1/y1 exclusivos).
 */

/** Distância em casas entre dois retângulos: 0 = sobrepostos, 1 = vizinhos (diagonal conta). */
export function distanciaCasas(a, b) {
  return Math.max(0, b.x0 - a.x1 + 1, a.x0 - b.x1 + 1, b.y0 - a.y1 + 1, a.y0 - b.y1 + 1);
}

const VIZINHOS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/**
 * A* a partir de (0, 0), em deslocamentos de casas.
 * @param {(n: number[]) => boolean} objetivo          O nó serve como destino?
 * @param {(n: number[]) => number} estimativa         Casas que faltam, no mínimo
 * @param {(de: number[], para: number[]) => boolean} podeAndar
 * @param {(de: number[], para: number[]) => number} pesoDe  Quantas casas o passo custa (rocha: 2). Nunca menos de 1
 * @param {number} maxPassos                           Não procura além desta quantidade de casas
 * @returns {{caminho: number[][], chegou: boolean}}   Inclui a origem. Se não chegou, vai até o nó mais próximo.
 */
export function buscarCaminho({ objetivo, estimativa, podeAndar, pesoDe = () => 1, maxPassos = Infinity, maxNos = 3000 }) {
  const inicio = { n: [0, 0], custo: 0, passos: 0, falta: estimativa([0, 0]), pai: null };
  const melhorCusto = new Map([["0,0", 0]]);
  const abertos = [inicio];
  const fechados = new Set();
  let maisPerto = inicio;

  const montar = (no) => {
    const caminho = [];
    for (let p = no; p; p = p.pai) caminho.unshift(p.n);
    return caminho;
  };

  while (abertos.length && fechados.size < maxNos) {
    let k = 0;
    for (let i = 1; i < abertos.length; i++) {
      if (abertos[i].custo + abertos[i].falta < abertos[k].custo + abertos[k].falta) k = i;
    }
    const [atual] = abertos.splice(k, 1);
    const chave = atual.n.join();
    if (fechados.has(chave)) continue;
    fechados.add(chave);
    if (objetivo(atual.n)) return { caminho: montar(atual), chegou: true };
    if (atual.falta < maisPerto.falta) maisPerto = atual;
    if (atual.passos >= maxPassos) continue;

    for (const [dx, dy] of VIZINHOS) {
      const n = [atual.n[0] + dx, atual.n[1] + dy];
      const id = n.join();
      if (fechados.has(id)) continue;
      // Diagonal custa um pouco mais só para desempatar a favor de caminhos retos.
      let custo = atual.custo + (dx && dy ? 1.01 : 1);
      if (custo >= (melhorCusto.get(id) ?? Infinity) || !podeAndar(atual.n, n)) continue;
      custo += pesoDe(atual.n, n) - 1;
      if (custo >= (melhorCusto.get(id) ?? Infinity)) continue;
      melhorCusto.set(id, custo);
      abertos.push({ n, custo, passos: atual.passos + 1, falta: estimativa(n), pai: atual });
    }
  }
  return { caminho: montar(maisPerto), chegou: false };
}
