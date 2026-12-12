FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates tar && rm -rf /var/lib/apt/lists/*
# Official Stockfish 17: avx2 build plus generic x86-64 fallback; entrypoint picks one from /proc/cpuinfo.
RUN set -e; mkdir -p /opt/stockfish /tmp/sf && cd /tmp/sf \
 && for v in x86-64-avx2 x86-64; do \
      curl -fsSL -o sf-$v.tar https://github.com/official-stockfish/Stockfish/releases/download/sf_17/stockfish-ubuntu-$v.tar; \
      tar -xf sf-$v.tar; cp stockfish/stockfish-ubuntu-$v /opt/stockfish/stockfish-$v; rm -rf stockfish; \
    done \
 && mv /opt/stockfish/stockfish-x86-64-avx2 /opt/stockfish/stockfish-avx2 \
 && mv /opt/stockfish/stockfish-x86-64 /opt/stockfish/stockfish-generic \
 && test -x /opt/stockfish/stockfish-avx2 && test -x /opt/stockfish/stockfish-generic \
 && rm -rf /tmp/sf
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts ./scripts
RUN npm ci
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json ./
COPY src ./src
COPY server ./server
RUN npm run build && chmod +x server/entrypoint.sh
ENV PORT=8080 DATA_DIR=/data ENGINE_THREADS=3 STATIC_DIR=/app/dist
VOLUME /data
EXPOSE 8080
ENTRYPOINT ["/app/server/entrypoint.sh"]
CMD ["npx", "tsx", "server/index.ts"]
