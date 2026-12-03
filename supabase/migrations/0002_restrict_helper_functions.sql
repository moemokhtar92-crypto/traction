-- RLS helper functions only need to run for signed-in users
revoke execute on function owns_client(uuid) from public, anon;
revoke execute on function owns_ad_account(uuid) from public, anon;
grant execute on function owns_client(uuid) to authenticated;
grant execute on function owns_ad_account(uuid) to authenticated;
