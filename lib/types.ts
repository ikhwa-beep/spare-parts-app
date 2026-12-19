export type UserRole = 'admin' | 'engineer' | 'technician' | 'requestor';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrator',
  engineer: 'Engineer',
  technician: 'Maintenance Technician',
  requestor: 'Requestor',
};

export const ROLE_BADGE_CLASSES: Record<UserRole, string> = {
  admin: 'bg-purple-100 text-purple-800 border-purple-200',
  engineer: 'bg-blue-100 text-blue-800 border-blue-200',
  technician: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  requestor: 'bg-slate-100 text-slate-700 border-slate-200',
};

export const HAZARDS = [
  'LOTO',
  'Hot Work',
  'Working at Height',
  'Confined Space',
  'None',
] as const;

export const MAINT_TYPES = [
  'Breakdown / Emergency',
  'Corrective',
  'Preventive',
  'Modification',
  'Upgrade',
  'Others',
] as const;

export const PRIORITIES = [
  'Urgent (Immediate)',
  'High',
  'Medium',
  'Low (Routine)',
] as const;

export const WO_STATUSES = [
  'Open',
  'In Progress',
  'Pending Parts',
  'Proceed to Vendor',
  'Completed',
] as const;

export type WoStatus = (typeof WO_STATUSES)[number];
export type MaintType = (typeof MAINT_TYPES)[number];
export type PriorityLevel = (typeof PRIORITIES)[number];

export const STATUS_BADGE_CLASSES: Record<string, string> = {
  Open: 'bg-amber-100 text-amber-800 border-amber-200',
  'In Progress': 'bg-blue-100 text-blue-800 border-blue-200',
  'Pending Parts': 'bg-orange-100 text-orange-800 border-orange-200',
  'Proceed to Vendor': 'bg-purple-100 text-purple-800 border-purple-200',
  Completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
};

export const PRIORITY_BADGE_CLASSES: Record<string, string> = {
  'Urgent (Immediate)': 'bg-red-100 text-red-800',
  High: 'bg-orange-100 text-orange-800',
  Medium: 'bg-amber-100 text-amber-800',
  'Low (Routine)': 'bg-slate-100 text-slate-700',
};

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  job_title?: string | null;
  is_active: boolean;
  created_by?: string | null;
  created_at?: string;
}

export interface Part {
  id: string;
  part_number: string;
  name: string;
  category: string;
  quantity: number;
  min_stock: number;
  unit: string;
  location: string;
  created_at?: string;
}

export interface Plant {
  id: string;
  code: string;
  name: string;
  created_at?: string;
}

export interface Line {
  id: string;
  plant_id: string;
  code: string;
  name: string;
  created_at?: string;
}

export interface Asset {
  id: string;
  line_id: string;
  asset_no: string;
  name: string;
  asset_type: string;
  serial_number?: string | null;
  manufacture_year?: number | null;
  certification?: string | null;
  operating_pressure?: string | null;
  design_pressure?: string | null;
  operating_temperature?: string | null;
  design_temperature?: string | null;
  capacity?: string | null;
  oem_manual_url?: string | null;
  schematic_url?: string | null;
  created_at?: string;
}

export interface WorkOrderPartItem {
  id?: string;
  part_id: string;
  part_number: string;
  part_name: string;
  quantity: number;
  unit: string;
}

export interface StatusLog {
  id: string;
  requisition_id: string;
  from_status: string | null;
  to_status: string;
  changed_by_name?: string | null;
  note?: string | null;
  changed_at: string;
}

export interface MaintenanceRequisition {
  id: string;
  requisition_no: string;
  req_date: string;
  department_area?: string | null;
  location?: string | null;
  asset_id?: string | null;
  equipment_name: string;
  maintenance_type: MaintType | string;
  maintenance_type_other?: string | null;
  priority_level: PriorityLevel | string;
  fault_description: string;
  hazards: string[];
  before_images?: string[] | null;
  after_images?: string[] | null;
  requested_by_name: string;
  requested_by_title?: string | null;
  requested_by_signature?: string | null;
  work_order_no?: string | null;
  assigned_technicians?: string[] | null;
  action_taken?: string | null;
  parts_used?: string | null;
  status: WoStatus | string;
  opened_at?: string | null;
  in_progress_at?: string | null;
  pending_parts_at?: string | null;
  completed_by_name?: string | null;
  completed_by_signature?: string | null;
  completed_at?: string | null;
  verified_by_name?: string | null;
  verified_by_signature?: string | null;
  verified_at?: string | null;
  response_time_minutes?: number | null;
  repair_time_minutes?: number | null;
  total_downtime_minutes?: number | null;
  time_since_last_failure_minutes?: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface PublicAssetOption {
  id: string;
  asset_no: string;
  name: string;
  asset_type: string;
  line_id: string | null;
  line_name: string | null;
  plant_id: string | null;
  plant_name: string | null;
}

export interface PublicAssetSummary {
  asset: Asset;
  line: Line | null;
  plant: Plant | null;
  stats: {
    total_requests: number;
    open_requests: number;
    completed_requests: number;
    failure_count: number;
    avg_repair_time_minutes: number | null;
    avg_mttf_minutes: number | null;
  };
  recent_history: Array<{
    requisition_no: string;
    work_order_no: string | null;
    req_date: string;
    maintenance_type: string;
    priority_level: string;
    fault_description: string;
    status: string;
    repair_time_minutes: number | null;
    total_downtime_minutes: number | null;
    opened_at: string | null;
    completed_at: string | null;
  }>;
}

export function canManageSystem(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'engineer';
}

export function isStaffRole(role: UserRole | null | undefined): boolean {
  return role === 'admin' || role === 'engineer' || role === 'technician';
}

export function getAppBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (typeof window !== 'undefined') return window.location.origin;
  return '';
}

export function isImageSignature(sig?: string | null): boolean {
  if (!sig) return false;
  return sig.startsWith('data:image/') || sig.startsWith('http://') || sig.startsWith('https://');
}

export function generateRequisitionNo(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.floor(100 + Math.random() * 900);
  return `REQ-${datePart}-${rand}`;
}

export function generateWorkOrderNo(): string {
  return `WO-${Math.floor(10000 + Math.random() * 90000)}`;
}
