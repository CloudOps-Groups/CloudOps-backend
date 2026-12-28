export const HEALTH_CHECK_SQL = new Map<string, string>([
  [
    "listRecent",
    `
      select service, status, http_status, latency_ms, checked_at
      from public.service_health_checks
      where checked_at >= now() - interval '24 hours'
      order by checked_at desc
      limit 500
    `,
  ],
  [
    "insert",
    `
      insert into public.service_health_checks
        (service, status, http_status, latency_ms, checked_at)
      values ($1, $2, $3, $4, $5)
    `,
  ],
]);
