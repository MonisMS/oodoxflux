INSERT INTO message_template (code, language, body) VALUES
    ('mechanic_alert', 'hi', 'गाँव {village_name} में मशीन {machine_name} खराब हो गई है। दिक्कत: {description}। कृपया तुरंत वहाँ पहुँचें।'),
    ('mechanic_alert', 'en', 'Machine {machine_name} has broken down in {village_name}. Problem: {description}. Please go there immediately.'),
    ('bill_ready', 'hi', '{farmer_name} जी, आपका ₹{amount} का बिल तैयार है। काम और खर्च का पूरा हिसाब देखें: {link}'),
    ('bill_ready', 'en', 'Hello {farmer_name}, your bill for ₹{amount} is ready. View the itemized bill: {link}'),
    ('booking_queued', 'hi', 'नमस्ते {farmer_name} जी, आपकी {service_name} बुकिंग {date} के लिए लिख ली गई है। कतार में आपका नंबर {queue_position} है। समय तय होते ही बताएंगे। अपनी बुकिंग देखें: {link}'),
    ('booking_queued', 'en', 'Hello {farmer_name}, your {service_name} booking for {date} is saved. You are number {queue_position} in the queue. We will tell you the time soon. See your booking: {link}')
ON CONFLICT (code, language) DO NOTHING;

-- Ensure booking messages carry the farmer's private link (idempotent with 0006_app_demo.sql).
UPDATE message_template
SET body = body || CASE language WHEN 'hi' THEN ' अपनी बुकिंग देखें: {link}' ELSE ' See your booking: {link}' END
WHERE code IN ('booking_confirmed', 'breakdown_delay')
  AND body NOT LIKE '%{link}%';
