# Single-container prototype: Caddy is the only public listener.
# Next.js and the Orchestrator stay bound to loopback behind the gateway.
FROM caddy:2.10.2-alpine AS caddy

FROM node:22-bookworm-slim
ENV PORT=10000
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates bash \
  && rm -rf /var/lib/apt/lists/*

COPY --from=caddy /usr/bin/caddy /usr/bin/caddy
COPY . .

RUN corepack enable \
  && corepack prepare pnpm@9.15.0 --activate \
  && pnpm install --frozen-lockfile \
  && pnpm db:generate \
  && pnpm --filter @aicomp/orchestrator build \
  && pnpm --filter @aicomp/web build

ENV NODE_ENV=production

COPY deploy/Caddyfile /etc/caddy/Caddyfile
RUN chmod +x /app/deploy/start.sh \
  && PORT=10000 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile \
  && bash -n /app/deploy/start.sh

EXPOSE 10000
CMD ["/app/deploy/start.sh"]
