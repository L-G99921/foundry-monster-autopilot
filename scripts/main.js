/**
 * Piloto automático dos monstros
 * Detecta o turno de um monstro com receita, monta o plano (turno.mjs) e mostra o
 * cartão só para o mestre. "Executar" marca o alvo, anda, usa o bônus e ataca.
 */
import { MOD, estaCaido, lerReceita } from "./comum.mjs";
import { desenharDisputa, fecharDisputa } from "./disputa.mjs";
import { aoUsarAtividade } from "./efeitos.mjs";
import { limparModelos } from "./habilidade.mjs";
import { corrigirQueda } from "./queda.mjs";
import { avisarReacoes } from "./reacoes.mjs";
import { rolarRecargas } from "./recarga.mjs";
import { escolherRegra, executar, jogada, opcoesDePostura, planejar } from "./turno.mjs";
import { descreverVantagem, fixarAnulacao } from "./vantagem.mjs";

const esc = (s) => foundry.utils.escapeHTML(String(s));
const log = (...a) => console.log(`${MOD} |`, ...a);

/* ---------- Configurações ---------- */
Hooks.once("init", () => {
  game.settings.register(MOD, "ativo", {
    name: "Piloto automático ligado",
    hint: "Desligue para jogar todos os monstros na mão.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MOD, "modoPadrao", {
    name: "Modo padrão",
    hint: "Confirmar: mostra o cartão e espera o clique. Automático: joga direto (só para monstros comuns; chefes sempre pedem confirmação).",
    scope: "world", config: true, type: String, default: "confirmar",
    choices: { confirmar: "Confirmar cada turno", automatico: "Automático para monstros comuns" }
  });
});

Hooks.once("init", () => {
  game.settings.register(MOD, "universal", {
    name: "Cartão universal",
    hint: "Monstro sem receita gravada ganha um cartão montado na hora, lendo a ficha. Fichas de jogador não entram. Sempre pede confirmação.",
    scope: "world", config: true, type: Boolean, default: true
  });
});

Hooks.once("setup", corrigirQueda);

Hooks.once("ready", () => {
  log(`pronto (Foundry ${game.version}, ${game.system.id} ${game.system.version})`);
  Hooks.on("dnd5e.preRollAttack", fixarAnulacao);
  Hooks.on("dnd5e.postUseActivity", aoUsarAtividade);
  // Atalho para testar no console: MonsterAutopilot.cartao()
  globalThis.MonsterAutopilot = { lerReceita, escolherRegra, modoDoTurno, plano: () => planejar(game.combat.combatant), cartao: () => mostrarCartao(game.combat) };
});

/* ---------- Só um cliente decide ---------- */
// O mestre responsável é o mestre ativo com o menor id (mesma regra do Item Piles).
// Assim dois mestres conectados nunca jogam o mesmo turno duas vezes.
function souOResponsavel() {
  return game.user.isGM && game.users.activeGM?.id === game.user.id;
}

/* ---------- Receita ---------- */
/** "automatico" só para capangas; chefe ou receita sem papel sempre confirma. */
export function modoDoTurno(receita) {
  if (receita?.papel !== "capanga") return "confirmar";
  return receita.modo ?? game.settings.get(MOD, "modoPadrao");
}

function descrever(regra) {
  if (!regra) return "Nenhuma regra serve. Jogue na mão.";
  if (regra.texto) return regra.texto;
  const f = regra.fazer ?? {};
  const partes = [];
  if (f.mover) partes.push(`move: ${f.mover}`);
  if (f.bonus) partes.push(`ação bônus: ${f.bonus}`);
  if (f.acao) partes.push(`ação: ${f.acao}${f.ataques ? ` (${f.ataques.join(" + ")})` : ""}`);
  return partes.join(" · ") || "(regra sem ação)";
}

const VERBOS = { fly: "voa", climb: "escala", burrow: "cava", swim: "nada", crawl: "rasteja" };

