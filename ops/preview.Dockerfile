# Both stages use the same local build of the pinned Kaneo revision.
FROM kaneo-wiki-host:91e5d74f AS build
USER root
WORKDIR /build
RUN corepack enable pnpm && corepack prepare pnpm@10.32.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml LICENSE ./
COPY vendor/ vendor/
COPY plugins/wiki/package.json plugins/wiki/
RUN pnpm install --frozen-lockfile
COPY plugins/wiki/ plugins/wiki/
RUN pnpm build && pnpm --filter @local/kaneo-wiki pack --pack-destination /tmp && \
    mkdir -p /kaneo/node_modules/@local/kaneo-wiki && \
    node plugins/wiki/scripts/licenses.mjs --check /tmp/local-kaneo-wiki-*.tgz && \
    tar -xzf /tmp/local-kaneo-wiki-*.tgz -C /kaneo/node_modules/@local/kaneo-wiki --strip-components=1 && \
    cd /tmp && sha256sum local-kaneo-wiki-*.tgz > /kaneo/SHA256SUMS

FROM kaneo-wiki-host:91e5d74f
ARG HOST_ID
ARG PREVIEW_ID
LABEL org.opencontainers.image.title="Kaneo with Wiki (local preview)" \
      app.kaneo.wiki.preview="$PREVIEW_ID" \
      org.opencontainers.image.base.name="kaneo-wiki-host:91e5d74f" \
      org.opencontainers.image.base.digest="$HOST_ID" \
      org.opencontainers.image.source="https://github.com/smkthat/kaneo-wiki" \
      app.kaneo.host.revision="91e5d74fee1be5693c86c91e1328d32a2369b928"
COPY --from=build /kaneo/ /kaneo/
COPY --chmod=0644 vendor/kaneo-editor/LICENSE /kaneo/KANEO-LICENSE
COPY --chmod=0644 ops/kaneo.config.mjs /kaneo/kaneo.config.mjs
COPY --chmod=0644 ops/preview-start.sh /kaneo/preview-start.sh
ENV KANEO_CONFIG=/kaneo/kaneo.config.mjs
