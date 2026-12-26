import test from "node:test"; import assert from "node:assert/strict";
import { alcanceNoTexto, lerMultiplos } from "../scripts/multiplos.mjs";
const ler = (t, a, h) => { const r = lerMultiplos(t, a, h); return [r.alternativas.map((x) => x.map((y) => `${y.vezes}x${y.nome}`).join("+")).join("|"), r.junto.join(), r.total]; };
const casos = [
  ["The dragon makes two Rend attacks.", ["Rend"], [], ["2xRend", "", null]],
  ["The plant makes three attacks: one with its bite and two with its tentacles.", ["Bite", "Tentacle"], [], ["1xBite+2xTentacle", "", 3]],
  ["The robot makes two Tentacle attacks or three Laser Beam attacks.", ["Laser Beam", "Tentacle"], [], ["2xTentacle|3xLaser Beam", "", null]],
  ["The guard makes two attacks, using Javelin or Longsword in any combination.", ["Javelin", "Longsword"], [], ["2xJavelin|2xLongsword", "", 2]],
  ["The scout makes two attacks, using Shortsword and Longbow in any combination.", ["Shortsword", "Longbow"], [], ["2xShortsword|2xLongbow", "", 2]],
  ["The displacer beast makes one Rend attack and one Tentacle attack.", ["Rend", "Tentacle"], [], ["1xRend+1xTentacle", "", null]],
  ["Usa o Olhar sem Rosto e faz dois ataques de Pancada. Pode trocar o Olhar sem Rosto pela Luz Dourada.", ["Pancada"], ["Olhar sem Rosto", "Luz Dourada"], ["2xPancada", "Olhar sem Rosto", 2]],
  ["O Carniçal Rastejante usa os Tentáculos Paralisantes e faz um ataque de Mordida.", ["Mordida"], ["Tentáculos Paralisantes"], ["1xMordida", "Tentáculos Paralisantes", 1]],
  ["The rust monster makes one Bite attack and uses Antennae twice.", ["Bite"], ["Antennae"], ["1xBite", "Antennae,Antennae", null]],
  ["Faz dois ataques de Garra Fria. Pode trocar um deles pelo Abraço Frio.", ["Garra", "Garra Fria"], ["Abraço Frio"], ["2xGarra Fria", "", 2]],
  ["The spy makes two melee attacks.", ["Shortsword"], [], ["", "", 2]],
  ["O pirata faz dois ataques, com Cimitarra ou Pistola em qualquer combinação.", ["Scimitar", "Pistol"], [], ["", "", 2]],
  ["A Lady faz dois ataques de Grave Strike e usa Bite.", ["Grave Strike (Vampire Form Only)", "Bite"], [], ["2xGrave Strike (Vampire Form Only)+1xBite", "", 2]]
];
for (const [t, a, h, esperado] of casos) test(t.slice(0, 60), () => assert.deepEqual(ler(t, a, h), esperado));
test("alcance", () => assert.deepEqual(["one creature within 30 feet", "uma criatura a até 9 m dele", "alcance de 1,5 m", "a até 60 pés", "nada"].map(alcanceNoTexto), [30, 30, 5, 60, null]));
