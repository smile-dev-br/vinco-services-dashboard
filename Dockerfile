FROM node:24-alpine
ENV NODE_ENV=production NODE_NO_WARNINGS=1 PORT=9081 DATA_DIR=/data
RUN apk add --no-cache docker-cli docker-cli-compose docker-cli-buildx git
WORKDIR /app
# Docsify (wiki das pastas de documentação), baixado no build e servido localmente: funciona sem internet.
ARG DOCSIFY_VERSION=4.13.1
RUN set -e; B="https://cdn.jsdelivr.net/npm/docsify@${DOCSIFY_VERSION}/lib"; D=/app/vendor/docsify; \
    mkdir -p "$D/themes" "$D/plugins"; \
    wget -qO "$D/docsify.min.js" "$B/docsify.min.js"; \
    wget -qO "$D/themes/vue.css" "$B/themes/vue.css"; \
    wget -qO "$D/themes/dark.css" "$B/themes/dark.css"; \
    wget -qO "$D/plugins/search.min.js" "$B/plugins/search.min.js"; \
    wget -qO "$D/plugins/zoom-image.min.js" "$B/plugins/zoom-image.min.js"
COPY server ./server
COPY public ./public
EXPOSE 9081
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:${PORT}/api/state >/dev/null || exit 1
CMD ["node", "server/server.js"]
