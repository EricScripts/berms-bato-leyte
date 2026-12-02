import type { DatabaseSync } from 'node:sqlite';
import { CONFIG, nowManilaISO } from '../config.js';
import { hashSecret } from '../utils/crypto.js';

const BATO_BARANGAYS: Array<{
  name: string;
  district_type: 'Poblacion' | 'Coastal' | 'Upland' | 'Rural';
  latitude: number;
  longitude: number;
  is_coastal: number;
}> = [
  { name: 'Alegria', district_type: 'Upland', latitude: 10.3179, longitude: 124.8279, is_coastal: 0 },
  { name: 'Alejos', district_type: 'Rural', latitude: 10.3350, longitude: 124.8094, is_coastal: 0 },
  { name: 'Amagos', district_type: 'Upland', latitude: 10.3277, longitude: 124.8378, is_coastal: 0 },
  { name: 'Anahawan', district_type: 'Rural', latitude: 10.3125, longitude: 124.8150, is_coastal: 0 },
  { name: 'Bago', district_type: 'Rural', latitude: 10.3410, longitude: 124.8015, is_coastal: 0 },
  { name: 'Bagong Bayan District (Poblacion)', district_type: 'Poblacion', latitude: 10.3268, longitude: 124.7908, is_coastal: 1 },
  { name: 'Buli', district_type: 'Upland', latitude: 10.3055, longitude: 124.8320, is_coastal: 0 },
  { name: 'Cebuana', district_type: 'Rural', latitude: 10.3455, longitude: 124.8190, is_coastal: 0 },
  { name: 'Daan Lungsod', district_type: 'Coastal', latitude: 10.3185, longitude: 124.7935, is_coastal: 1 },
  { name: 'Dawahon', district_type: 'Upland', latitude: 10.2995, longitude: 124.8225, is_coastal: 0 },
  { name: 'Dolho', district_type: 'Coastal', latitude: 10.3385, longitude: 124.7875, is_coastal: 1 },
  { name: 'Domagocdoc', district_type: 'Upland', latitude: 10.3480, longitude: 124.8350, is_coastal: 0 },
  { name: 'Guerrero District (Poblacion)', district_type: 'Poblacion', latitude: 10.3292, longitude: 124.7917, is_coastal: 1 },
  { name: 'Himamaa', district_type: 'Upland', latitude: 10.3554, longitude: 124.8643, is_coastal: 0 },
  { name: 'Imelda', district_type: 'Rural', latitude: 10.3150, longitude: 124.8035, is_coastal: 0 },
  { name: 'Iniguihan District (Poblacion)', district_type: 'Poblacion', latitude: 10.3298, longitude: 124.7891, is_coastal: 1 },
  { name: 'Kalanggaman District (Poblacion)', district_type: 'Poblacion', latitude: 10.3275, longitude: 124.7932, is_coastal: 1 },
  { name: 'Katipunan', district_type: 'Upland', latitude: 10.3015, longitude: 124.8465, is_coastal: 0 },
  { name: 'Liberty (Binaliw)', district_type: 'Upland', latitude: 10.3420, longitude: 124.8490, is_coastal: 0 },
  { name: 'Mabini', district_type: 'Rural', latitude: 10.3230, longitude: 124.7990, is_coastal: 0 },
  { name: 'Marcelo', district_type: 'Upland', latitude: 10.3148, longitude: 124.8509, is_coastal: 0 },
  { name: 'Naga', district_type: 'Rural', latitude: 10.3115, longitude: 124.7980, is_coastal: 0 },
  { name: 'Osmeña', district_type: 'Rural', latitude: 10.3335, longitude: 124.7985, is_coastal: 0 },
  { name: 'Plaridel', district_type: 'Coastal', latitude: 10.3080, longitude: 124.7920, is_coastal: 1 },
  { name: 'Ponong', district_type: 'Coastal', latitude: 10.3242, longitude: 124.7898, is_coastal: 1 },
  { name: 'Rivilla', district_type: 'Upland', latitude: 10.3310, longitude: 124.8550, is_coastal: 0 },
  { name: 'San Agustin', district_type: 'Rural', latitude: 10.3352, longitude: 124.8273, is_coastal: 0 },
  { name: 'Santo Niño', district_type: 'Rural', latitude: 10.3200, longitude: 124.8100, is_coastal: 0 },
  { name: 'Tabunok', district_type: 'Rural', latitude: 10.3090, longitude: 124.8080, is_coastal: 0 },
  { name: 'Tagaytay', district_type: 'Upland', latitude: 10.3465, longitude: 124.8565, is_coastal: 0 },
  { name: 'Tinago District (Poblacion)', district_type: 'Poblacion', latitude: 10.3258, longitude: 124.7945, is_coastal: 1 },
  { name: 'Tugas', district_type: 'Rural', latitude: 10.3210, longitude: 124.8177, is_coastal: 0 },
];

