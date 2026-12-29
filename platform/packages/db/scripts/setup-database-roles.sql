-- GeFi database roles (#1274). Run as an administrator, connected to the GeFi database, after the migrations:
--   psql "$ADMIN_DATABASE_URL" -v ON_ERROR_STOP=1 -f platform/packages/db/scripts/setup-database-roles.sql
-- Idempotent. It creates no password: the operator sets credentials (password or certificate) outside the
-- repository. Grants are documented in docs/persistence.md ("Database roles").
-- The administrator is a superuser or, on managed PostgreSQL 16 or later, the database owner with CREATEROLE and
-- BYPASSRLS. Without BYPASSRLS the script stops: PostgreSQL lets nobody give an attribute they do not have.
--
--   gefi_app       the API's runtime role: no superuser, no BYPASSRLS, owns nothing; data access through
--                  forced row-level security keyed on the transaction's gefi.organization_id.
--   gefi_migrator  owns the schema and runs migrations. BYPASSRLS, because FORCE ROW LEVEL SECURITY binds table
--                  owners too and a later data migration must still read every organisation's rows.
--   gefi_operator  provisioning, pg_dump and pg_restore. BYPASSRLS; a member of gefi_migrator so a restore can
--                  recreate objects owned by it (pg_restore --role=gefi_migrator).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gefi_migrator') THEN CREATE ROLE gefi_migrator LOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gefi_operator') THEN CREATE ROLE gefi_operator LOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gefi_app') THEN CREATE ROLE gefi_app LOGIN; END IF;
END $$;
-- Attributes change only where they differ. A managed administrator may not even name SUPERUSER or REPLICATION.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gefi_app'
             AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) THEN
    ALTER ROLE gefi_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gefi_migrator' AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication)) THEN
    ALTER ROLE gefi_migrator NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gefi_operator' AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication)) THEN
    ALTER ROLE gefi_operator NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gefi_migrator' AND NOT rolbypassrls) THEN ALTER ROLE gefi_migrator BYPASSRLS; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gefi_operator' AND NOT rolbypassrls) THEN ALTER ROLE gefi_operator BYPASSRLS; END IF;
END $$;
-- Without superuser, giving objects to gefi_migrator needs membership, taken back at the end, and the new owner needs
-- CREATE on their schemas.
DO $$ BEGIN
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    EXECUTE 'GRANT gefi_migrator TO CURRENT_USER WITH INHERIT TRUE, SET TRUE';
    GRANT USAGE, CREATE ON SCHEMA public TO gefi_migrator;
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle') THEN GRANT USAGE, CREATE ON SCHEMA drizzle TO gefi_migrator; END IF;
  END IF;
END $$;
GRANT gefi_migrator TO gefi_operator;

-- Triggers name their tables without a schema. PostgreSQL looks in the session's temporary schema first, and every role may
-- create temporary tables by default, so a session could show a trigger rows of its own. Two independent guards: the
-- application role cannot create temporary tables, and every function reads pg_catalog and public before anything else.
-- Run this script again after a migration that adds or replaces a function.
DO $$ BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC, gefi_app', current_database());
  EXECUTE format('GRANT TEMPORARY ON DATABASE %I TO gefi_migrator', current_database());
END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- The migration owner owns every schema object, so the application role owns none.
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT format('%I.%I', schemaname, tablename) AS name FROM pg_tables WHERE schemaname IN ('public', 'drizzle') LOOP
    EXECUTE format('ALTER TABLE %s OWNER TO gefi_migrator', r.name);
  END LOOP;
  FOR r IN SELECT format('%I.%I', sequence_schema, sequence_name) AS name FROM information_schema.sequences WHERE sequence_schema IN ('public', 'drizzle') LOOP
    EXECUTE format('ALTER SEQUENCE %s OWNER TO gefi_migrator', r.name);
  END LOOP;
  FOR r IN SELECT p.oid::regprocedure AS name FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO gefi_migrator', r.name);
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public, pg_temp', r.name);
  END LOOP;
END $$;
-- A schema created by hand (DROP SCHEMA public; CREATE SCHEMA public) belongs to whoever ran it. The dump then asks for
-- that owner back, which gefi_operator may not grant, so the restore stops. PostgreSQL's own default stays as it is.
DO $$ BEGIN
  IF (SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = 'public') NOT IN ('pg_database_owner', 'gefi_migrator') THEN
    ALTER SCHEMA public OWNER TO gefi_migrator;
  END IF;
END $$;
GRANT USAGE, CREATE ON SCHEMA public TO gefi_migrator;
-- Drizzle starts each run with CREATE SCHEMA IF NOT EXISTS, which needs this right even when the schema exists.
DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO gefi_migrator', current_database()); END $$;
DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'drizzle') THEN
  ALTER SCHEMA drizzle OWNER TO gefi_migrator;
  GRANT USAGE, CREATE ON SCHEMA drizzle TO gefi_migrator;
  GRANT USAGE ON SCHEMA drizzle TO gefi_app, gefi_operator;
  GRANT SELECT ON ALL TABLES IN SCHEMA drizzle TO gefi_app, gefi_operator;
END IF; END $$;

GRANT USAGE ON SCHEMA public TO gefi_app, gefi_operator;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gefi_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gefi_app;
-- The one narrow exception to "the API creates no account" (migration 0047).
DO $$ BEGIN IF to_regprocedure('public.gefi_invited_user(uuid, text, text)') IS NOT NULL THEN
  GRANT EXECUTE ON FUNCTION public.gefi_invited_user(uuid, text, text) TO gefi_app;
END IF; END $$;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO gefi_operator;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gefi_operator;
ALTER DEFAULT PRIVILEGES FOR ROLE gefi_migrator IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gefi_app;
ALTER DEFAULT PRIVILEGES FOR ROLE gefi_migrator IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO gefi_app;
ALTER DEFAULT PRIVILEGES FOR ROLE gefi_migrator IN SCHEMA public GRANT SELECT ON TABLES TO gefi_operator;

DO $$ BEGIN
  IF NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    EXECUTE 'REVOKE gefi_migrator FROM CURRENT_USER GRANTED BY CURRENT_USER';
  END IF;
END $$;
