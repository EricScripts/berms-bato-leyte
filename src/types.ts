export type UserRole = 'resident' | 'responder' | 'admin';

export interface AuthUser {
  id: number;
  role: UserRole;
  fullName: string;
  email: string;
  phone: string | null;
  status: string;
  agencyId: number | null;
  agencyCode: string | null;
  agencyShortName: string | null;
  isResponderApproved: boolean;
  availabilityStatus: string | null;
}

export interface EmergencyCategory {
  id: number;
  slug: string;
  name: string;
  description: string;
  default_priority: 'low' | 'medium' | 'high' | 'critical';
  icon: string;
  color: string;
  is_active: number;
  sort_order: number;
}

export interface Barangay {
  id: number;
  name: string;
  district_type: 'Poblacion' | 'Coastal' | 'Upland' | 'Rural';
  latitude: number;
  longitude: number;
  is_coastal: number;
  is_active: number;
}

export interface AgencyWithContact {
  id: number;
  code: string;
  name: string;
  short_name: string;
  description: string;
  office_address: string;
  coverage_area: string;
  services: string;
  operating_hours: string;
  is_active: number;
  contact_id: number | null;
  contact_label: string | null;
  phone_number: string | null;
  alt_phone_number: string | null;
  contact_person: string | null;
  is_placeholder: number | null;
}

export interface SafetyAnnouncement {
  id: number;
  title: string;
  content: string;
  severity: 'info' | 'advisory' | 'warning' | 'emergency';
  is_published: number;
  created_at: string;
}

export interface BootstrapData {
  categories: EmergencyCategory[];
  barangays: Barangay[];
  agencies: AgencyWithContact[];
  announcements: SafetyAnnouncement[];
  settings: {
    allowAnonymousReports: boolean;
    municipalityName: string;
    provinceName: string;
    timezone: string;
    nationalEmergencyHotline: string;
    smsProviderConfigured: boolean;
    emailProviderConfigured: boolean;
  };
}

export interface IncidentAssignment {
  id: number;
  incident_id: number;
  agency_id: number;
  agency_code: string;
  agency_name?: string;
  agency_short_name: string;
  assignment_type: 'auto_recommended' | 'manual' | 'backup_request';
  acceptance_status: 'pending' | 'accepted' | 'declined' | 'reassigned';
  decline_reason?: string | null;
  responder_name?: string | null;
  assigned_at: string;
  responded_at?: string | null;
  dispatched_at?: string | null;
  arrived_at?: string | null;
  resolved_at?: string | null;
  escalation_notified_at?: string | null;
}

export interface IncidentSummary {
  id: number;
  reference_number: string;
  category_id: number;
  category_name: string;
  category_color: string;
  category_icon?: string;
  barangay_id: number;
  barangay_name: string;
  location_details: string;
  latitude: number | null;
  longitude: number | null;
  mapLatitude: number;
  mapLongitude: number;
  hasExactGps: boolean;
  affected_count: number;
  priority: 'low' | 'medium' | 'high' | 'critical';
  current_status: string;
  is_public_advisory: number;
  reported_at: string;
  dispatched_at: string | null;
  arrived_at: string | null;
  resolved_at: string | null;
  closed_at: string | null;
  assignments: IncidentAssignment[];
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  incident_id: number | null;
  is_read: number;
  created_at: string;
}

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