const EMERGENCY_CATEGORIES = [
  {
    slug: 'fire',
    name: 'Fire',
    description: 'Structural fire, grass/bush fire, electrical fire, or explosion hazard.',
    default_priority: 'critical',
    icon: 'flame',
    color: '#DC2626',
    sort_order: 1,
  },
  {
    slug: 'medical-emergency',
    name: 'Medical Emergency',
    description: 'Severe injury, cardiac event, respiratory distress, childbirth, or urgent ambulance need.',
    default_priority: 'critical',
    icon: 'heart-pulse',
    color: '#E11D48',
    sort_order: 2,
  },
  {
    slug: 'road-accident',
    name: 'Road Accident',
    description: 'Vehicular collision, motorcycle crash, pedestrian incident, or highway obstruction.',
    default_priority: 'high',
    icon: 'car',
    color: '#EA580C',
    sort_order: 3,
  },
  {
    slug: 'flood',
    name: 'Flood',
    description: 'Rising floodwaters, flash flood, river overflow, or stranded residents.',
    default_priority: 'high',
    icon: 'waves',
    color: '#2563EB',
    sort_order: 4,
  },
  {
    slug: 'landslide',
    name: 'Landslide',
    description: 'Slope collapse, mudslide, rockfall, or blocked upland access roads.',
    default_priority: 'critical',
    icon: 'mountain',
    color: '#92400E',
    sort_order: 5,
  },
  {
    slug: 'earthquake',
    name: 'Earthquake',
    description: 'Seismic tremor damage, collapsed structure, or post-quake rescue assistance.',
    default_priority: 'critical',
    icon: 'activity',
    color: '#7C2D12',
    sort_order: 6,
  },
  {
    slug: 'drowning-water-rescue',
    name: 'Drowning or Water Rescue',
    description: 'Person in distress in coastal waters, river, or flood current requiring rescue.',
    default_priority: 'critical',
    icon: 'life-buoy',
    color: '#0284C7',
    sort_order: 7,
  },
  {
    slug: 'maritime-emergency',
    name: 'Maritime Emergency',
    description: 'Capsized boat, vessel engine failure at sea, missing fishermen, or coastal distress.',
    default_priority: 'critical',
    icon: 'anchor',
    color: '#0369A1',
    sort_order: 8,
  },
  {
    slug: 'crime-security',
    name: 'Crime or Security Incident',
    description: 'Ongoing crime, assault, robbery, domestic threat, or public peace disturbance.',
    default_priority: 'high',
    icon: 'shield-alert',
    color: '#1E3A8A',
    sort_order: 9,
  },
  {
    slug: 'missing-person',
    name: 'Missing Person',
    description: 'Missing child, elderly resident, hiker, or unreturned fisherfolk.',
    default_priority: 'high',
    icon: 'user-search',
    color: '#6D28D9',
    sort_order: 10,
  },
  {
    slug: 'other-emergency',
    name: 'Other Emergency',
    description: 'Downed power lines, hazardous materials, fallen trees, or other urgent hazards.',
    default_priority: 'medium',
    icon: 'alert-triangle',
    color: '#475569',
    sort_order: 11,
  },
];

