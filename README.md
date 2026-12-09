# PUBG_XUPA

Painel do trio **MacGyveR89, Kartagos e uilidam** no PUBG, com dados da [API oficial do PUBG](https://developer.pubg.com).

## O que tem
- **Visão geral:** conta inteira (vitórias, K/D, dano médio, headshot), médias por partida, forma recente, arma favorita e bots.
- **Partidas:** todas as partidas guardadas, com kills, derrubadas, assistências, headshots, maior kill, dano, dano por minuto e quem matou. Filtros de jogador, período, modo e mapa.
- **Partida:** time, feed de kills e **replay no mapa** (rota, pouso, zona, kills e mortes), com play e velocidade.
- **Armas:** ranking por kills, derrubadas, dano, vezes pega e vezes equipada, no período (telemetria) e na conta (maestria de armas).
- **Mapa:** onde o trio cai e mapa de calor de kills e mortes.
- **Temporada, Comparativo do trio e Kills por dia.**
- **Guia:** salas secretas de cada mapa, mapa datamined, setup de áudio do SteelSeries Sonar, opções de abertura da Steam e vídeos.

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
- `PORT`: porta (padrão 8089, só localhost).
- `CACHE_DIR`: pasta do cache (padrão `./cache`). No Railway, aponte para um volume.

Os jogadores ficam em `config.json`, com a grafia exata da API.

Imagens dos mapas e nomes das armas: [pubg/api-assets](https://github.com/pubg/api-assets). Projeto de fãs, sem ligação com a KRAFTON.
