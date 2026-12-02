import type { DatabaseSync } from 'node:sqlite';

export const WORKFLOW_STATUSES = [
  'Report Submitted',
  'Under Verification',
  'Assigned to Department',
  'Responder Accepted',
  'Responder Dispatched',
  'Responder On Site',
  'Assistance in Progress',
  'Resolved',
  'Closed',
] as const;

export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];

export function initializeSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE CHECK (name IN ('resident', 'responder', 'admin')),
      display_name TEXT NOT NULL,
      description TEXT NOT NULL,
      permissions_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'suspended')),
      privacy_consent_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS barangays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      district_type TEXT NOT NULL DEFAULT 'Rural' CHECK (district_type IN ('Poblacion', 'Coastal', 'Upland', 'Rural')),
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      is_coastal INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS residents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      barangay_id INTEGER REFERENCES barangays(id),
      address_details TEXT,
      emergency_contact_name TEXT,
      emergency_contact_phone TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS emergency_agencies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      description TEXT NOT NULL,
      office_address TEXT NOT NULL,
      coverage_area TEXT NOT NULL,
      services TEXT NOT NULL,
      operating_hours TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agency_contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agency_id INTEGER NOT NULL REFERENCES emergency_agencies(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      alt_phone_number TEXT,
      contact_person TEXT,
      is_primary INTEGER NOT NULL DEFAULT 1,
      is_placeholder INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS responders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      agency_id INTEGER NOT NULL REFERENCES emergency_agencies(id),
      badge_number TEXT,
      position_title TEXT,
      availability_status TEXT NOT NULL DEFAULT 'available' CHECK (availability_status IN ('available', 'on_duty', 'dispatched', 'off_duty')),
      is_approved INTEGER NOT NULL DEFAULT 0,
      approved_by INTEGER REFERENCES users(id),
      approved_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS emergency_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      default_priority TEXT NOT NULL DEFAULT 'high' CHECK (default_priority IN ('low', 'medium', 'high', 'critical')),
      icon TEXT NOT NULL,
      color TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS category_routing_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL REFERENCES emergency_categories(id) ON DELETE CASCADE,
      agency_id INTEGER NOT NULL REFERENCES emergency_agencies(id) ON DELETE CASCADE,
      is_primary INTEGER NOT NULL DEFAULT 1,
      auto_notify INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      UNIQUE(category_id, agency_id)
    );

    CREATE TABLE IF NOT EXISTS emergency_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_number TEXT NOT NULL UNIQUE,
      tracking_pin_hash TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES emergency_categories(id),
      barangay_id INTEGER NOT NULL REFERENCES barangays(id),
      reporter_user_id INTEGER REFERENCES users(id),
      reporter_name TEXT,
      reporter_phone TEXT,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL,
      location_details TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      affected_count INTEGER NOT NULL DEFAULT 1,
      priority TEXT NOT NULL DEFAULT 'high' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
      current_status TEXT NOT NULL DEFAULT 'Report Submitted' CHECK (
        current_status IN (
          'Report Submitted',
          'Under Verification',
          'Assigned to Department',
          'Responder Accepted',
          'Responder Dispatched',
          'Responder On Site',
          'Assistance in Progress',
          'Resolved',
          'Closed'
        )
      ),
      is_public_advisory INTEGER NOT NULL DEFAULT 0,
      reported_at TEXT NOT NULL,
      verified_at TEXT,
      dispatched_at TEXT,
      arrived_at TEXT,
      resolved_at TEXT,
      closed_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS incident_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id INTEGER NOT NULL REFERENCES emergency_incidents(id) ON DELETE CASCADE,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      uploaded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS incident_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id INTEGER NOT NULL REFERENCES emergency_incidents(id) ON DELETE CASCADE,
      agency_id INTEGER NOT NULL REFERENCES emergency_agencies(id),
      assigned_by_user_id INTEGER REFERENCES users(id),
      responder_user_id INTEGER REFERENCES users(id),
      assignment_type TEXT NOT NULL DEFAULT 'auto_recommended' CHECK (assignment_type IN ('auto_recommended', 'manual', 'backup_request')),
      acceptance_status TEXT NOT NULL DEFAULT 'pending' CHECK (acceptance_status IN ('pending', 'accepted', 'declined', 'reassigned')),
      decline_reason TEXT,
      notes TEXT,
      assigned_at TEXT NOT NULL,
      responded_at TEXT,
      dispatched_at TEXT,
      arrived_at TEXT,
      resolved_at TEXT,
      escalation_notified_at TEXT
    );

    CREATE TABLE IF NOT EXISTS incident_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id INTEGER NOT NULL REFERENCES emergency_incidents(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      changed_by_user_id INTEGER REFERENCES users(id),
      department_agency_id INTEGER REFERENCES emergency_agencies(id),
      remarks TEXT,
      actions_taken TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS incident_communications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id INTEGER NOT NULL REFERENCES emergency_incidents(id) ON DELETE CASCADE,
      sender_user_id INTEGER NOT NULL REFERENCES users(id),
      sender_agency_id INTEGER REFERENCES emergency_agencies(id),
      message TEXT NOT NULL,
      is_internal INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      agency_id INTEGER REFERENCES emergency_agencies(id) ON DELETE CASCADE,
      role_target TEXT CHECK (role_target IN ('resident', 'responder', 'admin', 'all')),
      incident_id INTEGER REFERENCES emergency_incidents(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS call_activity_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agency_id INTEGER NOT NULL REFERENCES emergency_agencies(id),
      caller_user_id INTEGER REFERENCES users(id),
      caller_name TEXT,
      caller_phone TEXT,
      incident_reference TEXT,
      channel TEXT NOT NULL CHECK (channel IN ('tel_link_initiated', 'desktop_number_copied', 'manual_log')),
      notes TEXT,
      logged_by_user_id INTEGER REFERENCES users(id),
      called_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS safety_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'advisory', 'warning', 'emergency')),
      is_published INTEGER NOT NULL DEFAULT 1,
      created_by_user_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS monthly_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_month INTEGER NOT NULL CHECK (report_month BETWEEN 0 AND 12),
      report_year INTEGER NOT NULL,
      generated_by_user_id INTEGER REFERENCES users(id),
      summary_json TEXT NOT NULL,
      notes TEXT,
      generated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      description TEXT NOT NULL,
      updated_by_user_id INTEGER REFERENCES users(id),
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_incidents_reported_at ON emergency_incidents(reported_at);
    CREATE INDEX IF NOT EXISTS idx_incidents_status ON emergency_incidents(current_status);
    CREATE INDEX IF NOT EXISTS idx_incidents_category ON emergency_incidents(category_id);
    CREATE INDEX IF NOT EXISTS idx_incidents_barangay ON emergency_incidents(barangay_id);
    CREATE INDEX IF NOT EXISTS idx_incidents_ref ON emergency_incidents(reference_number);
    CREATE INDEX IF NOT EXISTS idx_assignments_incident ON incident_assignments(incident_id);
    CREATE INDEX IF NOT EXISTS idx_assignments_agency ON incident_assignments(agency_id, acceptance_status);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_notifications_agency ON notifications(agency_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
  `);
}
