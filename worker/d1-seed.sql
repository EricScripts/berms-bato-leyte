INSERT OR IGNORE INTO roles (name, display_name, description, permissions_json) VALUES
('resident', 'Resident / Public User', 'Can submit emergency reports, view own reports, access hotlines, and read safety advisories.', '["report:create","report:view_own","hotline:view","advisory:view"]'),
('responder', 'Emergency Responder', 'Authorized agency personnel who receive assignments, accept/decline, update incident statuses, and coordinate response.', '["incident:view_department","incident:accept","incident:update_status","incident:request_backup","map:view"]'),
('admin', 'System Administrator', 'Full municipal oversight of all incidents, users, responders, agencies, routing rules, reports, and system settings.', '["*"]');

INSERT OR IGNORE INTO barangays (name, district_type, latitude, longitude, is_coastal, is_active, created_at) VALUES
('Alegria', 'Upland', 10.3179, 124.8279, 0, 1, '2026-11-28T00:00:00+08:00'),
('Alejos', 'Rural', 10.3350, 124.8094, 0, 1, '2026-11-28T00:00:00+08:00'),
('Amagos', 'Upland', 10.3277, 124.8378, 0, 1, '2026-11-28T00:00:00+08:00'),
('Anahawan', 'Rural', 10.3125, 124.8150, 0, 1, '2026-11-28T00:00:00+08:00'),
('Bago', 'Rural', 10.3410, 124.8015, 0, 1, '2026-11-28T00:00:00+08:00'),
('Bagong Bayan District (Poblacion)', 'Poblacion', 10.3268, 124.7908, 1, 1, '2026-11-28T00:00:00+08:00'),
('Buli', 'Upland', 10.3055, 124.8320, 0, 1, '2026-11-28T00:00:00+08:00'),
('Cebuana', 'Rural', 10.3455, 124.8190, 0, 1, '2026-11-28T00:00:00+08:00'),
('Daan Lungsod', 'Coastal', 10.3185, 124.7935, 1, 1, '2026-11-28T00:00:00+08:00'),
('Dawahon', 'Upland', 10.2995, 124.8225, 0, 1, '2026-11-28T00:00:00+08:00'),
('Dolho', 'Coastal', 10.3385, 124.7875, 1, 1, '2026-11-28T00:00:00+08:00'),
('Domagocdoc', 'Upland', 10.3480, 124.8350, 0, 1, '2026-11-28T00:00:00+08:00'),
('Guerrero District (Poblacion)', 'Poblacion', 10.3292, 124.7917, 1, 1, '2026-11-28T00:00:00+08:00'),
('Himamaa', 'Upland', 10.3554, 124.8643, 0, 1, '2026-11-28T00:00:00+08:00'),
('Imelda', 'Rural', 10.3150, 124.8035, 0, 1, '2026-11-28T00:00:00+08:00'),
('Iniguihan District (Poblacion)', 'Poblacion', 10.3298, 124.7891, 1, 1, '2026-11-28T00:00:00+08:00'),
('Kalanggaman District (Poblacion)', 'Poblacion', 10.3275, 124.7932, 1, 1, '2026-11-28T00:00:00+08:00'),
('Katipunan', 'Upland', 10.3015, 124.8465, 0, 1, '2026-11-28T00:00:00+08:00'),
('Liberty (Binaliw)', 'Upland', 10.3420, 124.8490, 0, 1, '2026-11-28T00:00:00+08:00'),
('Mabini', 'Rural', 10.3230, 124.7990, 0, 1, '2026-11-28T00:00:00+08:00'),
('Marcelo', 'Upland', 10.3148, 124.8509, 0, 1, '2026-11-28T00:00:00+08:00'),
('Naga', 'Rural', 10.3115, 124.7980, 0, 1, '2026-11-28T00:00:00+08:00'),
('Osmeña', 'Rural', 10.3335, 124.7985, 0, 1, '2026-11-28T00:00:00+08:00'),
('Plaridel', 'Coastal', 10.3080, 124.7920, 1, 1, '2026-11-28T00:00:00+08:00'),
('Ponong', 'Coastal', 10.3242, 124.7898, 1, 1, '2026-11-28T00:00:00+08:00'),
('Rivilla', 'Upland', 10.3310, 124.8550, 0, 1, '2026-11-28T00:00:00+08:00'),
('San Agustin', 'Rural', 10.3352, 124.8273, 0, 1, '2026-11-28T00:00:00+08:00'),
('Santo Niño', 'Rural', 10.3200, 124.8100, 0, 1, '2026-11-28T00:00:00+08:00'),
('Tabunok', 'Rural', 10.3090, 124.8080, 0, 1, '2026-11-28T00:00:00+08:00'),
('Tagaytay', 'Upland', 10.3465, 124.8565, 0, 1, '2026-11-28T00:00:00+08:00'),
('Tinago District (Poblacion)', 'Poblacion', 10.3258, 124.7945, 1, 1, '2026-11-28T00:00:00+08:00'),
('Tugas', 'Rural', 10.3210, 124.8177, 0, 1, '2026-11-28T00:00:00+08:00');

