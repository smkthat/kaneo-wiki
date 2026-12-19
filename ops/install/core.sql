-- PostgreSQL runs this only on a fresh Compose volume.
\set ON_ERROR_STOP on
\getenv kaneo_password KANEO_PASSWORD
SELECT format('CREATE ROLE kaneo LOGIN PASSWORD %L', :'kaneo_password') \gexec
CREATE DATABASE kaneo OWNER kaneo;
REVOKE CONNECT ON DATABASE kaneo FROM PUBLIC;
