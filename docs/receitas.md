# Receitas

A receita diz como um monstro joga. Sem receita, o módulo monta um plano pela ficha (cartão universal). Grave uma receita quando o monstro tiver alvo preferido, fases ou tática própria.

## Gravar uma receita

1. Selecione o token do monstro.
2. Crie uma macro do tipo **Script** com o código abaixo e execute.

```js
const receita = {
  versao: 1,
  papel: "chefe",
  alvo: { prioridade: [{ tipo: "menor_pv" }, { tipo: "mais_perto" }] },
  regras: [
    {
      se: { recargaPronta: "Sopro de Fogo", inimigosEm: { raio: 15, min: 2 } },
      fazer: { mover: "nenhum", acao: "Sopro de Fogo" },
      texto: "Sopra fogo em dois ou mais."
    },
    {
      se: {},
      fazer: { mover: "ate_alvo", ataques: ["Mordida", "Mordida"], disparada: true },
      texto: "Morde o mais ferido."
    }
  ]
};
const ator = game.actors.get(token.actor.id);
await ator.unsetFlag("monster-autopilot", "receita");
await ator.setFlag("monster-autopilot", "receita", receita);
```

Os nomes em `acao`, `ataques` e `recargaPronta` precisam ser iguais aos dos itens da ficha.

## Como o módulo lê

O módulo segue as regras de cima para baixo e usa a primeira em que tudo no `se` vale. `"se": {}` vale sempre, então fica por último.

## Apagar uma receita

Selecione o token e execute:

```js
await game.actors.get(token.actor.id).unsetFlag("monster-autopilot", "receita");
```

O monstro volta a usar o cartão universal.

## Campos

| Campo | Exemplo | Significado |
|---|---|---|
| `versao` | `1` | Versão do esquema |
| `papel` | `"capanga"` ou `"chefe"` | Chefe, ou receita sem papel, sempre pede confirmação |
| `modo` | `"confirmar"` | Opcional; sobrepõe o padrão do mundo, só para capangas |
| `alvo.prioridade` | lista de `{ "tipo": ... }` | Primeiro critério que achar alguém vence. Tipos: `ator` (com o nome), `protegendo`, `mais_perto`, `menor_pv`, `quem_atacou`, `cercado`, `agarrado` |
| (lados) | | Quem a receita manda atacar por nome é inimigo, nos dois sentidos, mesmo com a mesma disposição de token. Sem isso, inimigo é quem tem disposição oposta |
| `postura` | `"avancar"`, `"misto"`, `"distancia"` | Padrão `avancar`. `misto`: atira de longe e só avança se chegar a bater neste turno. `distancia`: atira sempre que der e só bate em quem já está ao alcance |
| `regras[].fazer.postura` | `"distancia"` | A postura só desta regra; vale mais que a geral |
| `regras[].se` | `{ "hpAbaixo": 0.5 }` | Condições; todas precisam valer. `{}` = sempre. Condição que o módulo ainda não conhece vale como falsa |
| `regras[].se.alvoAlcance` | `"longe"` ou `"perto"` | "longe": nem andando fica corpo a corpo com um alvo |
| `regras[].fazer.mover` | `"ate_alvo"`, `"fugir"`, `"nenhum"` | Movimento. `fugir` só aparece no cartão como lembrete: mova o token você mesmo |
| `regras[].fazer.disparada` | `true` | Se ninguém estiver ao alcance, usa a ação para andar o dobro. `"acao": "Disparada"` corre sempre |
| `regras[].alvo` | `{ "prioridade": [...] }` | Alvo só desta regra; vale mais que o da receita |
| `alvo.prioridade` | `{ "tipo": "cercado" }`, `{ "tipo": "agarrado" }` | Inimigo que já tem um aliado do monstro colado; quem o monstro está segurando |
| `regras[].se.vagas` | `{ "chave": "agarrar", "max": 2 }` | Só `max` monstros do combate fazem a regra, uma vez cada |
| `regras[].se.agarrando` | `true` | O monstro está segurando alguém |
| `regras[].se.aliadoCaiu` | `"Capitão"` | Esse token está com 0 PV ou morto. Fuga não é detectada |
| `regras[].fazer.furtivo` | `"Sneak Attack"` | Item com o dano extra |
| `regras[].fazer.bonusDepois` | `true` | O bônus vem depois do ataque |
| `regras[].fazer.bonusPericia` | `"ste"` | Perícia rolada no bônus, sussurrada ao mestre (esconder-se) |
| `regras[].se.recargaPronta` | `"Sopro de Fogo"` | O item existe na ficha e tem uso sobrando |
| `regras[].se.areaPega` | `{ "acao": "Fire Breath", "min": 2 }` | A melhor posição da área pega pelo menos `min` inimigos, e mais inimigos do que aliados |
| `regras[].se.alvoEm` | `30` | Algum alvo fica a essa distância, em pés, contando o deslocamento |
| `regras[].fazer.bonus` | `"Arrasto"` | Item da ação bônus, ou o que vem junto do ataque (Tentáculos + Mordida). Sem usos ou sem alvo ao alcance, o turno segue sem ele e o cartão avisa |
| `regras[].fazer.acao` | `"Ataques Múltiplos"` | Item da ação |
| `regras[].fazer.ataques` | `["Clava", "Clava"]` | Ataques na ordem |
| `regras[].fazer.distancia` | `["Longbow"]` | O que usar se o corpo a corpo não alcançar. Sem isto: os próprios `ataques`, se também servirem de longe (lança), ou um ataque com a primeira arma à distância da ficha |
| `regras[].fazer.alcance` | `60` | Alcance em pés da habilidade de alvo único, quando a ficha só o traz no texto |
| `regras[].fazer.area` | `{ "centro": "Rei" }` | Token em que a esfera é centrada |
| `efeitos` | `[{ "item": "Uivo", "som": "...", "volume": 0.8, "ondas": { "raio": 30, "quantas": 4, "cinza": true } }]` | Som e ondas ao usar o item. `raio` em pés; `animacao` troca o visual (nome do banco do Sequencer) |
| `efeitos[].forma` | `{ "imagem": "...", "tamanho": 2 }` | Troca a imagem e o tamanho do token (em casas) |
| `reacoes` | `[{ "quando": "cura", "em": "Rei", "acao": "Counterspell", "texto": "..." }]` | Aviso de reação. Existem `"cura"` e `"acertado"` (`{ "quando": "acertado", "acao": "Parry", "ca": 2 }`) |
| `regras[].texto` | frase | O que aparece no cartão |
| `nunca` | lista | Lembretes para o mestre (não automatizados) |