INSERT OR IGNORE INTO emergency_categories (slug, name, description, default_priority, icon, color, is_active, sort_order) VALUES
('fire', 'Fire', 'Structural fire, grass/bush fire, electrical fire, or explosion hazard.', 'critical', 'flame', '#DC2626', 1, 1),
('medical-emergency', 'Medical Emergency', 'Severe injury, cardiac event, respiratory distress, childbirth, or urgent ambulance need.', 'critical', 'heart-pulse', '#E11D48', 1, 2),
('road-accident', 'Road Accident', 'Vehicular collision, motorcycle crash, pedestrian incident, or highway obstruction.', 'high', 'car', '#EA580C', 1, 3),
('flood', 'Flood', 'Rising floodwaters, flash flood, river overflow, or stranded residents.', 'high', 'waves', '#2563EB', 1, 4),
('landslide', 'Landslide', 'Slope collapse, mudslide, rockfall, or blocked upland access roads.', 'critical', 'mountain', '#92400E', 1, 5),
('earthquake', 'Earthquake', 'Seismic tremor damage, collapsed structure, or post-quake rescue assistance.', 'critical', 'activity', '#7C2D12', 1, 6),
('drowning-water-rescue', 'Drowning or Water Rescue', 'Person in distress in coastal waters, river, or flood current requiring rescue.', 'critical', 'life-buoy', '#0284C7', 1, 7),
('maritime-emergency', 'Maritime Emergency', 'Capsized boat, vessel engine failure at sea, missing fishermen, or coastal distress.', 'critical', 'anchor', '#0369A1', 1, 8),
('crime-security', 'Crime or Security Incident', 'Ongoing crime, assault, robbery, domestic threat, or public peace disturbance.', 'high', 'shield-alert', '#1E3A8A', 1, 9),
('missing-person', 'Missing Person', 'Missing child, elderly resident, hiker, or unreturned fisherfolk.', 'high', 'user-search', '#6D28D9', 1, 10),
('other-emergency', 'Other Emergency', 'Downed power lines, hazardous materials, fallen trees, or other urgent hazards.', 'medium', 'alert-triangle', '#475569', 1, 11);

