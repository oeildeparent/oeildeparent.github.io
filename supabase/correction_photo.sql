-- =====================================================================
-- Œil de Parent : compteur des corrections par photo (IA)
-- À lancer une fois dans Supabase > SQL Editor > New query > Run.
-- On ne garde que : code du téléphone, jour, nombre de corrections.
-- Aucune photo, aucun prénom.
-- =====================================================================

create table if not exists public.ai_usage (
  device text not null,
  day    date not null default current_date,
  n      int  not null default 0,
  primary key (device, day)
);

alter table public.ai_usage enable row level security;

-- Les administrateurs (espace admin) peuvent consulter le compteur.
drop policy if exists "admins lisent ai_usage" on public.ai_usage;
create policy "admins lisent ai_usage" on public.ai_usage
  for select to authenticated using (public.is_admin());

-- Ajoute 1 correction au compteur du jour et renvoie le total du jour.
create or replace function public.ai_take(p_device text)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v int;
begin
  insert into public.ai_usage (device, day, n) values (p_device, current_date, 1)
  on conflict (device, day) do update set n = public.ai_usage.n + 1
  returning n into v;
  return v;
end $$;

-- Seule la fonction « corriger-devoir » (clé secrète) peut l'appeler.
revoke all on function public.ai_take(text) from public, anon, authenticated;
grant execute on function public.ai_take(text) to service_role;

notify pgrst, 'reload schema';

select 'Compteur des corrections prêt' as resultat;
