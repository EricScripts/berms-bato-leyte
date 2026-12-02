-- BERMS (Bato Emergency Response and Monitoring System)
-- Production MySQL 8.0 / MariaDB 10.6+ Relational Schema
-- Municipality of Bato, Leyte, Philippines | Timezone: Asia/Manila (+08:00)

SET NAMES utf8mb4;
SET time_zone = '+08:00';

CREATE DATABASE IF NOT EXISTS berms_bato_leyte
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE berms_bato_leyte;

CREATE TABLE roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name ENUM('resident', 'responder', 'admin') NOT NULL UNIQUE,
  display_name VARCHAR(100) NOT NULL,
  description TEXT NOT NULL,
  permissions_json JSON NOT NULL
) ENGINE=InnoDB;

CREATE TABLE users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role_id INT NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(40) NULL,
  password_hash VARCHAR(255) NOT NULL,
  status ENUM('active', 'pending', 'suspended') NOT NULL DEFAULT 'active',
  privacy_consent_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id)
) ENGINE=InnoDB;

CREATE TABLE sessions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE,
  expires_at DATETIME NOT NULL,
  ip_address VARCHAR(64) NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE barangays (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  district_type ENUM('Poblacion', 'Coastal', 'Upland', 'Rural') NOT NULL DEFAULT 'Rural',
  latitude DECIMAL(10, 7) NOT NULL,
  longitude DECIMAL(10, 7) NOT NULL,
  is_coastal TINYINT(1) NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB;

CREATE TABLE residents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  barangay_id INT NULL,
  address_details VARCHAR(255) NULL,
  emergency_contact_name VARCHAR(150) NULL,
  emergency_contact_phone VARCHAR(40) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  CONSTRAINT fk_residents_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_residents_barangay FOREIGN KEY (barangay_id) REFERENCES barangays(id)
) ENGINE=InnoDB;

