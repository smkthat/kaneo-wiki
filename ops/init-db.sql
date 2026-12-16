-- This account is reserved for the dedicated pilot environment.
\getenv wiki_password PILOT_WIKI_DB_PASSWORD
CREATE ROLE wiki LOGIN PASSWORD :'wiki_password';
CREATE DATABASE wiki OWNER wiki;
REVOKE CONNECT ON DATABASE kaneo FROM PUBLIC;
