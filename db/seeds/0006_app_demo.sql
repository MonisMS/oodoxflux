-- Rows for what migration 0019 adds. Names, phones and the depot's place are made up (ASSUMPTION).
BEGIN;

INSERT INTO app_settings (mechanic_name, mechanic_phone, depot_latitude, depot_longitude)
VALUES ('Iqbal Mistri', '9000000050', 22.7196, 75.8577);  -- the depot is in Indore

-- CH-01 stays 80 hours overdue, as in the brief. CH-02 has been serviced, so there is a combine to book.
UPDATE machine SET last_service_engine_hours = engine_hours - 20 WHERE code = 'CH-02';

-- Every message about a booking carries the farmer's private link.
UPDATE message_template SET body = body || CASE language WHEN 'hi' THEN ' अपनी बुकिंग देखें: {link}' ELSE ' See your booking: {link}' END
WHERE code IN ('booking_confirmed', 'breakdown_delay');

INSERT INTO message_template (code, language, body) VALUES
    ('booking_queued', 'hi', 'नमस्ते {farmer_name} जी, आपकी {service_name} बुकिंग {date} के लिए लिख ली गई है। कतार में आपका नंबर {queue_position} है। समय तय होते ही बताएंगे। अपनी बुकिंग देखें: {link}'),
    ('booking_queued', 'en', 'Hello {farmer_name}, your {service_name} booking for {date} is saved. You are number {queue_position} in the queue. We will tell you the time soon. See your booking: {link}');

COMMIT;
