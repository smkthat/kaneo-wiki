-- Run once as a database administrator, connected to the maintenance database.
-- Never reuse an existing login or database.
\set ON_ERROR_STOP on
\getenv wiki_password WIKI_PASSWORD
SELECT length(:'wiki_password') >= 24
  AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wiki')
  AND NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wiki') AS ready \gset
\if :ready
  SELECT format('CREATE ROLE wiki LOGIN PASSWORD %L', :'wiki_password') \gexec
  CREATE DATABASE wiki OWNER wiki;
  REVOKE CONNECT ON DATABASE wiki FROM PUBLIC;
\else
  DO $$ BEGIN RAISE EXCEPTION 'Choose a fresh Wiki login, database and strong password'; END $$;
\endif
