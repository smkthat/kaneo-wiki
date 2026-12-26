# Both stages use the same local build of the pinned Kaneo revision.
FROM kaneo-wiki-host:b93f839e AS build
USER root
WORKDIR /build
RUN corepack enable pnpm && corepack prepare pnpm@10.32.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml LICENSE ./
COPY vendor/ vendor/
COPY plugins/wiki/package.json plugins/wiki/
RUN pnpm install --frozen-lockfile
COPY plugins/wiki/ plugins/wiki/
RUN pnpm build && pnpm --filter kaneo-plugin-wiki pack --pack-destination /tmp && \
    mkdir -p /kaneo/node_modules/kaneo-plugin-wiki && \
    node plugins/wiki/scripts/licenses.mjs --check /tmp/kaneo-plugin-wiki-*.tgz && \
    tar -xzf /tmp/kaneo-plugin-wiki-*.tgz -C /kaneo/node_modules/kaneo-plugin-wiki --strip-components=1 && \
    cd /tmp && sha256sum kaneo-plugin-wiki-*.tgz > /kaneo/SHA256SUMS

FROM kaneo-wiki-host:b93f839e
ARG HOST_ID
ARG PREVIEW_ID
LABEL org.opencontainers.image.title="Kaneo with Wiki (local preview)" \
      app.kaneo.wiki.preview="$PREVIEW_ID" \
      org.opencontainers.image.base.name="kaneo-wiki-host:b93f839e" \
      org.opencontainers.image.base.digest="$HOST_ID" \
      org.opencontainers.image.source="https://github.com/smkthat/kaneo-wiki" \
      app.kaneo.host.revision="b93f839e648ecf644f1d4af6c4e1ce268ebb5b51"
COPY --from=build /kaneo/ /kaneo/
COPY --chmod=0644 vendor/kaneo-editor/LICENSE /kaneo/KANEO-LICENSE
COPY --chmod=0644 ops/host/kaneo.config.mjs /kaneo/kaneo.config.mjs
COPY --chmod=0644 ops/install/policy.mjs /opt/wiki/policy.mjs
COPY --chmod=0644 ops/preview/preview-start.sh /kaneo/preview-start.sh
ENV KANEO_CONFIG=/kaneo/kaneo.config.mjs
