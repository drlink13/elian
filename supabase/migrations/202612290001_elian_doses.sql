-- Revisar duplicados antes de aplicar. No se eliminan registros existentes.
begin;
alter table public.care_doses add column if not exists inventory_change jsonb;
create unique index if not exists elian_schedule_dose_idx
  on public.care_doses(schedule_id, dose_index);

create or replace function public.elian_apply_dose(
  p_id text, p_before text, p_time timestamptz, p_patch jsonb, p_stock jsonb, p_next jsonb
) returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  patch public.care_doses;
begin
  patch := jsonb_populate_record(null::public.care_doses, p_patch);
  if patch.status is null or patch.status::text not in ('pending','taken','missed') then
    raise exception 'Estado inválido';
  end if;
  update public.care_doses
    set status = patch.status, actual_at = patch.actual_at, caregiver_name = patch.caregiver_name,
        inventory_change = patch.inventory_change
    where id::text = p_id and status::text = p_before and actual_at is not distinct from p_time;
  if not found then raise exception 'La dosis cambió. Revisa el estado actualizado.'; end if;
  update public.elian_settings set supplies = p_next, updated_at = clock_timestamp()
    where id = 1 and supplies::jsonb = p_stock;
  if not found then raise exception 'El inventario cambió. No se guardó la dosis.'; end if;
end;
$$;
revoke execute on function public.elian_apply_dose(text,text,timestamptz,jsonb,jsonb,jsonb) from public, anon;
grant execute on function public.elian_apply_dose(text,text,timestamptz,jsonb,jsonb,jsonb) to authenticated;
commit;
