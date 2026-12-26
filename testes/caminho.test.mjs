import test from "node:test"; import assert from "node:assert/strict";
import { buscarCaminho } from "../scripts/caminho.mjs";
const ir = (peso) => buscarCaminho({ objetivo: ([x, y]) => x === 4 && y === 0, estimativa: ([x, y]) => Math.max(Math.abs(4 - x), Math.abs(y)),
  podeAndar: (_, [x, y]) => Math.abs(y) <= 1, pesoDe: peso }).caminho;
test("reto quando tudo custa igual", () => assert.equal(ir(() => 1).every(([, y]) => y === 0), true));
test("desvia da rocha quando o desvio sai mais barato", () => assert.equal(ir((_, [x, y]) => (y === 0 && x > 0 && x < 4 ? 2 : 1)).some(([x, y]) => x === 2 && y !== 0), true));
