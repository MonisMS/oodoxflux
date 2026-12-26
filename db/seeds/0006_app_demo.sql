-- Demo rows for what migration 0019 adds. Names and phones are made up.
BEGIN;

INSERT INTO app_settings (mechanic_name, mechanic_phone) VALUES ('Iqbal Mistri', '9000000050');

-- A farmer login for the demo: Ramesh Patel, PIN 1234 like every seeded user.
WITH login AS (
    INSERT INTO app_user (full_name, phone, role, password_hash)
    SELECT f.full_name, f.phone, 'farmer', (SELECT password_hash FROM app_user WHERE phone = '9000000020')
    FROM farmer f WHERE f.phone = '7000000001'
    RETURNING id
)
INSERT INTO farmer_account (user_id, farmer_id, granted_by)
SELECT login.id, f.id, (SELECT id FROM app_user WHERE phone = '9000000021')
FROM login, farmer f WHERE f.phone = '7000000001';

COMMIT;
