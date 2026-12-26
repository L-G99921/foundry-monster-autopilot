/**
 * Geometria das áreas de efeito. Sem nada do Foundry aqui, para poder testar no Node.
 * Medidas em pixels e ângulos em graus. Uma criatura é { celulas: [{x, y}], lado: "inimigo" | "aliado" }:
 * é atingida se o centro de alguma casa dela estiver na área.
 */
const GRAUS = 180 / Math.PI;
const FOLGA = 0.5;

export function noCirculo(p, { x, y, raio }) {
  return Math.hypot(p.x - x, p.y - y) <= raio + FOLGA;
}

export function noCone(p, { x, y, direcao, raio, angulo }) {
  const dx = p.x - x;
  const dy = p.y - y;
  if (Math.hypot(dx, dy) > raio + FOLGA) return false;
  const desvio = Math.abs(((Math.atan2(dy, dx) * GRAUS - direcao + 540) % 360) - 180);
  return desvio <= angulo / 2 + 0.01;
}

export function naLinha(p, { x, y, direcao, raio, largura }) {
  const a = direcao / GRAUS;
  const dx = p.x - x;
  const dy = p.y - y;
  const ao = dx * Math.cos(a) + dy * Math.sin(a);
  const lado = Math.abs(dy * Math.cos(a) - dx * Math.sin(a));
  return ao >= -FOLGA && ao <= raio + FOLGA && lado <= largura / 2 + FOLGA;
}

const DENTRO = { circle: noCirculo, cone: noCone, ray: naLinha };

export const atingidos = (forma, area, criaturas) =>
  criaturas.filter((c) => c.celulas.some((p) => DENTRO[forma](p, area)));

/** Cones e linhas saem da borda do token: 4 cantos e 4 meios, cada um só para fora. */
export function origensNaBorda({ x, y, w, h }, passo = 15) {
  const lista = [];
  for (const px of [0, 0.5, 1]) for (const py of [0, 0.5, 1]) {
    if (px === 0.5 && py === 0.5) continue;
    const fora = Math.atan2(py - 0.5, px - 0.5) * GRAUS;
    for (let d = -45; d <= 45; d += passo) {
      lista.push({ x: x + px * w, y: y + py * h, direcao: (fora + d + 360) % 360 });
    }
  }
  return lista;
}

/** Mais inimigos; no empate, menos aliados. Devolve null se nenhuma área pega um inimigo. */
export function melhorArea(forma, areas, criaturas) {
  let melhor = null;
  for (const area of areas) {
    const dentro = atingidos(forma, area, criaturas);
    const inimigos = dentro.filter((c) => c.lado === "inimigo").length;
    const aliados = dentro.length - inimigos;
    if (!inimigos) continue;
    if (!melhor || inimigos > melhor.inimigos || (inimigos === melhor.inimigos && aliados < melhor.aliados)) {
      melhor = { area, dentro, inimigos, aliados };
    }
  }
  return melhor;
}
