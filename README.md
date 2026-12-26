# Monster Autopilot

Módulo para o Foundry VTT que joga o turno dos monstros em D&D 5e. Ele lê a ficha, escolhe alvo, caminho e ataques, e mostra o plano num cartão que só o mestre vê. Nada acontece até você clicar em **Executar**.

*In English: a Foundry VTT module that plans each monster's turn from its D&D 5e sheet and runs it after the GM clicks once. The interface is in Portuguese for now.*

> **Beta.** Faça backup do seu mundo antes de usar.

## Requisitos

| Item | Versão |
|---|---|
| Foundry VTT | 14 (testado no 14.371) |
| Sistema dnd5e | 6 (testado no 6.1.2) |
| Cena | Grade quadrada |

O [Automated Conditions 5e](https://foundryvtt.com/packages/automated-conditions-5e) é opcional. Com ele, as condições dão vantagem e desvantagem nas rolagens.

## Instalar

1. Na tela inicial do Foundry, abra **Módulos** e clique em **Instalar módulo**.
2. Cole este endereço em **URL do manifesto** e clique em **Instalar**:

   ```text
   https://github.com/L-G99921/foundry-monster-autopilot/releases/latest/download/module.json
   ```

3. Entre no mundo, abra **Configurações > Gerenciar módulos** e marque **Monster Autopilot**.

## Jogar um turno

1. Ponha monstros e personagens na cena. Os monstros precisam da disposição **Hostil**, e o grupo, da **Amigável**.
2. Comece o combate. No turno do monstro, o cartão aparece no chat.
3. Clique em **Executar** para seguir o plano ou em **Pular** para jogar na mão.
4. Aplique o dano no cartão do dnd5e. O módulo rola os dados, mas não tira pontos de vida.

Fichas que pertencem a jogadores não recebem cartão.

## O que ele faz

- Lê Ataques Múltiplos em português e em inglês.
- Usa sopros, magias de área e outros poderes com teste de resistência, e controla os usos.
- Não solta área que pegue mais aliados do que inimigos.
- Escolhe entre corpo a corpo e distância.
- Anda, voa, escala e cava, conforme os deslocamentos da ficha.
- Considera Táticas de Matilha, Ataque Furtivo e Aparar.

## O que ele não faz

- Magias sem teste de resistência, como cura e teletransporte
- Invocações e ações lendárias
- Áreas em cubo
- Fuga
- Efeitos de começo de turno

O que a ficha tem e o módulo não usa aparece no cartão, em **Também tem**.

## Monstro no teto ou no telhado

- **Teto:** ponha a elevação no token e escolha a ação de movimento **Escalar**. Quem tem Patas de Aranha, ou característica parecida, não cai.
- **Telhado:** crie uma região na altura do telhado com o comportamento **Definir superfície**, e outra no chão, com elevação 0.
- **Rocha:** só cava rocha quem tem uma característica que permita. As paredes da caverna precisam formar um contorno fechado.

## Personalizar um monstro

Dá para gravar uma receita na ficha e dizer quem o monstro ataca, em que ordem e quando. Veja [Receitas](docs/receitas.md).

## Configurações

| Configuração | O que faz |
|---|---|
| Piloto automático ligado | Liga ou desliga o módulo |
| Modo padrão | Pede confirmação sempre ou joga direto os monstros comuns com receita |
| Cartão universal | Monta cartão para monstro sem receita |

## Relatar um problema

Abra uma [issue](https://github.com/L-G99921/foundry-monster-autopilot/issues) com as versões do Foundry e do dnd5e, um print do cartão e os erros do console (**F12**).

## Uso de IA

O código foi escrito com ajuda do Claude, da Anthropic. O módulo não usa IA quando roda: ele segue regras fixas e não envia dados para fora do Foundry.

## Licença

[MIT](LICENSE). Este módulo não é oficial nem tem vínculo com a Wizards of the Coast ou a Foundry Gaming.
