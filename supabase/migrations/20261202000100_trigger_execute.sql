-- The installed triggers retain their owner. Client roles do not install them.
revoke execute on function private.guard_release(), private.check_release_graph()
  from public, anon, authenticated, portfolio_verifier;

do $$
begin
  if exists (
    select from pg_roles r
    cross join unnest(array['private.guard_release()','private.check_release_graph()']) f
    where r.rolname in ('anon','authenticated','portfolio_verifier')
      and has_function_privilege(r.oid,f,'execute')
  ) then
    raise exception 'Unexpected inherited trigger-function privilege';
  end if;
end $$;