INSERT OR IGNORE INTO emergency_agencies (code, name, short_name, description, office_address, coverage_area, services, operating_hours, is_active, sort_order, created_at, updated_at) VALUES
('BFP', 'Bureau of Fire Protection — Bato Fire Station', 'BFP Bato', 'Fire suppression, fire prevention, hazardous materials containment, and rescue operations.', 'Municipal Compound / Poblacion, Bato, Leyte', 'All 32 Barangays of Bato, Leyte & Mutual Aid Neighboring LGUs', 'Firefighting, Structural Rescue, Hazmat Response, Fire Safety Inspection', '24/7 Emergency Operations', 1, 1, '2026-11-28T00:00:00+08:00', '2026-11-28T00:00:00+08:00'),
('PNP', 'Philippine National Police — Bato Municipal Police Station', 'PNP Bato', 'Law enforcement, crime response, peace and order, traffic management, and missing person investigation.', 'Poblacion, Bato, Leyte', 'Municipality of Bato, Leyte', 'Police Dispatch, Crime Response, Traffic Accident Investigation, Search Coordination', '24/7 Police Desk & Patrol', 1, 2, '2026-11-28T00:00:00+08:00', '2026-11-28T00:00:00+08:00'),
('MDRRMO', 'Municipal Disaster Risk Reduction and Management Office (MDRRMO/MDRRMC)', 'MDRRMO Bato', 'Disaster preparedness, flood/landslide/earthquake response, search and rescue, and emergency coordination.', 'Municipal Hall / Operations Center, Bato, Leyte', 'All 32 Barangays of Bato, Leyte', 'Disaster Response, Search & Rescue, Evacuation Coordination, Emergency Operations Center', '24/7 Operations Center', 1, 3, '2026-11-28T00:00:00+08:00', '2026-11-28T00:00:00+08:00'),
('PCG', 'Philippine Coast Guard — Bato Sub-Station', 'Coast Guard Bato', 'Maritime safety, coastal search and rescue, drowning response, and sea vessel emergencies.', 'Port / Coastal Area, Bato, Leyte', 'Coastal Barangays & Municipal Waters of Bato, Leyte', 'Maritime Search & Rescue, Water Rescue, Coastal Patrol, Sea Advisory', '24/7 Maritime Watch', 1, 4, '2026-11-28T00:00:00+08:00', '2026-11-28T00:00:00+08:00'),
('MHO', 'Rural Health Unit (RHU) / Municipal Health Office — Medical & Ambulance Services', 'RHU / MHO Medical', 'Pre-hospital emergency medical care, patient transport, triage, and public health emergency support.', 'Rural Health Unit / Poblacion, Bato, Leyte', 'All 32 Barangays of Bato, Leyte', 'Emergency Medical Response, Ambulance Dispatch, First Aid, Hospital Referral', '24/7 On-Call Medical & Ambulance Team', 1, 5, '2026-11-28T00:00:00+08:00', '2026-11-28T00:00:00+08:00');

INSERT OR IGNORE INTO agency_contacts (id, agency_id, label, phone_number, alt_phone_number, contact_person, is_primary, is_placeholder, updated_at)
SELECT 1, id, 'Official BFP Bato Hotline (Smart/TNT)', '0912-571-1407', '0926-195-4414 (Globe/TM)', '24/7 Duty Officer', 1, 0, '2026-11-28T00:00:00+08:00' FROM emergency_agencies WHERE code = 'BFP';
INSERT OR IGNORE INTO agency_contacts (id, agency_id, label, phone_number, alt_phone_number, contact_person, is_primary, is_placeholder, updated_at)
SELECT 2, id, 'Official PNP Bato Hotline (Smart/TNT)', '0998-598-6485', NULL, '24/7 Duty Officer', 1, 0, '2026-11-28T00:00:00+08:00' FROM emergency_agencies WHERE code = 'PNP';
INSERT OR IGNORE INTO agency_contacts (id, agency_id, label, phone_number, alt_phone_number, contact_person, is_primary, is_placeholder, updated_at)
SELECT 3, id, 'Official MDRRMO Rescue Hotline (Globe/TM)', '0916-395-2414', NULL, '24/7 Duty Officer', 1, 0, '2026-11-28T00:00:00+08:00' FROM emergency_agencies WHERE code = 'MDRRMO';
INSERT OR IGNORE INTO agency_contacts (id, agency_id, label, phone_number, alt_phone_number, contact_person, is_primary, is_placeholder, updated_at)
SELECT 4, id, 'Official PCG Bato Hotline (Globe/TM)', '0963-117-2074', NULL, '24/7 Duty Officer', 1, 0, '2026-11-28T00:00:00+08:00' FROM emergency_agencies WHERE code = 'PCG';
INSERT OR IGNORE INTO agency_contacts (id, agency_id, label, phone_number, alt_phone_number, contact_person, is_primary, is_placeholder, updated_at)
SELECT 5, id, 'Official RHU / MHO Medical Hotline (Globe/TM)', '0956-258-1547', NULL, '24/7 Duty Officer', 1, 0, '2026-11-28T00:00:00+08:00' FROM emergency_agencies WHERE code = 'MHO';

INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary fire suppression response' FROM emergency_categories c, emergency_agencies a WHERE c.slug='fire' AND a.code='BFP';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 0, 1, 'Support evacuation and crowd perimeter' FROM emergency_categories c, emergency_agencies a WHERE c.slug='fire' AND a.code='MDRRMO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary medical and ambulance dispatch' FROM emergency_categories c, emergency_agencies a WHERE c.slug='medical-emergency' AND a.code='MHO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Traffic control and accident investigation' FROM emergency_categories c, emergency_agencies a WHERE c.slug='road-accident' AND a.code='PNP';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Rescue and extrication support' FROM emergency_categories c, emergency_agencies a WHERE c.slug='road-accident' AND a.code='MDRRMO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 0, 1, 'Medical assistance when injuries are reported' FROM emergency_categories c, emergency_agencies a WHERE c.slug='road-accident' AND a.code='MHO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary flood evacuation and rescue' FROM emergency_categories c, emergency_agencies a WHERE c.slug='flood' AND a.code='MDRRMO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary landslide rescue and road clearing coordination' FROM emergency_categories c, emergency_agencies a WHERE c.slug='landslide' AND a.code='MDRRMO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary seismic damage assessment and rescue' FROM emergency_categories c, emergency_agencies a WHERE c.slug='earthquake' AND a.code='MDRRMO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary water and coastal rescue' FROM emergency_categories c, emergency_agencies a WHERE c.slug='drowning-water-rescue' AND a.code='PCG';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Joint rescue and shoreline medical support' FROM emergency_categories c, emergency_agencies a WHERE c.slug='drowning-water-rescue' AND a.code='MDRRMO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary maritime distress response' FROM emergency_categories c, emergency_agencies a WHERE c.slug='maritime-emergency' AND a.code='PCG';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary law enforcement dispatch' FROM emergency_categories c, emergency_agencies a WHERE c.slug='crime-security' AND a.code='PNP';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Primary missing person investigation' FROM emergency_categories c, emergency_agencies a WHERE c.slug='missing-person' AND a.code='PNP';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 0, 1, 'Search and rescue support as needed' FROM emergency_categories c, emergency_agencies a WHERE c.slug='missing-person' AND a.code='MDRRMO';
INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
SELECT c.id, a.id, 1, 1, 'Initial triage and multi-agency coordination' FROM emergency_categories c, emergency_agencies a WHERE c.slug='other-emergency' AND a.code='MDRRMO';

INSERT OR IGNORE INTO system_settings (key, value, description, updated_at) VALUES
('allow_anonymous_reports', 'true', 'Allow residents to submit emergency reports without providing their name', '2026-11-28T00:00:00+08:00'),
('unaccepted_escalation_minutes', '5', 'Minutes before an unaccepted assignment triggers an administrator escalation alert', '2026-11-28T00:00:00+08:00'),
('municipality_name', 'Municipality of Bato', 'Official municipality name displayed on reports and exports', '2026-11-28T00:00:00+08:00'),
('province_name', 'Province of Leyte', 'Official province name', '2026-11-28T00:00:00+08:00'),
('timezone', 'Asia/Manila', 'Official local timezone for incident timestamps and monthly reporting', '2026-11-28T00:00:00+08:00'),
('sms_provider_configured', 'false', 'Whether an external SMS gateway provider is configured and verified', '2026-11-28T00:00:00+08:00'),
('email_provider_configured', 'false', 'Whether an external SMTP/Email provider is configured and verified', '2026-11-28T00:00:00+08:00'),
('national_emergency_hotline', '911', 'Philippine National Emergency Hotline', '2026-11-28T00:00:00+08:00');

INSERT OR IGNORE INTO safety_announcements (id, title, content, severity, is_published, created_at, updated_at) VALUES
(1, 'BERMS Municipal Emergency Portal Active', 'Welcome to the Bato Emergency Response and Monitoring System (BERMS). Report emergencies online with GPS or tap Emergency Hotlines to reach MDRRMO, RHU/MHO, BFP, PNP, and Coast Guard Bato 24/7. In life-threatening situations, you may also dial 911.', 'info', 1, '2026-11-28T00:00:00+08:00', '2026-11-28T00:00:00+08:00');
