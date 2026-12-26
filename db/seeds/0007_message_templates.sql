INSERT INTO message_template (code, language, body) VALUES
    ('new_time', 'hi', '{farmer_name} जी, अब {service_name} का समय {new_time} है। यह समय मंज़ूर करें या दूसरा समय माँगें: {link}'),
    ('new_time', 'en', 'Hello {farmer_name}, your {service_name} booking has moved to {new_time}. Accept this time or request another: {link}'),
    ('back_in_queue', 'hi', '{farmer_name} जी, अभी {service_name} के लिए समय खाली नहीं है। कतार में आपकी जगह वही है। समय तय होते ही हम आपको बताएँगे। बुकिंग देखें: {link}'),
    ('back_in_queue', 'en', 'Hello {farmer_name}, no time is available for {service_name} yet. You have kept your place in the queue. We will let you know when a slot opens. View your booking: {link}'),
    ('mechanic_alert', 'hi', 'गाँव {village_name} में मशीन {machine_name} खराब हो गई है। दिक्कत: {description}। कृपया तुरंत वहाँ पहुँचें।'),
    ('mechanic_alert', 'en', 'Machine {machine_name} has broken down in {village_name}. Problem: {description}. Please go there immediately.'),
    ('bill_ready', 'hi', '{farmer_name} जी, आपका ₹{amount} का बिल तैयार है। काम और खर्च का पूरा हिसाब देखें: {link}'),
    ('bill_ready', 'en', 'Hello {farmer_name}, your bill for ₹{amount} is ready. View the itemized bill: {link}')
ON CONFLICT (code, language) DO NOTHING;
