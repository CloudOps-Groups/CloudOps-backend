export const HEALTH_SQL = new Map<string, string>([
  ["healthCheck", `select id from public.users limit 1`],
]);