const AGENCIES = [
  {
    code: 'BFP',
    name: 'Bureau of Fire Protection — Bato Fire Station',
    short_name: 'BFP Bato',
    description: 'Fire suppression, fire prevention, hazardous materials containment, and rescue operations.',
    office_address: 'Municipal Compound / Poblacion, Bato, Leyte',
    coverage_area: 'All 32 Barangays of Bato, Leyte & Mutual Aid Neighboring LGUs',
    services: 'Firefighting, Structural Rescue, Hazmat Response, Fire Safety Inspection',
    operating_hours: '24/7 Emergency Operations',
    sort_order: 1,
    phone_number: '0912-571-1407',
    alt_phone_number: '0926-195-4414 (Globe/TM)',
    contact_label: 'Official BFP Bato Hotline (Smart/TNT)',
    is_placeholder: 0,
  },
  {
    code: 'PNP',
    name: 'Philippine National Police — Bato Municipal Police Station',
    short_name: 'PNP Bato',
    description: 'Law enforcement, crime response, peace and order, traffic management, and missing person investigation.',
    office_address: 'Poblacion, Bato, Leyte',
    coverage_area: 'Municipality of Bato, Leyte',
    services: 'Police Dispatch, Crime Response, Traffic Accident Investigation, Search Coordination',
    operating_hours: '24/7 Police Desk & Patrol',
    sort_order: 2,
    phone_number: '0998-598-6485',
    alt_phone_number: null,
    contact_label: 'Official PNP Bato Hotline (Smart/TNT)',
    is_placeholder: 0,
  },
  {
    code: 'MDRRMO',
    name: 'Municipal Disaster Risk Reduction and Management Office (MDRRMO/MDRRMC)',
    short_name: 'MDRRMO Bato',
    description: 'Disaster preparedness, flood/landslide/earthquake response, search and rescue, and emergency coordination.',
    office_address: 'Municipal Hall / Operations Center, Bato, Leyte',
    coverage_area: 'All 32 Barangays of Bato, Leyte',
    services: 'Disaster Response, Search & Rescue, Evacuation Coordination, Emergency Operations Center',
    operating_hours: '24/7 Operations Center',
    sort_order: 3,
    phone_number: '0916-395-2414',
    alt_phone_number: null,
    contact_label: 'Official MDRRMO Rescue Hotline (Globe/TM)',
    is_placeholder: 0,
  },
  {
    code: 'PCG',
    name: 'Philippine Coast Guard — Bato Sub-Station',
    short_name: 'Coast Guard Bato',
    description: 'Maritime safety, coastal search and rescue, drowning response, and sea vessel emergencies.',
    office_address: 'Port / Coastal Area, Bato, Leyte',
    coverage_area: 'Coastal Barangays & Municipal Waters of Bato, Leyte',
    services: 'Maritime Search & Rescue, Water Rescue, Coastal Patrol, Sea Advisory',
    operating_hours: '24/7 Maritime Watch',
    sort_order: 4,
    phone_number: '0963-117-2074',
    alt_phone_number: null,
    contact_label: 'Official PCG Bato Hotline (Globe/TM)',
    is_placeholder: 0,
  },
  {
    code: 'MHO',
    name: 'Rural Health Unit (RHU) / Municipal Health Office — Medical & Ambulance Services',
    short_name: 'RHU / MHO Medical',
    description: 'Pre-hospital emergency medical care, patient transport, triage, and public health emergency support.',
    office_address: 'Rural Health Unit / Poblacion, Bato, Leyte',
    coverage_area: 'All 32 Barangays of Bato, Leyte',
    services: 'Emergency Medical Response, Ambulance Dispatch, First Aid, Hospital Referral',
    operating_hours: '24/7 On-Call Medical & Ambulance Team',
    sort_order: 5,
    phone_number: '0956-258-1547',
    alt_phone_number: null,
    contact_label: 'Official RHU / MHO Medical Hotline (Globe/TM)',
    is_placeholder: 0,
  },
];

