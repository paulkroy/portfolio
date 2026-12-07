-- checks.ok gains a third value: -1 = rate-limited. The host answered 429 Too Many Requests on
-- every attempt, so the check proves neither up nor down and is left out of uptime.
-- Earlier 429 rows were single attempts that were counted as down; reclassify them.
UPDATE checks SET ok = -1 WHERE status = 429;
