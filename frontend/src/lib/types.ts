export type Paginated<T> = { count: number; next: string | null; previous: string | null; results: T[] };

export type SubscriptionState = {
  status: "none" | "active" | "grace" | "expired" | "paused" | "scheduled";
  ends_at: string | null;
  grace_ends_at: string | null;
  days_left: number | null;
  plan: { code: string; name: string; limits: Record<string, number | null> } | null;
};

export type Workspace = {
  onboarding_step: "phone" | "profile" | "verification" | "plan" | "setup" | "done";
  can_write: boolean;
  read_only: boolean;
  read_only_reasons: string[];
  verification_status: string;
  is_verified: boolean;
  subscription: SubscriptionState;
};

export type Me = {
  user: {
    id: string;
    full_name: string;
    phone: string;
    phone_display: string;
    email: string;
    role: "doctor" | "staff" | "admin";
    admin_level: string;
    preferred_language: "en" | "bn";
    phone_verified: boolean;
    two_factor_enabled: boolean;
  };
  doctor: {
    id: string;
    full_name: string;
    bmdc_reg_no: string;
    primary_degree: string;
    qualifications: string;
    category: string;
    specialty: string;
    designation: string;
    verification_status: string;
    is_verified: boolean;
    default_chamber_id: string | null;
    prescription_language: string;
    has_signature: boolean;
  } | null;
  workspace: Workspace | null;
};

export type Allergy = { id: string; substance: string; reaction: string; severity: string };

export type Patient = {
  id: string;
  patient_code: string;
  full_name: string;
  phone: string;
  phone_display: string;
  alt_phone: string;
  date_of_birth: string | null;
  age_years: number | null;
  age_months: number | null;
  age_display: string;
  gender: "" | "male" | "female" | "other";
  address: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  blood_group: string;
  past_history: string;
  notes: string;
  sms_consent: boolean;
  allergies: Allergy[];
  last_visit_at: string | null;
  visit_count: number;
  created_at: string;
};

export type Medicine = {
  id: string;
  brand_name: string;
  display_name: string;
  generic: string;
  generic_text: string;
  manufacturer: string;
  strength: string;
  dosage_form: string;
  form_abbr: string;
  route: string;
  therapeutic_class: string;
  groups: string[];
  status: string;
  data_quality: "verified" | "unverified" | "incomplete";
  is_custom: boolean;
  is_favorite: boolean;
  defaults?: { dose: string; frequency: string; duration: string; instructions: string } | null;
};

export type RxItem = {
  medicine: string | null;
  medicine_name: string;
  generic_name: string;
  dose: string;
  frequency: string;
  duration: string;
  quantity: string;
  route: string;
  timing: string;
  instructions: string;
};

export type Complaint = { text: string; duration: string };
export type Investigation = { name: string; note: string };

export type DraftData = {
  patient: string;
  chamber: string | null;
  appointment?: string | null;
  design: string | null;
  visit_type: "new" | "follow_up" | "report";
  language: "en" | "bn";
  weight_kg: string;
  height_cm: string;
  bp_systolic: string;
  bp_diastolic: string;
  pulse: string;
  temperature_f: string;
  spo2: string;
  respiratory_rate: string;
  chief_complaints: Complaint[];
  history_present: string;
  past_history: string;
  drug_history: string;
  allergy_history: string;
  examination: string;
  notes: string;
  diagnosis: string[];
  differential_diagnosis: string[];
  investigations: Investigation[];
  advice: string;
  non_pharm: string;
  follow_up_date: string;
  follow_up_note: string;
  items: RxItem[];
};