// Configurable default routing rules per Section 4
const DEFAULT_ROUTING: Array<{ categorySlug: string; agencyCode: string; isPrimary: boolean; notes: string }> = [
  { categorySlug: 'fire', agencyCode: 'BFP', isPrimary: true, notes: 'Primary fire suppression response' },
  { categorySlug: 'fire', agencyCode: 'MDRRMO', isPrimary: false, notes: 'Support evacuation and crowd perimeter' },
  { categorySlug: 'medical-emergency', agencyCode: 'MHO', isPrimary: true, notes: 'Primary medical and ambulance dispatch' },
  { categorySlug: 'road-accident', agencyCode: 'PNP', isPrimary: true, notes: 'Traffic control and accident investigation' },
  { categorySlug: 'road-accident', agencyCode: 'MDRRMO', isPrimary: true, notes: 'Rescue and extrication support' },
  { categorySlug: 'road-accident', agencyCode: 'MHO', isPrimary: false, notes: 'Medical assistance when injuries are reported' },
  { categorySlug: 'flood', agencyCode: 'MDRRMO', isPrimary: true, notes: 'Primary flood evacuation and rescue' },
  { categorySlug: 'landslide', agencyCode: 'MDRRMO', isPrimary: true, notes: 'Primary landslide rescue and road clearing coordination' },
  { categorySlug: 'earthquake', agencyCode: 'MDRRMO', isPrimary: true, notes: 'Primary seismic damage assessment and rescue' },
  { categorySlug: 'drowning-water-rescue', agencyCode: 'PCG', isPrimary: true, notes: 'Primary water and coastal rescue' },
  { categorySlug: 'drowning-water-rescue', agencyCode: 'MDRRMO', isPrimary: true, notes: 'Joint rescue and shoreline medical support' },
  { categorySlug: 'maritime-emergency', agencyCode: 'PCG', isPrimary: true, notes: 'Primary maritime distress response' },
  { categorySlug: 'crime-security', agencyCode: 'PNP', isPrimary: true, notes: 'Primary law enforcement dispatch' },
  { categorySlug: 'missing-person', agencyCode: 'PNP', isPrimary: true, notes: 'Primary missing person investigation' },
  { categorySlug: 'missing-person', agencyCode: 'MDRRMO', isPrimary: false, notes: 'Search and rescue support as needed' },
  { categorySlug: 'other-emergency', agencyCode: 'MDRRMO', isPrimary: true, notes: 'Initial triage and multi-agency coordination' },
];

