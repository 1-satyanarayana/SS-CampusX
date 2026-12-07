export type AppRole = 'super_host' | 'admin' | 'staff' | 'student';

export interface UserContext {
  id: string;
  email: string;
  role: AppRole;
  organizationId: string | null;
  profile: {
    id: string;
    email: string;
    full_name: string;
    phone?: string | null;
    avatar_url?: string | null;
    status: string;
    must_reset_password: boolean;
  };
  organization?: {
    id: string;
    company_name: string;
    company_logo_url?: string | null;
    company_address?: string | null;
    contact_email: string;
    contact_phone?: string | null;
    student_limit: number;
    status: string;
  } | null;
  settings?: Record<string, unknown> | null;
  student?: {
    id: string;
    college_id: string;
    roll_number: string;
    student_name: string;
    branch_name: string;
    section_name: string;
    pass_out_year: number;
    login_user_id: string;
    colleges?: {
      id: string;
      name: string;
      address: string;
      course: string;
      logo_url?: string | null;
    };
  } | null;
  staffPermissions?: Record<string, boolean> | null;
  assignedCollegeIds?: string[];
}

export interface CollegeCard {
  id: string;
  organization_id: string;
  name: string;
  address: string;
  course: string;
  logo_url?: string | null;
  contact_details?: string | null;
  totalStudents: number;
  totalBranches: number;
  totalSections: number;
  totalStaff: number;
  branches: string[];
  sections: string[];
  passOutYears: number[];
}

export interface StudentRecord {
  id: string;
  college_id: string;
  roll_number: string;
  student_name: string;
  branch_name: string;
  section_name: string;
  pass_out_year: number;
  login_user_id: string;
  status: string;
}

export interface AssessmentSection {
  id?: string;
  section_number: number;
  section_name: string;
  section_topic?: string;
  instructions?: string;
  question_count: number;
  section_marks: number;
  section_negative_marks: number;
  section_timer_minutes?: number | null;
  has_optional_timer: boolean;
  allow_question_navigation: boolean;
  allow_question_review: boolean;
  auto_switch_to_next: boolean;
  prevent_return_to_completed: boolean;
}