/** "escala 3 casa(s), desce 10 pés" ou "cava 2 casa(s), anda 8 casa(s)" */
function descreverPassos(passos, token) {
  const origem = token.document._source;
  const trechos = [];
  passos.forEach((p, i) => {
    const de = passos[i - 1] ?? origem;
    if (p.x === de.x && p.y === de.y) return;
    const verbo = VERBOS[p.action] ?? "anda";
    if (trechos.at(-1)?.verbo === verbo) trechos.at(-1).casas++;
    else trechos.push({ verbo, casas: 1 });
  });
  const desnivel = (passos.at(-1).elevation ?? origem.elevation) - origem.elevation;
  const unidade = canvas.grid.units === "ft" ? "pés" : canvas.grid.units;
  return [
    ...trechos.map(({ verbo, casas }) => `${verbo} ${casas} casa(s)`),
    ...(desnivel ? [`${desnivel > 0 ? "sobe" : "desce"} ${Math.abs(desnivel)} ${unidade}`] : [])
  ].join(", ");
}

/** O que o clique em Executar vai fazer de fato. */
function resumir({ token, alvo, passos, ataques, habilidade, bonus, furtivo, disparada, pode }) {
  if (!pode) return "";
  const partes = [habilidade?.area ? descreverArea(habilidade) : `alvo: ${alvo.name}`];
  if (passos.length) partes.push(`${disparada ? "Disparada: " : ""}${descreverPassos(passos, token)}`);
  if (bonus && !bonus.depois) partes.push(`bônus: ${bonus.atividade.item.name}${bonus.alvo ? ` em ${bonus.alvo.name}` : ""}`);
  if (ataques.length) partes.push(`ataca${ataques[0].alcance.longe ? " à distância" : ""}: ${ataques.map((a) => a.atividade.item.name).join(" + ")}`);
  if (bonus?.tipo === "poder" && bonus.atingidos?.length) partes[partes.findIndex((p) => p.startsWith("bônus:"))] += ` (pega: ${bonus.atingidos.map((t) => t.name).join(", ")})`;
  if (furtivo) partes.push(`${furtivo} se acertar`);
  if (bonus?.depois) partes.push(`depois, bônus: ${bonus.atividade.item.name}`);
  if (habilidade && !habilidade.area) partes.push(`usa ${habilidade.atividade.item.name}`);
  return partes.join(" · ");
}

function descreverArea({ atividade, atingidos, centro }) {
  const nomes = atingidos.map((t) => t.name).join(", ") || "ninguém de pé";
  return `${atividade.item.name}${centro ? ` centrado em ${centro.name}` : ""} · pega: ${nomes}`;
}

/* ---------- Turno ---------- */
Hooks.on("updateCombat", async (combat, changed) => {
  if (!("turn" in changed || "round" in changed)) return;
  if (!souOResponsavel()) return;
  limparModelos(combat.scene ?? canvas.scene, (f) => f.atePassarTurno);
  if (!game.settings.get(MOD, "ativo")) return;
  const daVez = combat.combatant;
  await rolarRecargas(daVez);
  // O turno pode ter passado enquanto o dado rolava.
  if (combat.combatant === daVez) await mostrarCartao(combat, { inicioDoTurno: true });
});

/* ---------- Concentração e reações ---------- */
Hooks.on("deleteActiveEffect", (efeito) => {
  if (!efeito.statuses.has("concentrating") || !souOResponsavel()) return;
  for (const cena of game.scenes) limparModelos(cena, (f) => f.concentracao === efeito.uuid);
});

Hooks.on("createChatMessage", (message) => {
  if (!souOResponsavel()) return;
  fecharDisputa(message);
  if (game.settings.get(MOD, "ativo")) avisarReacoes(message);
});

