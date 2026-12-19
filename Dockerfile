FROM rust:1-bookworm AS obra
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
# compila as dependências antes, para reaproveitar quando muda só o código
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -rf src
COPY src src
RUN touch src/main.rs && cargo build --release --locked

FROM debian:bookworm-slim
WORKDIR /app
COPY --from=obra /app/target/release/pubg-xupa /usr/local/bin/pubg-xupa
COPY config.json ./
COPY public public
# devolve ao sistema a memória usada para ler a telemetria (sem isso, fica presa depois do Atualizar)
ENV MALLOC_ARENA_MAX=2 MALLOC_TRIM_THRESHOLD_=131072 MALLOC_MMAP_THRESHOLD_=131072
CMD ["pubg-xupa"]
