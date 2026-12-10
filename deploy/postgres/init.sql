-- PostgREST rolleri: anon erişim tamamen kapalı (web_anon yetkisiz),
-- yalnız imzalı service_role JWT'si ile sesli-oda sunucusu public şemasına erişir.
-- Not: authenticator parolası migrate-from-supabase.sh tarafından .env'deki POSTGRES_PASSWORD ile senkronlanır.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'web_anon') then
    create role web_anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator noinherit login;
  end if;
end $$;

grant web_anon to authenticator;
grant service_role to authenticator;

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
