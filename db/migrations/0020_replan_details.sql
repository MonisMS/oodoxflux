-- =====================================================================
-- Migration 0020: what the re-plan screen needs on top of 0019.
-- =====================================================================
BEGIN;

ALTER TABLE replan
    -- Made by the screen, so tapping Approve twice saves one re-plan.
    ADD COLUMN client_key           uuid UNIQUE,
    -- What this re-plan blocked, so it can be opened again early.
    ADD COLUMN machine_block_id     bigint REFERENCES machine_schedule (id),
    ADD COLUMN operator_block_id    bigint REFERENCES operator_schedule (id),
    ADD COLUMN maintenance_event_id bigint REFERENCES maintenance_event (id),
    -- Set when the field dried, the machine was repaired or the operator came back before ends_at.
    ADD COLUMN ended_at             timestamptz;

-- A job that only changed machine or operator keeps its time, so there is nothing for the farmer to answer.
ALTER TABLE replan_item
    DROP CONSTRAINT moved_has_new_time,
    ADD CONSTRAINT moved_has_new_time CHECK (
        (result = 'moved') = (new_starts_at IS NOT NULL) AND (answer IS NULL OR (result = 'moved' AND new_starts_at <> old_starts_at))
    );

INSERT INTO message_template (code, language, body) VALUES
    ('new_time', 'hi', '{farmer_name} जी, {cause} की वजह से आपके {service_name} का समय बदला है। पहले: {old_time}। नया समय: {new_time}। यह समय ठीक है या दूसरा चाहिए, यहाँ बताएँ: {link}'),
    ('new_time', 'en', '{farmer_name}, your {service_name} time has changed because of {cause}. Before: {old_time}. New time: {new_time}. Tell us if this is OK or you need another time: {link}'),
    ('back_in_queue', 'hi', '{farmer_name} जी, {cause} की वजह से आपका {service_name} {old_time} पर नहीं हो पाएगा। कतार में आपकी पुरानी जगह बनी हुई है। नया समय जल्द बताएंगे। अपनी बुकिंग देखें: {link}'),
    ('back_in_queue', 'en', '{farmer_name}, your {service_name} cannot happen on {old_time} because of {cause}. You keep your old place in the queue. We will tell you the new time soon. See your booking: {link}');

COMMIT;