export type Design = {
  id: string;
  name: string;
  template: string;
  is_default: boolean;
  page_size: "A4" | "A5" | "Letter" | "custom";
  page_width_mm: number | null;
  page_height_mm: number | null;
  margins_mm: [number, number, number, number];
  primary_color: string;
  accent_color: string;
  font_family: string;
  font_size_pt: string;
  density: "compact" | "comfortable" | "spacious";
  layout_columns: number;
  sections: Record<string, boolean>;
  header: { lines_en?: string[]; lines_bn?: string[]; title_bn?: string };
  footer_text: string;
  show_qr: boolean;
  qr_position: "header" | "footer";
  show_signature: boolean;
  pad_mode: boolean;
  pad_offset_x_mm: number;
  pad_offset_y_mm: number;
  pad_header_height_mm: number;
  pad_footer_height_mm: number;
  has_logo: boolean;
  chamber: string | null;
};

export type DoctorHeader = {
  name: string;
  qualifications: string;
  specialty: string;
  designation: string;
  workplace: string;
  bmdc_reg_no: string;
  is_verified: boolean;
  chamber: { name: string; address: string; phone: string } | null;
};

export type Prescription = Omit<DraftData, "patient" | "weight_kg" | "height_cm" | "temperature_f" | "bp_systolic" | "bp_diastolic" | "pulse" | "spo2" | "respiratory_rate" | "follow_up_date"> & {
  id: string;
  client_id: string;
  status: "draft" | "finalized" | "void";
  version: number;
  rx_number: string;
  patient: { id: string; name: string; code: string; age: string; gender: string; phone: string; blood_group: string };
  encounter_id: string;
  visit_at: string;
  weight_kg: string | null;
  height_cm: string | null;
  temperature_f: string | null;
  bp_systolic: number | null;
  bp_diastolic: number | null;
  pulse: number | null;
  spo2: number | null;
  respiratory_rate: number | null;
  follow_up_date: string | null;
  finalized_at: string | null;
  verify_code: string | null;
  void_reason: string;
  created_at: string;
  updated_at: string;
  doctor_header: DoctorHeader;
  design_detail: Design | null;
};

export type Chamber = {
  id: string;
  name: string;
  kind: "chamber" | "hospital" | "clinic";
  address: string;
  phone: string;
  consultation_fee: string | null;
  follow_up_fee: string | null;
  slot_minutes: number;
  daily_limit: number | null;
  accepts_walk_in: boolean;
  notes: string;
  is_active: boolean;
  is_default: boolean;
  schedules: { id?: number; weekday: number; start_time: string; end_time: string; break_start: string | null; break_end: string | null }[];
  closures: { id: number; date: string; reason: string }[];
};

export type Appointment = {
  id: string;
  chamber: string;
  chamber_name: string;
  patient: string;
  patient_name: string;
  patient_code: string;
  patient_phone: string;
  patient_age: string;
  date: string;
  time: string | null;
  serial_no: number;
  kind: "walk_in" | "appointment";
  status: string;
  fee: string | null;
  payment_status: string;
  reason: string;
  notes: string;
  estimated_wait_minutes?: number;
};

export type FollowUp = {
  id: string;
  patient: string;
  patient_name: string;
  patient_code: string;
  patient_phone: string;
  prescription: string | null;
  rx_number: string;
  due_date: string;
  reason: string;
  notes: string;
  required_tests: string;
  status: string;
  is_overdue: boolean;
};

export type Plan = {
  id: string;
  code: string;
  name: string;
  name_bn: string;
  description: string;
  period: string;
  duration_days: number;
  price: string;
  effective_price: string;
  promo_active: boolean;
  discount_label: string;
  per_month: string;
  savings: { amount: string; percent: number } | null;
  features: string[];
  limits: Record<string, number | null>;
  is_best_value: boolean;
};

export type Payment = {
  id: string;
  plan: string;
  plan_name: string;
  amount: string;
  method: string;
  method_display: string;
  provider: string;
  transaction_id: string;
  sender_number: string;
  status: string;
  status_display: string;
  rejection_reason: string;
  receipt_no: string | null;
  created_at: string;
  reviewed_at: string | null;
  has_proof: boolean;
  doctor?: { id: string; name: string; phone: string };
  duplicate_trx?: boolean;
};
