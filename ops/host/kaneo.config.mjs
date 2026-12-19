import wiki from "kaneo-plugin-wiki";

export default {
  plugins: [
    wiki({
      databaseUrl: process.env.WIKI_DATABASE_URL,
      storage: process.env.WIKI_S3_BUCKET
        ? {
            endpoint: process.env.WIKI_S3_ENDPOINT,
            publicEndpoint: process.env.WIKI_S3_PUBLIC_ENDPOINT,
            region: process.env.WIKI_S3_REGION || "us-east-1",
            bucket: process.env.WIKI_S3_BUCKET,
            prefix: process.env.WIKI_S3_PREFIX,
            accessKeyId: process.env.WIKI_S3_ACCESS_KEY_ID,
            secretAccessKey: process.env.WIKI_S3_SECRET_ACCESS_KEY,
          }
        : undefined,
    }),
  ],
};
