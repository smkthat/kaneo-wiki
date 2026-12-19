import { randomBytes } from "node:crypto";

const secret = () => randomBytes(32).toString("hex");
const minio =
  "minio/minio:RELEASE.2025-09-07T16-13-09Z@sha256:14cea493d9a34af32f524e538b8346cf79f3321eff8e708c1e2960462bd8936e";
const postgres = "postgres:16-alpine@sha256:cf78e76683b9ca8c5733cbbdce6c9262b45b6767934dd0a95e671f9a0fc20685";

export function definitions(spec, image, files, settings = {}, externalDB = false) {
  const service = {
    image,
    pull_policy: "never",
    command: ["/bin/sh", "/opt/wiki/start.sh"],
    environment: { WIKI_DATABASE_URL: "${WIKI_DATABASE_URL:-}", ...settings },
  };
  if (spec.existing) return { services: { [spec.service]: service } };
  const core = secret(),
    wiki = secret();
  const env = service.environment;
  Object.assign(env, {
    DATABASE_URL: "postgresql://kaneo:" + core + "@postgres/kaneo",
    KANEO_CONFIG: spec.config,
    AUTH_SECRET: secret(),
    KANEO_CLIENT_URL: "http://127.0.0.1:${WIKI_PORT:-45891}",
    WIKI_DATABASE_URL: externalDB ? env.WIKI_DATABASE_URL : "postgresql://wiki:" + wiki + "@postgres/wiki",
  });
  service.depends_on = { postgres: { condition: "service_healthy" } };
  service.ports = ["127.0.0.1:${WIKI_PORT:-45891}:5173"];
  service.healthcheck = { start_period: "60s", interval: "3s", timeout: "5s", retries: 15 };
  const db = {
    image: postgres,
    environment: { POSTGRES_PASSWORD: secret(), KANEO_PASSWORD: core, ...(externalDB ? {} : { WIKI_PASSWORD: wiki }) },
    volumes: ["data:/var/lib/postgresql/data", "./init.sql:/docker-entrypoint-initdb.d/10-wiki.sql:ro"],
    healthcheck: { test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "postgres"], interval: "2s", retries: 45 },
  };
  const compose = { name: spec.project, services: { postgres: db, kaneo: service }, volumes: { data: {} } };
  if (files) {
    const key = secret(),
      password = secret();
    service.depends_on.bucket = { condition: "service_completed_successfully", required: false };
    compose.volumes.objects = {};
    compose.services.storage = {
      image: minio,
      profiles: ["files"],
      command: ["server", "/data"],
      environment: {
        MINIO_ROOT_USER: "local-wiki",
        MINIO_ROOT_PASSWORD: password,
        MINIO_API_CORS_ALLOW_ORIGIN: env.KANEO_CLIENT_URL,
      },
      volumes: ["objects:/data"],
      ports: ["127.0.0.1:${WIKI_FILE_PORT:-45893}:9000"],
    };
    compose.services.bucket = {
      image: minio,
      profiles: ["files"],
      depends_on: ["storage"],
      environment: { PASSWORD: password, KEY: key },
      entrypoint: ["/bin/sh", "-ec"],
      command: [
        `for i in {1..30}; do mc alias set store http://storage:9000 local-wiki "$$PASSWORD" >/dev/null 2>&1 && break; sleep 1; done
mc mb --ignore-existing store/wiki
mc admin user info store wiki-client >/dev/null 2>&1 || mc admin user add store wiki-client "$$KEY"
echo '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:GetObject","s3:PutObject","s3:DeleteObject"],"Resource":["arn:aws:s3:::wiki/wiki/*"]}]}' >/tmp/policy.json
mc admin policy create store wiki-objects /tmp/policy.json
mc admin policy attach store wiki-objects --user wiki-client || mc admin user info store wiki-client | grep -q wiki-objects`,
      ],
    };
    Object.assign(env, {
      WIKI_S3_BUCKET: "wiki",
      WIKI_S3_ENDPOINT: "http://storage:9000",
      WIKI_S3_PUBLIC_ENDPOINT: "http://127.0.0.1:${WIKI_FILE_PORT:-45893}",
      WIKI_S3_ACCESS_KEY_ID: "wiki-client",
      WIKI_S3_SECRET_ACCESS_KEY: key,
    });
  }
  return compose;
}
