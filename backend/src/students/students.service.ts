import crypto from 'node:crypto';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import { parseExcelBuffer, buildExcelBuffer } from '../utils/excel.js';

export interface StudentRowInput {
  rowNumber: number;
  rollNumber: string;
  studentName: string;
  branch: string;
  section: string;
  passOutYear: number;
  userId: string;
  password: string;
}

export interface ValidatedImportRow extends StudentRowInput {
  valid: boolean;
  errors: string[];
}

function buildStudentAuthEmail(userId: string, orgId: string): string {
  if (userId.includes('@')) return userId.toLowerCase();
  const safe = userId.toLowerCase().replace(/[^a-z0-9._-]/g, '_');
  return `${safe}.${orgId.slice(0, 8)}@student.lms.local`;
}

async function ensureBranchSectionBatch(
  organizationId: string,
  collegeId: string,
  branchName: string,
  sectionName: string,
  passOutYear: number
) {
  const supabase = getSupabaseAdmin();
  const { data: branch } = await supabase
    .from('branches')
    .upsert({ organization_id: organizationId, college_id: collegeId, name: branchName }, { onConflict: 'college_id,name' })
    .select('id')
    .single();

  const { data: section } = await supabase
    .from('sections')
    .upsert(
      { organization_id: organizationId, college_id: collegeId, branch_id: branch?.id ?? null, name: sectionName },
      { onConflict: 'college_id,branch_id,name' }
    )
    .select('id')
    .single();

  const { data: batch } = await supabase
    .from('batches')
    .upsert(
      { organization_id: organizationId, college_id: collegeId, pass_out_year: passOutYear, label: `Batch ${passOutYear}` },
      { onConflict: 'college_id,pass_out_year' }
    )
    .select('id')
    .single();

  return { branchId: branch?.id ?? null, sectionId: section?.id ?? null, batchId: batch?.id ?? null };
}

export async function createSingleStudent(params: {
  organizationId: string;
  collegeId: string;
  rollNumber: string;
  studentName: string;
  branch: string;
  section: string;
  passOutYear: number;
  userId: string;
  password: string;
  actorId: string;
}) {
  const supabase = getSupabaseAdmin();

  // Verify college belongs to organization
  const { data: college } = await supabase
    .from('colleges')
    .select('id')
    .eq('id', params.collegeId)
    .eq('organization_id', params.organizationId)
    .eq('is_archived', false)
    .single();
  if (!college) throw new AppError('College not found in organization', 404);

  // Check student limit before creating Auth user
  const [{ data: org }, { count: currentCount }] = await Promise.all([
    supabase.from('organizations').select('student_limit').eq('id', params.organizationId).single(),
    supabase
      .from('students')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', params.organizationId)
      .eq('is_archived', false),
  ]);

  if (!org) throw new AppError('Organization not found', 404);
  if ((currentCount ?? 0) >= org.student_limit) {
    throw new AppError(
      `Student limit reached (${currentCount}/${org.student_limit}). Upgrade student slots to add more students.`,
      403
    );
  }

  // Check duplicate roll number in college and userId in organization
  const [{ data: dupRoll }, { data: dupUser }] = await Promise.all([
    supabase
      .from('students')
      .select('id')
      .eq('college_id', params.collegeId)
      .ilike('roll_number', params.rollNumber.trim())
      .maybeSingle(),
    supabase
      .from('students')
      .select('id')
      .eq('organization_id', params.organizationId)
      .ilike('login_user_id', params.userId.trim())
      .maybeSingle(),
  ]);

  if (dupRoll) throw new AppError(`Duplicate Roll Number "${params.rollNumber}" in this college`, 409);
  if (dupUser) throw new AppError(`Duplicate User ID "${params.userId}" in this organization`, 409);

  const authEmail = buildStudentAuthEmail(params.userId.trim(), params.organizationId);
  const { data: authData, error: authErr } = await supabase.auth.admin.createUser({
    email: authEmail,
    password: params.password,
    email_confirm: true,
    user_metadata: {
      role: 'student',
      full_name: params.studentName.trim(),
      login_user_id: params.userId.trim(),
    },
  });

  if (authErr || !authData.user) {
    throw new AppError(authErr?.message || 'Failed to provision student login', 400);
  }

  const userUuid = authData.user.id;
  try {
    const { branchId, sectionId, batchId } = await ensureBranchSectionBatch(
      params.organizationId,
      params.collegeId,
      params.branch.trim(),
      params.section.trim(),
      params.passOutYear
    );

    await supabase.from('profiles').upsert({
      id: userUuid,
      organization_id: params.organizationId,
      email: authEmail,
      full_name: params.studentName.trim(),
      user_identifier: params.userId.trim(),
      status: 'active',
    });

    await supabase.from('user_roles').insert({
      user_id: userUuid,
      organization_id: params.organizationId,
      role: 'student',
      assigned_by: params.actorId,
    });

    const { data: student, error: studentErr } = await supabase
      .from('students')
      .insert({
        organization_id: params.organizationId,
        college_id: params.collegeId,
        branch_id: branchId,
        section_id: sectionId,
        batch_id: batchId,
        user_id: userUuid,
        roll_number: params.rollNumber.trim(),
        student_name: params.studentName.trim(),
        branch_name: params.branch.trim(),
        section_name: params.section.trim(),
        pass_out_year: params.passOutYear,
        login_user_id: params.userId.trim(),
        created_by: params.actorId,
      })
      .select('*')
      .single();

    if (studentErr) throw new AppError(studentErr.message, 400);
    return student;
  } catch (err) {
    await supabase.auth.admin.deleteUser(userUuid);
    throw err;
  }
}

