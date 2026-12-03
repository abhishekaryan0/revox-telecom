-- Drop redundant legacy customer_allowed_ips table (all records consolidated into customer_ip_whitelists)
DROP TABLE IF EXISTS "customer_allowed_ips";
