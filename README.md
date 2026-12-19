# PUBG_XUPA

Painel do trio **MacGyveR89, Kartagos e uilidam** no PUBG, com dados da [API oficial do PUBG](https://developer.pubg.com).

## O que tem
- **Visão geral:** conta inteira (vitórias, K/D, dano médio, headshot), médias por partida, forma recente, arma favorita e bots.
- **Partidas:** todas as partidas guardadas, com kills, derrubadas, assistências, headshots, maior distância de kill, dano, dano por minuto e quem matou. Filtros de jogador, período, modo e mapa.
- **Partida:** time, feed de kills e **replay no mapa** (rota, pouso, zona, kills e mortes), com play e velocidade.
- **Armas:** ranking por kills, derrubadas, dano, vezes pega e vezes equipada, no período (telemetria) e na conta (maestria de armas).
- **Mapa:** onde o trio cai e mapa de calor de kills e mortes.
- **Kills por dia:** placar de dias em 1º, gráfico por dia (mais novo à esquerda) e histórico de partidas, cada uma com o consolidado do grupo e uma linha por jogador. Também traz destaques de cada dia, recordes, quem morre primeiro, kills sozinho (com o resto do time caído ou morto), dano recebido, quem derrubou e levantou quem, granadas e distância a pé ou de veículo.
- **MVP do trio e Regras:** nota por partida com pontuação editável na aba Regras, protegida por senha.
- **Temporada e Comparativo do trio.**
- **Guia:** salas secretas de cada mapa, mapa datamined, setup de áudio do SteelSeries Sonar, opções de abertura da Steam e vídeos.

## Regras
- O filtro "Quem jogou" (tudo, trio ou cada dupla) vale em todas as abas com partidas e continua escolhido ao trocar de aba.
- Kill de bot não soma: aparece entre parênteses, `7 (+2)`. Conta inteira, temporada e maestria vêm somadas da API e incluem bots.
- O dia só conta vitória com 5 partidas ou mais do grupo no filtro escolhido; com menos, fica marcado "Dia sem contar".

## Histórico
A API guarda só 14 dias de partidas. O servidor salva tudo o que baixa no cache, então o histórico cresce a cada **Atualizar**. Se ninguém atualizar por mais de 14 dias, as partidas desse intervalo se perdem.

## Rodar
Precisa de Node 20 ou mais novo, sem dependências.

```
set PUBG_API_KEY=sua-chave
npm start
```

Variáveis:
- `PUBG_API_KEY` (obrigatória): chave gratuita do developer.pubg.com. Nunca vai para o navegador.
- `SENHA_REGRAS` (opcional): senha para editar a pontuação do MVP. Sem ela, a edição fica desligada.
- `PORT`: porta (padrão 8089, só localhost).
- `CACHE_DIR`: pasta do cache (padrão `./cache`). No Railway, aponte para um volume.

Os jogadores ficam em `config.json`, com a grafia exata da API.

Imagens dos mapas e nomes das armas: [pubg/api-assets](https://github.com/pubg/api-assets). Projeto de fãs, sem ligação com a KRAFTON.