export async function previewStudentExcelImport(
  organizationId: string,
  collegeId: string,
  fileBuffer: Buffer
): Promise<{
  totalRows: number;
  validCount: number;
  invalidCount: number;
  rows: ValidatedImportRow[];
  availableSlots: number;
}> {
  const supabase = getSupabaseAdmin();
  const { data: college } = await supabase
    .from('colleges')
    .select('id, name')
    .eq('id', collegeId)
    .eq('organization_id', organizationId)
    .eq('is_archived', false)
    .single();
  if (!college) throw new AppError('College does not belong to this organization', 404);

  const rawRows = parseExcelBuffer(fileBuffer);
  if (rawRows.length === 0) {
    throw new AppError('Uploaded Excel file contains no data rows', 400);
  }

  const [{ data: existingCollegeRolls }, { data: existingOrgUserIds }, { data: org }, { count: currentCount }] =
    await Promise.all([
      supabase.from('students').select('roll_number').eq('college_id', collegeId),
      supabase.from('students').select('login_user_id').eq('organization_id', organizationId),
      supabase.from('organizations').select('student_limit').eq('id', organizationId).single(),
      supabase.from('students').select('id', { count: 'exact', head: true }).eq('organization_id', organizationId).eq('is_archived', false),
    ]);

  const dbRolls = new Set((existingCollegeRolls ?? []).map((r) => r.roll_number.toLowerCase()));
  const dbUserIds = new Set((existingOrgUserIds ?? []).map((r) => r.login_user_id.toLowerCase()));
  const seenRolls = new Set<string>();
  const seenUserIds = new Set<string>();

  const rows: ValidatedImportRow[] = rawRows.map((raw, idx) => {
    const rollNumber = raw['Roll Number'] || raw['roll_number'] || raw['RollNumber'] || '';
    const studentName = raw['Name'] || raw['Student Name'] || raw['name'] || '';
    const branch = raw['Branch'] || raw['branch'] || '';
    const section = raw['Section'] || raw['section'] || '';
    const yearRaw = raw['Pass-out Year'] || raw['Passout Year'] || raw['pass_out_year'] || '';
    const passOutYear = Number.parseInt(yearRaw, 10);
    const userId = raw['User ID'] || raw['user_id'] || raw['UserID'] || '';
    const password = raw['Password'] || raw['password'] || '';
    const rowCollege = raw['College'] || raw['college'] || '';

    const errors: string[] = [];
    if (!rollNumber) errors.push('Missing Roll Number');
    if (!studentName) errors.push('Missing Name');
    if (!branch) errors.push('Missing Branch');
    if (!section) errors.push('Missing Section');
    if (!Number.isInteger(passOutYear) || passOutYear < 2000 || passOutYear > 2100) {
      errors.push('Invalid Pass-out Year (expected 2000-2100)');
    }
    if (!userId) errors.push('Missing User ID');
    if (!password || password.length < 6) errors.push('Password must be at least 6 characters');
    if (rowCollege && rowCollege.toLowerCase() !== college.name.toLowerCase()) {
      errors.push(`College mismatch ("${rowCollege}" != "${college.name}")`);
    }

    const rollKey = rollNumber.toLowerCase();
    if (rollKey) {
      if (dbRolls.has(rollKey)) errors.push('Roll Number already exists in this college');
      if (seenRolls.has(rollKey)) errors.push('Duplicate Roll Number in uploaded sheet');
      seenRolls.add(rollKey);
    }

    const userKey = userId.toLowerCase();
    if (userKey) {
      if (dbUserIds.has(userKey)) errors.push('User ID already exists in organization');
      if (seenUserIds.has(userKey)) errors.push('Duplicate User ID in uploaded sheet');
      seenUserIds.add(userKey);
    }

    return {
      rowNumber: idx + 2,
      rollNumber,
      studentName,
      branch,
      section,
      passOutYear: Number.isInteger(passOutYear) ? passOutYear : 0,
      userId,
      password,
      valid: errors.length === 0,
      errors,
    };
  });

  const validCount = rows.filter((r) => r.valid).length;
  const availableSlots = Math.max(0, (org?.student_limit ?? 0) - (currentCount ?? 0));

  return {
    totalRows: rows.length,
    validCount,
    invalidCount: rows.length - validCount,
    rows,
    availableSlots,
  };
}

