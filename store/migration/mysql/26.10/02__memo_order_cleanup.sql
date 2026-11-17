-- Remove historical order metadata without changing any surviving rank.
DELETE o FROM memo_order o LEFT JOIN memo m ON m.id = o.memo_id WHERE m.id IS NULL;
DELETE r FROM memo_order_revision r LEFT JOIN `user` u ON u.id = r.creator_id WHERE u.id IS NULL;
