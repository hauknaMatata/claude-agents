FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates ripgrep && rm -rf /var/lib/apt/lists/* \
 && npm install -g @anthropic-ai/claude-code@latest && npm cache clean --force && claude --version
WORKDIR /app
COPY agent.js mcp.js programy.js ./
COPY --chmod=755 zaloguj.sh /usr/local/bin/zaloguj
RUN mkdir /praca && chown node:node /praca /home/node
ENV DISABLE_AUTOUPDATER=1
ENV HOME=/home/node
USER node
CMD ["node", "agent.js"]
