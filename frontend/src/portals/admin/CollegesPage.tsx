import React, { useCallback, useEffect, useState } from 'react';
import {
  School,
  Plus,
  Users,
  Upload,
  Download,
  KeyRound,
  Archive,
  Pencil,
  Search,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { adminNav } from './AdminDashboard';
import { Badge, Button, Card, CardChip, ConfirmDialog, EmptyState, FileUploadButton, Modal, NotchedCard, PageLoader } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';
import type { CollegeCard, StudentRecord } from '../../types';

interface PreviewRow {
  rowNumber: number;
  rollNumber: string;
  studentName: string;
  branch: string;
  section: string;
  passOutYear: number;
  userId: string;
  password: string;
  valid: boolean;
  errors: string[];
}

export default function CollegesPage() {
  const { pushToast } = useToast();
  const [colleges, setColleges] = useState<CollegeCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [collegeModalOpen, setCollegeModalOpen] = useState(false);
  const [editingCollege, setEditingCollege] = useState<CollegeCard | null>(null);
  const [collegeForm, setCollegeForm] = useState({ name: '', address: '', course: '', contactDetails: '', logoUrl: '' });
  const [saving, setSaving] = useState(false);

  // Active opened college for Student Management
  const [activeCollege, setActiveCollege] = useState<CollegeCard | null>(null);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentsLoading, setStudentsLoading] = useState(false);

  // Manual student creation
  const [manualOpen, setManualOpen] = useState(false);
  const [studentForm, setStudentForm] = useState({
    rollNumber: '',
    studentName: '',
    branch: '',
    section: '',
    passOutYear: 2026,
    userId: '',
    password: '',
  });

  // Bulk Excel Upload
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkFileName, setBulkFileName] = useState('');
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [importResult, setImportResult] = useState<{
    jobId: string;
    importedRows: number;
    failedRows: number;
  } | null>(null);

  const [credentialPopup, setCredentialPopup] = useState<{
    studentName: string;
    loginUserId: string;
    oneTimeTemporaryPassword: string;
  } | null>(null);
  const [archiveCollegeTarget, setArchiveCollegeTarget] = useState<CollegeCard | null>(null);

  const loadColleges = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ colleges: CollegeCard[] }>('/colleges');
      setColleges(res.colleges);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadColleges();
  }, [loadColleges]);

  const loadStudents = useCallback(
    async (collegeId: string) => {
      setStudentsLoading(true);
      try {
        const qs = studentSearch ? `?search=${encodeURIComponent(studentSearch)}` : '';
        const res = await apiRequest<{ students: StudentRecord[] }>(`/students/college/${collegeId}${qs}`);
        setStudents(res.students);
      } catch (err) {
        pushToast('error', (err as Error).message);
      } finally {
        setStudentsLoading(false);
      }
    },
    [studentSearch, pushToast]
  );

  useEffect(() => {
    if (activeCollege) {
      void loadStudents(activeCollege.id);
    }
  }, [activeCollege, loadStudents]);

  const handleSaveCollege = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingCollege) {
        await apiRequest(`/colleges/${editingCollege.id}`, {
          method: 'PATCH',
          body: JSON.stringify(collegeForm),
        });
        pushToast('success', 'College updated');
      } else {
        await apiRequest('/colleges', {
          method: 'POST',
          body: JSON.stringify(collegeForm),
        });
        pushToast('success', 'College added successfully');
      }
      setCollegeModalOpen(false);
      setEditingCollege(null);
      await loadColleges();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCollege) return;
    setSaving(true);
    try {
      await apiRequest(`/students/college/${activeCollege.id}`, {
        method: 'POST',
        body: JSON.stringify(studentForm),
      });
      pushToast('success', 'Student account created securely in Supabase Auth');
      setManualOpen(false);
      setStudentForm({ rollNumber: '', studentName: '', branch: '', section: '', passOutYear: 2026, userId: '', password: '' });
      await Promise.all([loadStudents(activeCollege.id), loadColleges()]);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleExcelPreview = async (file: File) => {
    if (!activeCollege) return;
    setSaving(true);
    setImportResult(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ rows: PreviewRow[] }>(
        `/students/college/${activeCollege.id}/import/preview`,
        { method: 'POST', body: fd }
      );
      setBulkFileName(file.name);
      setPreviewRows(res.rows);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleCommitImport = async () => {
    if (!activeCollege) return;
    const validRows = previewRows.filter((r) => r.valid);
    if (validRows.length === 0) {
      pushToast('error', 'No valid rows to import.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ jobId: string; importedRows: number; failedRows: number }>(
        `/students/college/${activeCollege.id}/import/commit`,
        {
          method: 'POST',
          body: JSON.stringify({ fileName: bulkFileName || 'students.xlsx', rows: validRows }),
        }
      );
      setImportResult(res);
      pushToast('success', `Imported ${res.importedRows} students (${res.failedRows} failed).`);
      await Promise.all([loadStudents(activeCollege.id), loadColleges()]);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetStudentPassword = async (studentId: string) => {
    try {
      const res = await apiRequest<{
        studentName: string;
        loginUserId: string;
        oneTimeTemporaryPassword: string;
      }>(`/students/${studentId}/reset-password`, { method: 'POST' });
      setCredentialPopup(res);
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  if (activeCollege) {
    return (
      <PortalLayout portalTitle={`College: ${activeCollege.name}`} navItems={adminNav}>
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button variant="outline" onClick={() => setActiveCollege(null)}>
              <ArrowLeft className="w-4 h-4" /> Back to Colleges
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => downloadProtectedFile('/students/template', 'student_template.xlsx')}>
                <Download className="w-4 h-4" /> Excel Template
              </Button>
              <Button
                variant="outline"
                onClick={() => downloadProtectedFile(`/students/college/${activeCollege.id}/export`, `${activeCollege.name}_students.xlsx`)}
              >
                <Download className="w-4 h-4" /> Export College Excel
              </Button>
              <Button variant="secondary" onClick={() => { setPreviewRows([]); setImportResult(null); setBulkOpen(true); }}>
                <Upload className="w-4 h-4" /> Bulk Excel Upload
              </Button>
              <Button onClick={() => setManualOpen(true)}>
                <Plus className="w-4 h-4" /> Add Student
              </Button>
            </div>
          </div>

          <Card className="p-4">
            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Search by Roll Number, Name, or User ID..."
                className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </Card>

          {studentsLoading ? (
            <PageLoader />
          ) : students.length === 0 ? (
            <EmptyState
              icon={<Users className="w-6 h-6" />}
              title="No Students Enrolled Yet"
              description="Create students manually or upload an Excel sheet to generate secure Supabase Auth logins."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Roll Number</th>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Branch</th>
                      <th className="px-4 py-3">Section</th>
                      <th className="px-4 py-3">Pass-out Year</th>
                      <th className="px-4 py-3">User ID</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {students.map((st) => (
                      <tr key={st.id} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 font-semibold text-[#0F1E3D]">{st.roll_number}</td>
                        <td className="px-4 py-3">{st.student_name}</td>
                        <td className="px-4 py-3">{st.branch_name}</td>
                        <td className="px-4 py-3">{st.section_name}</td>
                        <td className="px-4 py-3">{st.pass_out_year}</td>
                        <td className="px-4 py-3 font-mono text-xs">{st.login_user_id}</td>
                        <td className="px-4 py-3 text-right space-x-2">
                          <Button size="sm" variant="outline" onClick={() => handleResetStudentPassword(st.id)}>
                            <KeyRound className="w-3.5 h-3.5" /> Reset PW
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              await apiRequest(`/students/${st.id}`, { method: 'DELETE' });
                              pushToast('success', 'Student archived');
                              void loadStudents(activeCollege.id);
                            }}
                          >
                            <Archive className="w-3.5 h-3.5 text-rose-600" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>

        {/* Manual Student Modal */}
        <Modal open={manualOpen} onClose={() => setManualOpen(false)} title="Create Student Login">
          <form onSubmit={handleCreateStudent} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Roll Number</label>
              <input required value={studentForm.rollNumber} onChange={(e) => setStudentForm({ ...studentForm, rollNumber: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Student Name</label>
              <input required value={studentForm.studentName} onChange={(e) => setStudentForm({ ...studentForm, studentName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Branch</label>
              <input required value={studentForm.branch} onChange={(e) => setStudentForm({ ...studentForm, branch: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Section</label>
              <input required value={studentForm.section} onChange={(e) => setStudentForm({ ...studentForm, section: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Pass-out Year</label>
              <input type="number" required value={studentForm.passOutYear} onChange={(e) => setStudentForm({ ...studentForm, passOutYear: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">User ID</label>
              <input required value={studentForm.userId} onChange={(e) => setStudentForm({ ...studentForm, userId: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Password (hashed via Supabase Auth)</label>
              <input type="password" minLength={6} required value={studentForm.password} onChange={(e) => setStudentForm({ ...studentForm, password: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setManualOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saving}>Create Student</Button>
            </div>
          </form>
        </Modal>

        {/* Bulk Excel Import Modal */}
        <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Student Excel Upload" maxWidth="max-w-4xl">
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <FileUploadButton
                accept=".xlsx,.xls,.csv"
                buttonLabel="Choose Excel File"
                helperText="Supported: .xlsx, .xls, .csv"
                fileNames={bulkFileName ? [bulkFileName] : []}
                onFilesSelected={(list) => {
                  const f = list[0];
                  if (f) void handleExcelPreview(f);
                }}
                className="flex-1"
              />
              <Button size="sm" variant="outline" onClick={() => downloadProtectedFile('/students/template', 'student_template.xlsx')}>
                <Download className="w-4 h-4" /> Download Template
              </Button>
            </div>

            {previewRows.length > 0 && (
              <>
                <div className="flex items-center justify-between text-sm">
                  <span>
                    Total: <strong>{previewRows.length}</strong> • Valid:{' '}
                    <strong className="text-emerald-700">{previewRows.filter((r) => r.valid).length}</strong> • Invalid:{' '}
                    <strong className="text-rose-700">{previewRows.filter((r) => !r.valid).length}</strong>
                  </span>
                  <Button loading={saving} onClick={handleCommitImport}>
                    Import Valid Records
                  </Button>
                </div>

                <div className="max-h-72 overflow-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 sticky top-0 border-b">
                      <tr>
                        <th className="p-2">Row</th>
                        <th className="p-2">Roll No</th>
                        <th className="p-2">Name</th>
                        <th className="p-2">Branch/Sec/Yr</th>
                        <th className="p-2">User ID</th>
                        <th className="p-2">Validation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {previewRows.map((r, i) => (
                        <tr key={i} className={r.valid ? 'bg-white' : 'bg-rose-50/70'}>
                          <td className="p-2">{r.rowNumber}</td>
                          <td className="p-2">
                            <input
                              value={r.rollNumber}
                              onChange={(e) => {
                                const next = [...previewRows];
                                next[i] = { ...r, rollNumber: e.target.value, valid: Boolean(e.target.value && r.studentName && r.userId) };
                                setPreviewRows(next);
                              }}
                              className="border rounded px-1.5 py-0.5 w-24"
                            />
                          </td>
                          <td className="p-2">{r.studentName}</td>
                          <td className="p-2">{r.branch} / {r.section} / {r.passOutYear}</td>
                          <td className="p-2">{r.userId}</td>
                          <td className="p-2">
                            {r.valid ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Valid
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-700">
                                <AlertCircle className="w-3.5 h-3.5" /> {r.errors.join(', ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {importResult && (
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-sm">
                <span>
                  Import Complete: <strong>{importResult.importedRows}</strong> succeeded,{' '}
                  <strong>{importResult.failedRows}</strong> failed.
                </span>
                {importResult.failedRows > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadProtectedFile(`/students/imports/${importResult.jobId}/failed-report`, 'failed_rows.xlsx')}
                  >
                    Download Failed Report
                  </Button>
                )}
              </div>
            )}
          </div>
        </Modal>

        {/* One-time Reset Credential Modal */}
        <Modal open={Boolean(credentialPopup)} onClose={() => setCredentialPopup(null)} title="One-Time Credential Reset">
          {credentialPopup && (
            <div className="space-y-3 text-sm">
              <p>Student: <strong>{credentialPopup.studentName}</strong> ({credentialPopup.loginUserId})</p>
              <div className="p-3 rounded-xl bg-slate-100 font-mono text-base select-all">
                {credentialPopup.oneTimeTemporaryPassword}
              </div>
              <p className="text-xs text-amber-700">
                Share this one-time password securely. It is not stored in plaintext and cannot be viewed again once closed.
              </p>
            </div>
          )}
        </Modal>
      </PortalLayout>
    );
  }

  return (
    <PortalLayout portalTitle="Colleges & Student Management" navItems={adminNav}>
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <div>
            <h2 className="text-lg font-bold text-[#0F1E3D]">Colleges</h2>
            <p className="text-xs text-slate-500">Create college cards and manage students college-wise</p>
          </div>
          <Button
            onClick={() => {
              setEditingCollege(null);
              setCollegeForm({ name: '', address: '', course: '', contactDetails: '', logoUrl: '' });
              setCollegeModalOpen(true);
            }}
          >
            <Plus className="w-4 h-4" /> Add College
          </Button>
        </div>

        {loading ? (
          <PageLoader />
        ) : colleges.length === 0 ? (
          <EmptyState
            icon={<School className="w-6 h-6" />}
            title="No Colleges Added"
            description="Add your first college card to enroll students manually or via Excel."
            action={<Button onClick={() => setCollegeModalOpen(true)}><Plus className="w-4 h-4" /> Add College</Button>}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-5 min-w-0">
            {colleges.map((c) => (
              <NotchedCard
                key={c.id}
                tone="light"
                cornerIcon={<ArrowUpRight className="w-5 h-5" />}
                onCornerClick={() => setActiveCollege(c)}
                cornerTitle={`Open ${c.name}`}
                surfaceClassName="gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <CardChip />
                    <Badge tone="navy">{c.totalStudents} Students</Badge>
                  </div>
                  <h3 className="font-bold text-[#0F1E3D] text-base break-words">{c.name}</h3>
                  <p className="text-xs text-violet-700 font-semibold mt-0.5 break-words">{c.course}</p>
                  <p className="text-xs text-slate-500 mt-1 break-words">{c.address}</p>

                  <div className="grid grid-cols-3 gap-2 mt-4 p-3 rounded-xl bg-white/80 border border-indigo-100/80 text-center text-xs">
                    <div>
                      <p className="text-slate-400">Branches</p>
                      <p className="font-bold text-[#0F1E3D]">{c.totalBranches}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Sections</p>
                      <p className="font-bold text-[#0F1E3D]">{c.totalSections}</p>
                    </div>
                    <div>
                      <p className="text-slate-400">Staff</p>
                      <p className="font-bold text-[#0F1E3D]">{c.totalStaff}</p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2.5 pr-14 border-t border-indigo-100">
                  <Button size="sm" onClick={() => setActiveCollege(c)}>Open College</Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEditingCollege(c);
                      setCollegeForm({
                        name: c.name,
                        address: c.address,
                        course: c.course,
                        contactDetails: c.contact_details || '',
                        logoUrl: c.logo_url || '',
                      });
                      setCollegeModalOpen(true);
                    }}
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setArchiveCollegeTarget(c)}>
                    <Archive className="w-3.5 h-3.5 text-rose-600" />
                  </Button>
                </div>
              </NotchedCard>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={collegeModalOpen}
        onClose={() => setCollegeModalOpen(false)}
        title={editingCollege ? 'Edit College' : 'Add College'}
      >
        <form onSubmit={handleSaveCollege} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">College Name</label>
            <input required value={collegeForm.name} onChange={(e) => setCollegeForm({ ...collegeForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Course / Degree</label>
            <input required value={collegeForm.course} onChange={(e) => setCollegeForm({ ...collegeForm, course: e.target.value })} placeholder="B.Tech / MBA / B.Sc" className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">College Address</label>
            <input required value={collegeForm.address} onChange={(e) => setCollegeForm({ ...collegeForm, address: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Contact Details (Optional)</label>
            <input value={collegeForm.contactDetails} onChange={(e) => setCollegeForm({ ...collegeForm, contactDetails: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCollegeModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save College</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveCollegeTarget)}
        title="Archive College"
        message={`Archive ${archiveCollegeTarget?.name}?`}
        loading={saving}
        onCancel={() => setArchiveCollegeTarget(null)}
        onConfirm={async () => {
          if (!archiveCollegeTarget) return;
          setSaving(true);
          await apiRequest(`/colleges/${archiveCollegeTarget.id}`, { method: 'DELETE' });
          setArchiveCollegeTarget(null);
          setSaving(false);
          pushToast('success', 'College archived');
          void loadColleges();
        }}
      />
    </PortalLayout>
  );
}
