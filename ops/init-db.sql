-- This account is reserved for the dedicated pilot environment.
CREATE ROLE wiki LOGIN PASSWORD 'local-wiki-pilot';
CREATE DATABASE wiki OWNER wiki;
REVOKE CONNECT ON DATABASE kaneo FROM PUBLIC;