CREATE TABLE emergency_agencies (
  id INT AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  name VARCHAR(180) NOT NULL,
  short_name VARCHAR(60) NOT NULL,
  description TEXT NOT NULL,
  office_address VARCHAR(255) NOT NULL,
  coverage_area VARCHAR(180) NOT NULL,
  services TEXT NOT NULL,
  operating_hours VARCHAR(120) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB;

CREATE TABLE agency_contacts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  label VARCHAR(120) NOT NULL,
  phone_number VARCHAR(60) NOT NULL,
  alt_phone_number VARCHAR(60) NULL,
  contact_person VARCHAR(150) NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 1,
  is_placeholder TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL,
  CONSTRAINT fk_contacts_agency FOREIGN KEY (agency_id) REFERENCES emergency_agencies(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE responders (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL UNIQUE,
  agency_id INT NOT NULL,
  badge_number VARCHAR(60) NULL,
  position_title VARCHAR(120) NULL,
  availability_status ENUM('available', 'on_duty', 'dispatched', 'off_duty') NOT NULL DEFAULT 'available',
  is_approved TINYINT(1) NOT NULL DEFAULT 0,
  approved_by INT NULL,
  approved_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  CONSTRAINT fk_responders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_responders_agency FOREIGN KEY (agency_id) REFERENCES emergency_agencies(id),
  CONSTRAINT fk_responders_approver FOREIGN KEY (approved_by) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE emergency_categories (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(60) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL UNIQUE,
  description TEXT NOT NULL,
  default_priority ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'high',
  icon VARCHAR(40) NOT NULL,
  color VARCHAR(20) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  sort_order INT NOT NULL DEFAULT 0
) ENGINE=InnoDB;

CREATE TABLE category_routing_rules (
  id INT AUTO_INCREMENT PRIMARY KEY,
  category_id INT NOT NULL,
  agency_id INT NOT NULL,
  is_primary TINYINT(1) NOT NULL DEFAULT 1,
  auto_notify TINYINT(1) NOT NULL DEFAULT 1,
  notes VARCHAR(255) NULL,
  UNIQUE KEY uq_category_agency (category_id, agency_id),
  CONSTRAINT fk_routing_category FOREIGN KEY (category_id) REFERENCES emergency_categories(id) ON DELETE CASCADE,
  CONSTRAINT fk_routing_agency FOREIGN KEY (agency_id) REFERENCES emergency_agencies(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE emergency_incidents (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reference_number VARCHAR(40) NOT NULL UNIQUE,
  tracking_pin_hash VARCHAR(255) NOT NULL,
  category_id INT NOT NULL,
  barangay_id INT NOT NULL,
  reporter_user_id INT NULL,
  reporter_name VARCHAR(150) NULL,
  reporter_phone VARCHAR(40) NULL,
  is_anonymous TINYINT(1) NOT NULL DEFAULT 0,
  description TEXT NOT NULL,
  location_details VARCHAR(255) NOT NULL,
  latitude DECIMAL(10, 7) NULL,
  longitude DECIMAL(10, 7) NULL,
  affected_count INT NOT NULL DEFAULT 1,
  priority ENUM('low', 'medium', 'high', 'critical') NOT NULL DEFAULT 'high',
  current_status ENUM(
    'Report Submitted',
    'Under Verification',
    'Assigned to Department',
    'Responder Accepted',
    'Responder Dispatched',
    'Responder On Site',
    'Assistance in Progress',
    'Resolved',
    'Closed'
  ) NOT NULL DEFAULT 'Report Submitted',
  is_public_advisory TINYINT(1) NOT NULL DEFAULT 0,
  reported_at DATETIME NOT NULL,
  verified_at DATETIME NULL,
  dispatched_at DATETIME NULL,
  arrived_at DATETIME NULL,
  resolved_at DATETIME NULL,
  closed_at DATETIME NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_incidents_reported_at (reported_at),
  INDEX idx_incidents_status (current_status),
  CONSTRAINT fk_incidents_category FOREIGN KEY (category_id) REFERENCES emergency_categories(id),
  CONSTRAINT fk_incidents_barangay FOREIGN KEY (barangay_id) REFERENCES barangays(id),
  CONSTRAINT fk_incidents_reporter FOREIGN KEY (reporter_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE incident_attachments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  incident_id INT NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INT NOT NULL,
  uploaded_at DATETIME NOT NULL,
  CONSTRAINT fk_attachments_incident FOREIGN KEY (incident_id) REFERENCES emergency_incidents(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE incident_assignments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  incident_id INT NOT NULL,
  agency_id INT NOT NULL,
  assigned_by_user_id INT NULL,
  responder_user_id INT NULL,
  assignment_type ENUM('auto_recommended', 'manual', 'backup_request') NOT NULL DEFAULT 'auto_recommended',
  acceptance_status ENUM('pending', 'accepted', 'declined', 'reassigned') NOT NULL DEFAULT 'pending',
  decline_reason TEXT NULL,
  notes TEXT NULL,
  assigned_at DATETIME NOT NULL,
  responded_at DATETIME NULL,
  dispatched_at DATETIME NULL,
  arrived_at DATETIME NULL,
  resolved_at DATETIME NULL,
  escalation_notified_at DATETIME NULL,
  CONSTRAINT fk_assign_incident FOREIGN KEY (incident_id) REFERENCES emergency_incidents(id) ON DELETE CASCADE,
  CONSTRAINT fk_assign_agency FOREIGN KEY (agency_id) REFERENCES emergency_agencies(id),
  CONSTRAINT fk_assign_by FOREIGN KEY (assigned_by_user_id) REFERENCES users(id),
  CONSTRAINT fk_assign_responder FOREIGN KEY (responder_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE incident_status_history (
  id INT AUTO_INCREMENT PRIMARY KEY,
  incident_id INT NOT NULL,
  status VARCHAR(60) NOT NULL,
  changed_by_user_id INT NULL,
  department_agency_id INT NULL,
  remarks TEXT NULL,
  actions_taken TEXT NULL,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_history_incident FOREIGN KEY (incident_id) REFERENCES emergency_incidents(id) ON DELETE CASCADE,
  CONSTRAINT fk_history_user FOREIGN KEY (changed_by_user_id) REFERENCES users(id),
  CONSTRAINT fk_history_agency FOREIGN KEY (department_agency_id) REFERENCES emergency_agencies(id)
) ENGINE=InnoDB;

CREATE TABLE incident_communications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  incident_id INT NOT NULL,
  sender_user_id INT NOT NULL,
  sender_agency_id INT NULL,
  message TEXT NOT NULL,
  is_internal TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_comms_incident FOREIGN KEY (incident_id) REFERENCES emergency_incidents(id) ON DELETE CASCADE,
  CONSTRAINT fk_comms_user FOREIGN KEY (sender_user_id) REFERENCES users(id),
  CONSTRAINT fk_comms_agency FOREIGN KEY (sender_agency_id) REFERENCES emergency_agencies(id)
) ENGINE=InnoDB;

CREATE TABLE notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  agency_id INT NULL,
  role_target ENUM('resident', 'responder', 'admin', 'all') NULL,
  incident_id INT NULL,
  type VARCHAR(60) NOT NULL,
  title VARCHAR(180) NOT NULL,
  message TEXT NOT NULL,
  is_read TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL,
  CONSTRAINT fk_notif_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_notif_agency FOREIGN KEY (agency_id) REFERENCES emergency_agencies(id) ON DELETE CASCADE,
  CONSTRAINT fk_notif_incident FOREIGN KEY (incident_id) REFERENCES emergency_incidents(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE call_activity_records (
  id INT AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  caller_user_id INT NULL,
  caller_name VARCHAR(150) NULL,
  caller_phone VARCHAR(40) NULL,
  incident_reference VARCHAR(40) NULL,
  channel ENUM('tel_link_initiated', 'desktop_number_copied', 'manual_log') NOT NULL,
  notes TEXT NULL,
  logged_by_user_id INT NULL,
  called_at DATETIME NOT NULL,
  CONSTRAINT fk_calls_agency FOREIGN KEY (agency_id) REFERENCES emergency_agencies(id),
  CONSTRAINT fk_calls_caller FOREIGN KEY (caller_user_id) REFERENCES users(id),
  CONSTRAINT fk_calls_logger FOREIGN KEY (logged_by_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE safety_announcements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  content TEXT NOT NULL,
  severity ENUM('info', 'advisory', 'warning', 'emergency') NOT NULL DEFAULT 'info',
  is_published TINYINT(1) NOT NULL DEFAULT 1,
  created_by_user_id INT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  CONSTRAINT fk_announce_user FOREIGN KEY (created_by_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE monthly_reports (
  id INT AUTO_INCREMENT PRIMARY KEY,
  report_month INT NOT NULL,
  report_year INT NOT NULL,
  generated_by_user_id INT NULL,
  summary_json JSON NOT NULL,
  notes TEXT NULL,
  generated_at DATETIME NOT NULL,
  CONSTRAINT fk_reports_user FOREIGN KEY (generated_by_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE system_settings (
  `key` VARCHAR(100) PRIMARY KEY,
  value TEXT NOT NULL,
  description VARCHAR(255) NOT NULL,
  updated_by_user_id INT NULL,
  updated_at DATETIME NOT NULL,
  CONSTRAINT fk_settings_user FOREIGN KEY (updated_by_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE audit_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  action VARCHAR(100) NOT NULL,
  entity_type VARCHAR(60) NOT NULL,
  entity_id VARCHAR(60) NULL,
  details_json JSON NULL,
  ip_address VARCHAR(64) NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_audit_created (created_at),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;
