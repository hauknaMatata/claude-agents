FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates ripgrep && rm -rf /var/lib/apt/lists/* \
 && npm install -g @anthropic-ai/claude-code@latest && npm cache clean --force && claude --version
WORKDIR /app
COPY agent.js .
RUN mkdir /praca && chown node:node /praca /home/node
ENV DISABLE_AUTOUPDATER=1
USER node
CMD ["node", "agent.js"]