export function seedDatabase(db: DatabaseSync): void {
  const now = nowManilaISO();

  // 1. Roles
  const roleStmt = db.prepare(`
    INSERT OR IGNORE INTO roles (name, display_name, description, permissions_json)
    VALUES (?, ?, ?, ?)
  `);
  roleStmt.run(
    'resident',
    'Resident / Public User',
    'Can submit emergency reports, view own reports, access hotlines, and read safety advisories.',
    JSON.stringify(['report:create', 'report:view_own', 'hotline:view', 'advisory:view'])
  );
  roleStmt.run(
    'responder',
    'Emergency Responder',
    'Authorized agency personnel who receive assignments, accept/decline, update incident statuses, and coordinate response.',
    JSON.stringify(['incident:view_department', 'incident:accept', 'incident:update_status', 'incident:request_backup', 'map:view'])
  );
  roleStmt.run(
    'admin',
    'System Administrator',
    'Full municipal oversight of all incidents, users, responders, agencies, routing rules, reports, and system settings.',
    JSON.stringify(['*'])
  );

  // 2. Barangays (32 real barangays of Bato, Leyte)
  const brgyStmt = db.prepare(`
    INSERT OR IGNORE INTO barangays (name, district_type, latitude, longitude, is_coastal, is_active, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);
  for (const b of BATO_BARANGAYS) {
    brgyStmt.run(b.name, b.district_type, b.latitude, b.longitude, b.is_coastal, now);
  }

  // 3. Emergency Categories (11 required categories)
  const catStmt = db.prepare(`
    INSERT OR IGNORE INTO emergency_categories (slug, name, description, default_priority, icon, color, is_active, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `);
  for (const c of EMERGENCY_CATEGORIES) {
    catStmt.run(c.slug, c.name, c.description, c.default_priority, c.icon, c.color, c.sort_order);
  }

  // 4. Emergency Agencies & Clearly Labeled Placeholder Contacts
  const existingAgencies = db.prepare('SELECT COUNT(*) as cnt FROM emergency_agencies').get() as { cnt: number };
  if (existingAgencies.cnt === 0) {
    const agencyInsert = db.prepare(`
      INSERT INTO emergency_agencies (code, name, short_name, description, office_address, coverage_area, services, operating_hours, is_active, sort_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    `);
    const contactInsert = db.prepare(`
      INSERT INTO agency_contacts (agency_id, label, phone_number, alt_phone_number, contact_person, is_primary, is_placeholder, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `);

    for (const a of AGENCIES) {
      const res = agencyInsert.run(
        a.code,
        a.name,
        a.short_name,
        a.description,
        a.office_address,
        a.coverage_area,
        a.services,
        a.operating_hours,
        a.sort_order,
        now,
        now
      );
      const agencyId = Number(res.lastInsertRowid);
      contactInsert.run(
        agencyId,
        a.contact_label,
        a.phone_number,
        a.alt_phone_number,
        '24/7 Duty Officer',
        a.is_placeholder,
        now
      );
    }
  }

  // 5. Default Category Routing Rules (only seed if empty so admin edits persist)
  const existingRules = db.prepare('SELECT COUNT(*) as cnt FROM category_routing_rules').get() as { cnt: number };
  if (existingRules.cnt === 0) {
    const ruleInsert = db.prepare(`
      INSERT OR IGNORE INTO category_routing_rules (category_id, agency_id, is_primary, auto_notify, notes)
      SELECT c.id, a.id, ?, 1, ?
      FROM emergency_categories c, emergency_agencies a
      WHERE c.slug = ? AND a.code = ?
    `);
    for (const r of DEFAULT_ROUTING) {
      ruleInsert.run(r.isPrimary ? 1 : 0, r.notes, r.categorySlug, r.agencyCode);
    }
  }

  // 6. System Settings
  const settingsStmt = db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value, description, updated_at)
    VALUES (?, ?, ?, ?)
  `);
  const defaults: Array<[string, string, string]> = [
    ['allow_anonymous_reports', 'true', 'Allow residents to submit emergency reports without providing their name'],
    ['unaccepted_escalation_minutes', '5', 'Minutes before an unaccepted assignment triggers an administrator escalation alert'],
    ['municipality_name', 'Municipality of Bato', 'Official municipality name displayed on reports and exports'],
    ['province_name', 'Province of Leyte', 'Official province name'],
    ['timezone', 'Asia/Manila', 'Official local timezone for incident timestamps and monthly reporting'],
    ['sms_provider_configured', 'false', 'Whether an external SMS gateway provider is configured and verified'],
    ['email_provider_configured', 'false', 'Whether an external SMTP/Email provider is configured and verified'],
    ['national_emergency_hotline', '911', 'Philippine National Emergency Hotline'],
  ];
  for (const [key, val, desc] of defaults) {
    settingsStmt.run(key, val, desc, now);
  }

  // 7. Initial Bootstrap Admin Account (created ONLY if no admin exists yet)
  const adminCount = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM users u JOIN roles r ON r.id = u.role_id WHERE r.name = 'admin'`
    )
    .get() as { cnt: number };

  if (adminCount.cnt === 0) {
    if (!CONFIG.bootstrapAdminPassword) {
      console.warn(
        '[BERMS] No BERMS_ADMIN_PASSWORD set in environment; skipping bootstrap admin creation. Set BERMS_ADMIN_EMAIL and BERMS_ADMIN_PASSWORD in .env to create the initial admin.'
      );
      return;
    }
    const adminRole = db.prepare(`SELECT id FROM roles WHERE name = 'admin'`).get() as { id: number };
    const passwordHash = hashSecret(CONFIG.bootstrapAdminPassword);
    const res = db
      .prepare(
        `INSERT INTO users (role_id, full_name, email, phone, password_hash, status, privacy_consent_at, created_at, updated_at)
         VALUES (?, ?, ?, NULL, ?, 'active', ?, ?, ?)`
      )
      .run(
        adminRole.id,
        CONFIG.bootstrapAdminName,
        CONFIG.bootstrapAdminEmail.toLowerCase(),
        passwordHash,
        now,
        now,
        now
      );
    const adminId = Number(res.lastInsertRowid);

    // Seed initial preparedness announcement (factual operational readiness notice, NOT fake incident stats)
    db.prepare(
      `INSERT INTO safety_announcements (title, content, severity, is_published, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, 'info', 1, ?, ?, ?)`
    ).run(
      'BERMS Initial Setup & Preparedness Notice',
      'Welcome to the Bato Emergency Response and Monitoring System (BERMS). Authorized administrators should verify and update the official agency hotline numbers under Admin > Agencies & Hotlines, and approve responder accounts before live municipal deployment. In life-threatening emergencies, residents may also dial 911.',
      adminId,
      now,
      now
    );
  }
}
