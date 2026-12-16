\getenv kaneo_password KANEO_PASSWORD
\getenv wiki_password WIKI_PASSWORD
SELECT format('CREATE ROLE kaneo LOGIN PASSWORD %L', :'kaneo_password')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'kaneo') \gexec
SELECT format('CREATE ROLE wiki LOGIN PASSWORD %L', :'wiki_password')
  WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wiki') \gexec
SELECT 'CREATE DATABASE kaneo OWNER kaneo'
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'kaneo') \gexec
SELECT 'CREATE DATABASE wiki OWNER wiki'
  WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wiki') \gexec
REVOKE CONNECT ON DATABASE kaneo, wiki FROM PUBLIC;
