-- Moderation review: reports from the last 7 days, worst first.
-- Run: npm run reports   (read-only, against the linked cloud project)
-- Act on someone with block/ban tooling or by deactivating their session:
--   update public.sessions set is_active = false where user_id = '<id>';
select
  r.reported_user_id                                   as user_id,
  s.nickname,
  count(*)                                             as reports,
  count(distinct r.reporter_id)                        as reporters,
  string_agg(distinct r.reason, ', ')                  as reasons,
  (select count(*) from public.chat_ratings cr
    where cr.rated_id = r.reported_user_id and not cr.up) as thumbs_down,
  max(r.created_at)                                    as latest,
  left(string_agg(r.details, ' | ' order by r.created_at desc)
       filter (where r.details is not null), 300)      as details
from public.reports r
left join public.sessions s on s.user_id = r.reported_user_id
where r.created_at > now() - interval '7 days'
group by r.reported_user_id, s.nickname
order by count(distinct r.reporter_id) desc, max(r.created_at) desc
limit 50;