async function mostrarCartao(combat, { inicioDoTurno = false } = {}) {
  const c = combat?.combatant;
  const actor = c?.actor;
  const receita = lerReceita(actor);
  if (!receita) return; // monstro sem receita: o mestre joga na mão

  if (estaCaido(actor)) return log(`${c.name} está com 0 PV: sem cartão`);

  const plano = planejar(c, { inicioDoTurno });
  // No automático, o cartão só aparece se sobrou algo para o mestre fazer.
  const automatico = modoDoTurno(receita) === "automatico";
  if (automatico && plano.pode && !plano.naMao.length) {
    try {
      if (await executar(plano)) return;
    } catch (erro) {
      console.error(`${MOD} |`, erro);
    }
    ui.notifications.warn(`${c.name}: o turno automático parou no meio. Termine na mão.`);
    return;
  }

  const avisos = [];
  if (receita.duvida) avisos.push("Não entendi os Ataques Múltiplos desta ficha: confira quantos são.");
  if (automatico) avisos.push("Modo automático: não foi possível jogar sozinho.");
  if (plano.motivo) avisos.push(plano.motivo);
  avisos.push(...plano.avisos);
  if (plano.naMao.length) avisos.push(`Na mão: ${plano.naMao.join("; ")}.`);
  const resumo = resumir(plano);
  const vantagem = plano.vantagem ? descreverVantagem(plano.vantagem) : "";

  const content = `
    <div class="monster-autopilot-card" data-combat="${combat.id}" data-combatant="${c.id}">
      <h3>🤖 ${esc(c.name)}${receita.universal ? ` <small>universal</small>` : ""}</h3>
      <p class="plano">${esc(descrever(plano.regra))}</p>
      ${resumo ? `<p class="resumo">▶ ${esc(resumo)}</p>` : ""}
      ${vantagem ? `<p class="vantagem">🎲 ${esc(vantagem)}</p>` : ""}
      ${avisos.map((a) => `<p class="aviso">${esc(a)}</p>`).join("")}
      ${receita.lembrar?.length ? `<p class="lembrar">Também tem: ${esc(receita.lembrar.join(", "))}.</p>` : ""}
      <div class="botoes">
        <button type="button" data-sp-acao="executar" ${plano.pode ? "" : "disabled"}><i class="fas fa-play"></i> Executar</button>
        <button type="button" data-sp-acao="pular"><i class="fas fa-forward"></i> Pular</button>
      </div>
    </div>`;
  await ChatMessage.create({
    content,
    whisper: [game.user.id],
    speaker: { alias: "Piloto automático" },
    flags: { [MOD]: { cartao: true, regra: plano.indice, alvo: plano.alvo?.id ?? null } }
  });
}

/* ---------- Botões do cartão ---------- */
const ROTULOS = { executado: "✔ Turno executado", manual: "✋ Turno na mão", mudou: "↻ O plano mudou: veja o cartão novo" };
const emUso = new Set(); // cartões já clicados, enquanto a flag não é gravada

Hooks.on("renderChatMessageHTML", desenharDisputa);
Hooks.on("renderChatMessageHTML", (message, html) => {
  if (!message.getFlag(MOD, "cartao")) return;
  const botoes = html.querySelectorAll("[data-sp-acao]");
  const estado = message.getFlag(MOD, "estado");
  if (estado) {
    botoes.forEach((b) => { b.disabled = true; });
    const p = document.createElement("p");
    p.className = "estado";
    p.textContent = ROTULOS[estado] ?? estado;
    html.querySelector(".monster-autopilot-card")?.append(p);
    return;
  }
  botoes.forEach((btn) => btn.addEventListener("click", () => {
    if (btn.dataset.spAcao === "executar" && perguntarPostura(message, btn)) return;
    botoes.forEach((b) => { b.disabled = true; });
    return resolverCartao(message, btn);
  }));
});

const POSTURAS = {
  avancar: { nome: "Avançar", icone: "fa-person-running" },
  distancia: { nome: "Manter distância", icone: "fa-bullseye" }
};

