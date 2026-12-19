FROM kaneo-wiki-host:ed9a40fb
USER root
WORKDIR /opt/wiki
COPY --chmod=0644 package.json wiki.tgz ./
RUN npm install --offline --no-audit --no-fund --ignore-scripts --save-exact ./wiki.tgz && \
    grep -q -- '--install-v2' node_modules/@local/kaneo-wiki/dist/migrate.mjs
COPY --chmod=0644 policy.mjs startup.mjs start.sh storage.mjs kaneo.config.mjs ./
RUN mkdir -p /kaneo && chmod 755 /kaneo
COPY --chmod=0644 base.mjs /kaneo/kaneo.config.mjs
USER 1001:0
WORKDIR /app
ENV KANEO_CONFIG=/kaneo/kaneo.config.mjs
CMD ["/bin/sh", "/opt/wiki/start.sh"]
