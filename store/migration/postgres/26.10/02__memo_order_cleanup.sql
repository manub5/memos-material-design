-- Remove historical order metadata without changing any surviving rank.
DELETE FROM memo_order WHERE NOT EXISTS (SELECT 1 FROM memo WHERE memo.id = memo_order.memo_id);
DELETE FROM memo_order_revision WHERE NOT EXISTS (SELECT 1 FROM "user" WHERE "user".id = memo_order_revision.creator_id);
