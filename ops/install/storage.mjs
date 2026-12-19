export function optionsFor(env) {
  if (!env.WIKI_S3_BUCKET) return undefined;
  return {
    endpoint: env.WIKI_S3_ENDPOINT || undefined,
    publicEndpoint: env.WIKI_S3_PUBLIC_ENDPOINT || undefined,
    region: env.WIKI_S3_REGION || "us-east-1",
    bucket: env.WIKI_S3_BUCKET,
    accessKeyId: env.WIKI_S3_ACCESS_KEY_ID,
    secretAccessKey: env.WIKI_S3_SECRET_ACCESS_KEY,
    prefix: env.WIKI_S3_PREFIX || "wiki",
  };
}