function rotuloDaOpcao({ postura, plano }) {
  if (plano.habilidade) return { nome: `Usar ${plano.habilidade.atividade.item.name}`, icone: "fa-wand-magic-sparkles" };
  if (postura === "arma") return { nome: `Atirar com ${plano.ataques[0].atividade.item.name}`, icone: "fa-bullseye" };
  return POSTURAS[postura];
}

/** O cartão ainda descreve a jogada certa? */
const cartaoVale = (message, plano) =>
  plano.indice === message.flags[MOD].regra && (plano.alvo?.id ?? null) === message.flags[MOD].alvo;

/**
 * Troca "Executar" pelas posturas possíveis. Devolve false se não há o que perguntar
 * (uma jogada só, ou cartão vencido): aí segue o caminho normal, que confere tudo.
 */
function perguntarPostura(message, btn) {
  const cartao = btn.closest(".monster-autopilot-card");
  const combatant = game.combats.get(cartao.dataset.combat)?.combatants.get(cartao.dataset.combatant);
  if (!souOResponsavel() || !combatant?.actor || combatant.parent.combatant?.id !== combatant.id) return false;
  if (estaCaido(combatant.actor) || !cartaoVale(message, planejar(combatant))) return false;
  const opcoes = opcoesDePostura(combatant);
  if (opcoes.length < 2) return false;

  const lista = document.createElement("div");
  lista.className = "posturas";
  for (const opcao of opcoes) {
    const { nome, icone } = rotuloDaOpcao(opcao);
    const vantagem = opcao.plano.vantagem ? descreverVantagem(opcao.plano.vantagem) : "";
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.spAcao = "executar";
    b.innerHTML = `<strong><i class="fas ${icone}"></i> ${esc(nome)}</strong>
      <span>${esc(resumir(opcao.plano))}</span>${vantagem ? `<span>🎲 ${esc(vantagem)}</span>` : ""}`;
    b.addEventListener("click", () => {
      cartao.querySelectorAll("[data-sp-acao]").forEach((x) => { x.disabled = true; });
      return resolverCartao(message, b, opcao);
    });
    lista.append(b);
  }
  btn.closest(".botoes").before(lista);
  btn.remove();
  return true;
}

/** Cada cartão vale um clique só. O estado fica na mensagem e sobrevive ao F5. */
async function resolverCartao(message, btn, opcao) {
  if (emUso.has(message.id) || message.getFlag(MOD, "estado")) return;
  emUso.add(message.id);
  const { combat, combatant: id } = btn.closest(".monster-autopilot-card").dataset;
  const combatant = game.combats.get(combat)?.combatants.get(id);
  const nome = combatant?.name ?? "Monstro";
  let estado = "manual";
  try {
    if (btn.dataset.spAcao === "pular") {
      ui.notifications.info(`${nome}: turno na mão.`);
    } else {
      estado = await executarCartao(message, combatant, nome, opcao);
    }
  } finally {
    await message.setFlag(MOD, "estado", estado);
    emUso.delete(message.id);
  }
}

/** Refaz o plano na hora do clique e só age se ainda é a jogada que o mestre viu. */
async function executarCartao(message, combatant, nome, opcao) {
  const parar = (motivo) => { ui.notifications.warn(`${nome}: ${motivo}`); return "manual"; };
  if (!souOResponsavel()) return parar("outro mestre é o responsável agora.");
  if (!combatant?.actor || combatant.parent.combatant?.id !== combatant.id) return parar("não é mais o turno dele.");
  if (estaCaido(combatant.actor)) return parar("está com 0 PV.");

  const plano = planejar(combatant, { postura: opcao?.postura });
  if (opcao ? jogada(plano) !== opcao.jogada : !cartaoVale(message, plano)) {
    await mostrarCartao(combatant.parent);
    return "mudou";
  }
  if (!await executar(plano)) return parar("o turno não foi até o fim. Termine na mão.");
  return "executado";
}
