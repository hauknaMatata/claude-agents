FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates curl unzip && rm -rf /var/lib/apt/lists/*
# Sprawdzanie kodu gry. Gdy pobranie się nie uda, strona działa dalej i mówi, czego brakuje.
COPY narzedzia.sh /tmp/
RUN sh /tmp/narzedzia.sh
WORKDIR /app
COPY . .
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:8080/zdrowie').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.js"]
