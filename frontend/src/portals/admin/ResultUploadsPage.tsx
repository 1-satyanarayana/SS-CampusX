import React, { useCallback, useEffect, useState } from 'react';
import { UploadCloud, Download, Trash2, Eye } from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { adminNav } from './AdminDashboard';
import { Badge, Button, Card, EmptyState, FileUploadButton, Modal, PageLoader } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';
import type { CollegeCard } from '../../types';

export default function ResultUploadsPage() {
  const { pushToast } = useToast();
  const [colleges, setColleges] = useState<CollegeCard[]>([]);
  const [batches, setBatches] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  const [uploadModal, setUploadModal] = useState<CollegeCard | null>(null);
  const [subjectName, setSubjectName] = useState('');
  const [examDate, setExamDate] = useState(new Date().toISOString().slice(0, 10));
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  const [viewRows, setViewRows] = useState<Array<Record<string, unknown>> | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [colRes, batchRes] = await Promise.all([
        apiRequest<{ colleges: CollegeCard[] }>('/colleges'),
        apiRequest<{ batches: Array<Record<string, unknown>> }>('/results/uploads'),
      ]);
      setColleges(colRes.colleges);
      setBatches(batchRes.batches);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadModal || !file) return;
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('subjectName', subjectName);
      fd.append('examDate', examDate);
      const res = await apiRequest<{ importedCount: number; errors: Array<{ error: string }> }>(
        `/results/uploads/college/${uploadModal.id}`,
        { method: 'POST', body: fd }
      );
      pushToast('success', `Uploaded ${res.importedCount} student results (${res.errors.length} skipped/errors).`);
      setUploadModal(null);
      setFile(null);
      await loadAll();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PortalLayout portalTitle="Student Result Excel Upload" navItems={adminNav}>
      {loading ? (
        <PageLoader />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 min-w-0">
            {colleges.map((c) => (
              <Card key={c.id} className="p-4 flex flex-col justify-between gap-3">
                <div>
                  <h3 className="font-bold text-[#0F1E3D]">{c.name}</h3>
                  <p className="text-xs text-slate-500">{c.course} • {c.totalStudents} students</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadProtectedFile(`/results/uploads/template?collegeId=${c.id}`, `${c.name}_results_template.xlsx`)}
                  >
                    <Download className="w-3.5 h-3.5" /> Excel Template
                  </Button>
                  <Button size="sm" onClick={() => setUploadModal(c)}>
                    <UploadCloud className="w-4 h-4" /> Upload Result Excel
                  </Button>
                </div>
              </Card>
            ))}
          </div>

          <h3 className="font-bold text-[#0F1E3D]">Uploaded Result Cards ({batches.length})</h3>
          {batches.length === 0 ? (
            <EmptyState
              icon={<UploadCloud className="w-6 h-6" />}
              title="No Result Sheets Uploaded Yet"
              description="Upload an Excel sheet with Roll Number, Name, Branch, Section, Total Marks, Student Marks, and Percentage."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 min-w-0">
              {batches.map((b) => {
                const col = b.colleges as { name?: string } | undefined;
                return (
                  <Card key={String(b.id)} className="p-4 space-y-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <h4 className="font-bold text-[#0F1E3D]">{String(b.subject_name)}</h4>
                        <p className="text-xs text-slate-500">{col?.name} • Exam: {String(b.exam_date)}</p>
                      </div>
                      <Badge tone="purple">{String(b.student_count)} Students</Badge>
                    </div>
                    <p className="text-xs text-slate-500">
                      Total Marks: <strong>{String(b.total_marks)}</strong> • Uploaded: {String(b.upload_date)}
                    </p>
                    <div className="flex gap-2 pt-2 border-t border-slate-100">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          const res = await apiRequest<{ rows: Array<Record<string, unknown>> }>(`/results/uploads/${String(b.id)}`);
                          setViewRows(res.rows);
                        }}
                      >
                        <Eye className="w-3.5 h-3.5" /> View
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => downloadProtectedFile(`/results/uploads/${String(b.id)}/export`, `${String(b.subject_name)}_results.xlsx`)}
                      >
                        <Download className="w-3.5 h-3.5" /> Excel
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await apiRequest(`/results/uploads/${String(b.id)}`, { method: 'DELETE' });
                          pushToast('success', 'Result card archived');
                          void loadAll();
                        }}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      <Modal open={Boolean(uploadModal)} onClose={() => setUploadModal(null)} title={`Upload Results - ${uploadModal?.name}`}>
        <form onSubmit={handleUpload} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              Required Excel columns: Roll Number, Name, Branch, Section, Total Marks, Student Marks, Percentage
            </p>
            {uploadModal && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => downloadProtectedFile(`/results/uploads/template?collegeId=${uploadModal.id}`, `${uploadModal.name}_results_template.xlsx`)}
              >
                <Download className="w-3.5 h-3.5" /> Download Template
              </Button>
            )}
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Subject Name</label>
            <input required value={subjectName} onChange={(e) => setSubjectName(e.target.value)} className="w-full px-3 py-2 rounded-xl border text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Exam Date</label>
            <input type="date" required value={examDate} onChange={(e) => setExamDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Result Excel File</label>
            <FileUploadButton
              accept=".xlsx,.xls,.csv"
              required
              buttonLabel="Choose Excel File"
              helperText="Supported: .xlsx, .xls, .csv"
              fileNames={file ? [file.name] : []}
              onFilesSelected={(list) => setFile(list[0] || null)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setUploadModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Import Results</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(viewRows)} onClose={() => setViewRows(null)} title="Uploaded Result Records" maxWidth="max-w-3xl">
        {viewRows && (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b">
                <tr>
                  <th className="p-2">Roll No</th>
                  <th className="p-2">Name</th>
                  <th className="p-2">Branch / Sec</th>
                  <th className="p-2">Marks</th>
                  <th className="p-2">%</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {viewRows.map((r) => (
                  <tr key={String(r.id)}>
                    <td className="p-2 font-semibold">{String(r.roll_number)}</td>
                    <td className="p-2">{String(r.student_name)}</td>
                    <td className="p-2">{String(r.branch_name)} / {String(r.section_name)}</td>
                    <td className="p-2">{String(r.student_marks)} / {String(r.total_marks)}</td>
                    <td className="p-2">{String(r.percentage)}%</td>
                    <td className="p-2">{String(r.result_status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </PortalLayout>
  );
}
