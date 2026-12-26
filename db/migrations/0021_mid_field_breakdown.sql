-- =====================================================================
-- Migration 0021: a machine breaks down in the middle of a field.
-- The done part is closed as its own job, and a linked booking
-- (booking.continues_booking_id) finishes the rest on another machine.
-- =====================================================================
BEGIN;

-- Which job the machine was on when it broke.
ALTER TABLE maintenance_event ADD COLUMN job_card_id bigint REFERENCES job_card (id);

-- Closing a job early only shortens its block, and the meter already counts the work done. Checking the hours
-- again would count them twice and refuse to close a job on a machine near its service.
DROP TRIGGER machine_within_service_hours ON machine_schedule;
CREATE TRIGGER machine_within_service_hours
    BEFORE INSERT ON machine_schedule
    FOR EACH ROW EXECUTE FUNCTION check_machine_service_budget();
CREATE TRIGGER machine_within_service_hours_on_change
    BEFORE UPDATE ON machine_schedule
    FOR EACH ROW WHEN (
        OLD.is_cancelled OR OLD.kind <> NEW.kind OR OLD.machine_id <> NEW.machine_id
        OR OLD.booking_id IS DISTINCT FROM NEW.booking_id
        OR schedule_work_hours(NEW.starts_at, NEW.ends_at, NEW.travel_minutes)
         > schedule_work_hours(OLD.starts_at, OLD.ends_at, OLD.travel_minutes)
    ) EXECUTE FUNCTION check_machine_service_budget();

-- No minimum on the second part of a field. But when the first machine did nothing, its booking is cancelled and
-- the second one is the whole job, so it takes over the minimum.
CREATE OR REPLACE FUNCTION copy_minimum_charge_to_booking() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.rental_service_id = OLD.rental_service_id THEN
        NEW.minimum_charge := OLD.minimum_charge;
    ELSIF NEW.continues_booking_id IS NOT NULL THEN
        SELECT CASE WHEN first.status = 'cancelled' THEN first.minimum_charge ELSE 0 END INTO NEW.minimum_charge
        FROM booking first WHERE first.id = NEW.continues_booking_id;
    ELSE
        SELECT minimum_charge INTO NEW.minimum_charge FROM rental_service WHERE id = NEW.rental_service_id;
    END IF;
    RETURN NEW;
END $$;

INSERT INTO message_template (code, language, body) VALUES
    ('job_continues', 'hi', '{farmer_name} जी, आपके खेत में मशीन खराब हो गई। {acres_done} एकड़ हो गया, {acres_left} एकड़ बाकी है। दूसरी मशीन {new_time} पर आएगी। ऑपरेटर {operator_name}, फ़ोन {operator_phone}। अपनी बुकिंग देखें: {link}'),
    ('job_continues', 'en', '{farmer_name}, the machine broke down in your field. {acres_done} acres are done and {acres_left} acres are left. Another machine comes on {new_time}. Operator {operator_name}, phone {operator_phone}. See your booking: {link}'),
    ('job_waits', 'hi', '{farmer_name} जी, आपके खेत में मशीन खराब हो गई। {acres_done} एकड़ हो गया, {acres_left} एकड़ बाकी है। दूसरी मशीन का समय जल्द बताएंगे। अपनी बुकिंग देखें: {link}'),
    ('job_waits', 'en', '{farmer_name}, the machine broke down in your field. {acres_done} acres are done and {acres_left} acres are left. We will tell you soon when another machine comes. See your booking: {link}');

COMMIT;
