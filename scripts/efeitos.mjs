/**
 * Som, ondas e troca de forma ao usar um item da ficha. Vale para o piloto e para o clique na mão:
 * o gatilho é o uso da atividade. Receita: `efeitos: [{ item, som, volume, ondas, forma }]`.
 * Os visuais usam o Sequencer e o JB2A; sem eles, ficam só o som e a troca de imagem.
 */
import { MOD, lerReceita, naCena, normalizar, outros, retangulo } from "./comum.mjs";
import { distanciaCasas } from "./caminho.mjs";

const efeitoDe = (actor, nome) =>
  lerReceita(actor)?.efeitos?.find((e) => normalizar(e.item) === normalizar(nome)) ?? null;

const temVisuais = () => !!game.modules.get("sequencer")?.active && !!globalThis.Sequence;
const noBanco = (caminho) => globalThis.Sequencer?.Database?.entryExists(caminho);
const esperar = (ms) => new Promise((r) => { setTimeout(r, ms); });

const FORMA = "forma"; // flag do token: { item, original }
const naForma = (token) => token.document.getFlag(MOD, FORMA) ?? null;

/** Usar "Mudar de Forma" de novo desfaria a troca: o piloto não repete. */
export const jaTransformado = (token, nome) =>
  !!naForma(token) && !!efeitoDe(token.actor, nome)?.forma;

let ultimaTroca = Promise.resolve();
/** Espera a troca de forma acabar, para o uivo não sair antes dela. */
export const terminarTroca = () => ultimaTroca;

/** Ligado a "dnd5e.postUseActivity": roda só no cliente de quem usou o item. */
export function aoUsarAtividade(atividade) {
  const { actor, item } = atividade;
  const efeito = efeitoDe(actor, item?.name);
  const token = actor?.token?.object ?? actor?.getActiveTokens()[0];
  if (!efeito || !token) return;
  const falhou = (erro) => console.error(`${MOD} | efeito de ${item.name}`, erro);
  if (efeito.forma) ultimaTroca = trocarForma(token, efeito).catch(falhou);
  else {
    tocarSom(efeito);
    if (efeito.ondas) soltarOndas(token, efeito.ondas).catch(falhou);
  }
}

function tocarSom({ som, volume = 0.8 }) {
  if (som) foundry.audio.AudioHelper.play({ src: som, volume, autoplay: true, loop: false }, true);
}

/* ---------- Ondas ---------- */
/** Ondas que saem do token até `raio` pés, uma atrás da outra. */
async function soltarOndas(token, { raio = 30, quantas = 4, intervalo = 550, animacao = "jb2a.soundwave.02.blue", cinza = false }) {
  if (!temVisuais() || !noBanco(animacao)) return;
  const casas = 2 * naCena(raio, "ft") / canvas.grid.distance + token.document.width;
  const sequencia = new Sequence({ moduleName: MOD, softFail: true });
  for (let i = 0; i < quantas; i++) {
    const onda = sequencia.effect().file(animacao).atLocation(token).size(casas, { gridUnits: true })
      .scaleIn(0.1, 1100, { ease: "easeOutQuad" }).fadeIn(150).fadeOut(600).duration(1700)
      .delay(i * intervalo).belowTokens();
    if (cinza) onda.filter("ColorMatrix", { saturate: -1, brightness: 1.2 });
  }
  await sequencia.play();
}

/* ---------- Forma ---------- */
/** Alterna: de novo com o mesmo item, volta ao que era. A imagem que faltar é ignorada; o tamanho muda assim mesmo. */
async function trocarForma(token, efeito) {
  const doc = token.document;
  const atual = naForma(token);
  const { imagem, tamanho = doc.width } = efeito.forma;
  const achou = !atual && !!imagem && await foundry.canvas.srcExists(imagem);
  if (!atual && imagem && !achou) ui.notifications.warn(`${token.name}: não achei a imagem ${imagem}. Troquei só o tamanho.`);
  const novo = atual ? atual.original
    : { src: achou ? imagem : doc.texture.src, width: tamanho, height: tamanho };
  const antes = { src: doc._source.texture.src, width: doc._source.width, height: doc._source.height };

  tocarSom(efeito);
  if (temVisuais() && noBanco("jb2a.smoke.puff.centered.grey")) {
    const casas = Math.max(novo.width, doc.width) * 2.5;
    new Sequence({ moduleName: MOD, softFail: true })
      .effect().file("jb2a.smoke.puff.centered.grey").atLocation(token).size(casas, { gridUnits: true })
      .effect().file("jb2a.smoke.puff.centered.grey").atLocation(token).size(casas * 1.2, { gridUnits: true }).delay(250).randomRotation()
      .play();
    await esperar(500); // a fumaça cobre a troca
  }
  if (novo.width !== doc.width || novo.height !== doc.height) {
    // "displace" não conta como deslocamento do turno.
    await doc.move([{ ...lugarPara(token, novo), width: novo.width, height: novo.height, action: "displace" }], { animate: false });
  }
  await doc.update({
    "texture.src": novo.src,
    ...(atual ? { [`flags.${MOD}.-=${FORMA}`]: null } : { [`flags.${MOD}.${FORMA}`]: { item: efeito.item, original: antes } })
  }, { animate: false });
  await esperar(900); // o rosnado termina antes do que vier depois
}

/** Ao crescer, o token estica para o lado que estiver livre de criaturas e paredes. */
function lugarPara(token, { width, height }) {
  const doc = token.document;
  const { x, y } = doc._source;
  const g = canvas.grid.size;
  const [dx, dy] = [width - doc.width, height - doc.height];
  if (dx <= 0 && dy <= 0) return { x, y };
  const vizinhos = outros(token).filter((t) => t.actor.system.isCreature).map((t) => retangulo(t.document));
  const meio = doc.getCenterPoint(doc._source);
  const cabe = (p) => {
    const ret = retangulo({ _source: { ...doc._source, width, height } }, p);
    const centro = { x: p.x + (width * g) / 2, y: p.y + (height * g) / 2 };
    return canvas.dimensions.sceneRect.contains(centro.x, centro.y)
      && !vizinhos.some((v) => distanciaCasas(ret, v) === 0)
      && !token.checkCollision(centro, { origin: meio, type: "move", mode: "any" });
  };
  const opcoes = [[0, 0], [-dx, 0], [0, -dy], [-dx, -dy]].map(([a, b]) => ({ x: x + a * g, y: y + b * g }));
  return opcoes.find(cabe) ?? opcoes[0];
}