export async function commitStudentImportBatch(params: {
  organizationId: string;
  collegeId: string;
  fileName: string;
  rows: StudentRowInput[];
  actorId: string;
}) {
  const supabase = getSupabaseAdmin();

  const { data: job, error: jobErr } = await supabase
    .from('student_import_jobs')
    .insert({
      organization_id: params.organizationId,
      college_id: params.collegeId,
      uploaded_by: params.actorId,
      file_name: params.fileName,
      total_rows: params.rows.length,
      valid_rows: params.rows.length,
      status: 'processing',
    })
    .select('*')
    .single();

  if (jobErr || !job) throw new AppError(jobErr?.message || 'Unable to start import job', 400);

  let importedRows = 0;
  let failedRows = 0;
  const failedDetails: Array<{ rowNumber: number; rollNumber: string; userId: string; error: string }> = [];

  // Process in batches of 20 to avoid connection pool saturation
  const batchSize = 20;
  for (let i = 0; i < params.rows.length; i += batchSize) {
    const chunk = params.rows.slice(i, i + batchSize);
    for (const row of chunk) {
      try {
        await createSingleStudent({
          organizationId: params.organizationId,
          collegeId: params.collegeId,
          rollNumber: row.rollNumber,
          studentName: row.studentName,
          branch: row.branch,
          section: row.section,
          passOutYear: row.passOutYear,
          userId: row.userId,
          password: row.password,
          actorId: params.actorId,
        });
        importedRows++;
      } catch (err) {
        failedRows++;
        const msg = (err as Error).message || 'Import error';
        failedDetails.push({
          rowNumber: row.rowNumber,
          rollNumber: row.rollNumber,
          userId: row.userId,
          error: msg,
        });
        await supabase.from('student_import_errors').insert({
          job_id: job.id,
          organization_id: params.organizationId,
          row_number: row.rowNumber,
          roll_number: row.rollNumber,
          login_user_id: row.userId,
          raw_row: {
            rollNumber: row.rollNumber,
            studentName: row.studentName,
            branch: row.branch,
            section: row.section,
            passOutYear: row.passOutYear,
            userId: row.userId,
          },
          error_message: msg,
        });
      }
    }
    await supabase
      .from('student_import_jobs')
      .update({ imported_rows: importedRows, failed_rows: failedRows })
      .eq('id', job.id);
  }

  const finalStatus = failedRows === 0 ? 'completed' : importedRows > 0 ? 'completed_with_errors' : 'failed';
  await supabase
    .from('student_import_jobs')
    .update({
      imported_rows: importedRows,
      failed_rows: failedRows,
      status: finalStatus,
      completed_at: new Date().toISOString(),
    })
    .eq('id', job.id);

  return {
    jobId: job.id,
    status: finalStatus,
    totalRows: params.rows.length,
    importedRows,
    failedRows,
    failedDetails,
  };
}

export function generateStudentTemplateExcel(): Buffer {
  return buildExcelBuffer(
    [
      {
        'Roll Number': '22CS001',
        Name: 'Aarav Sharma',
        Branch: 'Computer Science',
        Section: 'A',
        'Pass-out Year': 2026,
        'User ID': '22cs001',
        Password: 'ChangeMe@123',
      },
      {
        'Roll Number': '22CS002',
        Name: 'Diya Patel',
        Branch: 'Computer Science',
        Section: 'B',
        'Pass-out Year': 2026,
        'User ID': '22cs002',
        Password: 'ChangeMe@123',
      },
      {
        'Roll Number': '22EC001',
        Name: 'Rohan Verma',
        Branch: 'Electronics & Comm',
        Section: 'A',
        'Pass-out Year': 2027,
        'User ID': '22ec001',
        Password: 'ChangeMe@123',
      },
    ],
    'Students_Template'
  );
}

export async function issueOneTimeCredentialReset(studentId: string, organizationId: string) {
  const supabase = getSupabaseAdmin();
  const { data: student, error } = await supabase
    .from('students')
    .select('id, user_id, login_user_id, student_name')
    .eq('id', studentId)
    .eq('organization_id', organizationId)
    .single();

  if (error || !student) throw new AppError('Student not found', 404);

  // Generate a cryptographically random one-time temporary password (never stored in DB)
  const tempPassword = `Lms!${crypto.randomBytes(6).toString('base64url')}`;
  const { error: updateErr } = await supabase.auth.admin.updateUserById(student.user_id, {
    password: tempPassword,
  });
  if (updateErr) throw new AppError(updateErr.message, 400);

  await supabase
    .from('profiles')
    .update({ must_reset_password: true })
    .eq('id', student.user_id);

  return {
    studentId: student.id,
    loginUserId: student.login_user_id,
    studentName: student.student_name,
    oneTimeTemporaryPassword: tempPassword,
    note: 'Distribute securely to the student once. They will be prompted to set a new password upon login.',
  };
}
