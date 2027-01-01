# PUBG_XUPA

Painel do trio **MacGyveR89, Kartagos e uilidam** no PUBG, com dados da [API oficial do PUBG](https://developer.pubg.com).

## O que tem
- **Visão geral:** conta inteira (vitórias, K/D, dano médio, headshot), médias por partida, forma recente, arma favorita e bots.
- **Partidas:** todas as partidas guardadas, com kills, derrubadas, assistências, headshots, maior distância de kill, dano, dano por minuto e quem matou. Filtros de jogador, período, modo e mapa.
- **Detalhe da partida** (botão "Ver partida" ou clique numa partida)**:** time, feed de kills e **replay no mapa** (rota, pouso, zona, kills e mortes), com play e velocidade.
- **Armas:** ranking por kills, derrubadas, dano, vezes pega e vezes equipada, no período (telemetria) e na conta (maestria de armas).
- **Mapa:** onde o trio cai e mapa de calor de kills e mortes.
- **Kills por dia:** placar de dias em 1º, gráfico por dia (mais novo à esquerda) e histórico de partidas, cada uma com o consolidado do grupo e uma linha por jogador. Também traz destaques de cada dia, recordes, quem morre primeiro, kills sozinho (com o resto do time caído ou morto), dano recebido, quem derrubou e levantou quem, granadas e distância a pé ou de veículo.
- **MVP** (primeira tela)**:** resumo geral do período (cartões, títulos, calendário, evolução, indicadores, mapas e recordes) e cada dia do trio aberto por item da nota e partida por partida.
- **MVP do trio e Regras:** soma de pontos no dia, com pontuação editável na aba Regras, protegida por senha.
- **Guia:** salas secretas de cada mapa, mapa datamined, setup de áudio do SteelSeries Sonar, opções de abertura da Steam e vídeos.

## Regras
- O filtro "Quem jogou" (os três ou cada dupla) vale em Kills por dia, Visão geral e Armas, e continua escolhido ao trocar de aba. Partidas custom, arcade e de treino não aparecem.
- Bot nunca conta (kill, dano, derrubada, assistência, headshot, distância, acertos). As kills de bot aparecem entre parênteses, `7 (+2 bots)`. Partidas antigas, sem o resumo novo da telemetria, ainda têm bots em dano, derrubadas e assistências. Conta inteira, temporada e maestria vêm somadas da API e incluem bots.
- O dia só conta vitória com 5 partidas ou mais do grupo no filtro escolhido; com menos, fica marcado "Dia sem contar".

## No celular
Dá para instalar como aplicativo: no Android e no computador, botão **Instalar app**; no iPhone, pelo Safari em Compartilhar, **Adicionar à Tela de Início**. Sem internet, abre com os últimos dados guardados no aparelho.

## Histórico
A API guarda só 14 dias de partidas. O servidor salva tudo o que baixa no cache, então o histórico cresce a cada **Atualizar**. Se ninguém atualizar por mais de 14 dias, as partidas desse intervalo se perdem.

## Rodar
Servidor em Rust (`src/`), página em JavaScript puro (`public/`). Com Docker:

```
docker build -t pubg-xupa .
docker run -p 8089:8089 -e PORT=8089 -e PUBG_API_KEY=sua-chave -v pubg-cache:/data -e CACHE_DIR=/data pubg-xupa
```

Sem Docker: `cargo run --release` na pasta do projeto. Testes: `cargo test`.

Variáveis:
- `PUBG_API_KEY` (obrigatória): chave gratuita do developer.pubg.com. Nunca vai para o navegador.
- `SENHA_REGRAS` (opcional): senha para editar a pontuação do MVP. Sem ela, a edição fica desligada.
- `PORT`: porta (padrão 8089, só localhost).
- `CACHE_DIR`: pasta do cache (padrão `./cache`). No Railway, aponte para um volume.

Os jogadores ficam em `config.json`, com a grafia exata da API.

Imagens dos mapas e nomes das armas: [pubg/api-assets](https://github.com/pubg/api-assets). Projeto de fãs, sem ligação com a KRAFTON.
