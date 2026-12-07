import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Plus, Upload, Download, Trash2, School, FolderPlus } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { adminNav } from './AdminDashboard';
import { Badge, Button, CardChip, EmptyState, FileUploadButton, Modal, NotchedCard, PageLoader } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';
import type { CollegeCard } from '../../types';

interface SubjectItem {
  id: string;
  name: string;
  subSubjects: Array<{ id: string; name: string }>;
}

interface MaterialItem {
  id: string;
  title: string;
  description?: string;
  upload_date: string;
  primary_file_name?: string;
  subjects?: { id: string; name: string };
  sub_subjects?: { id: string; name: string } | null;
  material_assignments?: Array<{
    college_id: string;
    branch_names: string[];
    section_names: string[];
    pass_out_years: number[];
    colleges?: { id: string; name: string };
  }>;
}

export default function MaterialsPage() {
  const { pushToast } = useToast();
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [colleges, setColleges] = useState<CollegeCard[]>([]);
  const [loading, setLoading] = useState(true);

  const [subjectModal, setSubjectModal] = useState(false);
  const [subjectName, setSubjectName] = useState('');
  const [parentSubjectId, setParentSubjectId] = useState('');
  const [subSubjectName, setSubSubjectName] = useState('');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [matForm, setMatForm] = useState({ subjectId: '', subSubjectId: '', title: '', description: '', uploadDate: new Date().toISOString().slice(0, 10) });
  const [files, setFiles] = useState<FileList | null>(null);
  const [saving, setSaving] = useState(false);

  // College-wise assignment modal
  const [assignCollege, setAssignCollege] = useState<CollegeCard | null>(null);
  const [assignMaterialId, setAssignMaterialId] = useState('');
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [selectedSections, setSelectedSections] = useState<string[]>([]);
  const [selectedYears, setSelectedYears] = useState<number[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [subRes, matRes, colRes] = await Promise.all([
        apiRequest<{ subjects: SubjectItem[] }>('/materials/subjects'),
        apiRequest<{ materials: MaterialItem[] }>('/materials'),
        apiRequest<{ colleges: CollegeCard[] }>('/colleges'),
      ]);
      setSubjects(subRes.subjects);
      setMaterials(matRes.materials);
      setColleges(colRes.colleges);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (parentSubjectId && subSubjectName) {
        await apiRequest(`/materials/subjects/${parentSubjectId}/sub-subjects`, {
          method: 'POST',
          body: JSON.stringify({ name: subSubjectName }),
        });
      } else {
        await apiRequest('/materials/subjects', {
          method: 'POST',
          body: JSON.stringify({ name: subjectName }),
        });
      }
      pushToast('success', 'Subject hierarchy updated');
      setSubjectModal(false);
      setSubjectName('');
      setSubSubjectName('');
      await loadAll();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleUploadMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('subjectId', matForm.subjectId);
      if (matForm.subSubjectId) fd.append('subSubjectId', matForm.subSubjectId);
      fd.append('title', matForm.title);
      fd.append('description', matForm.description);
      fd.append('uploadDate', matForm.uploadDate);
      if (files) {
        Array.from(files).forEach((f) => fd.append('files', f));
      }
      await apiRequest('/materials', { method: 'POST', body: fd });
      pushToast('success', 'Material uploaded securely to private Supabase Storage');
      setUploadOpen(false);
      setFiles(null);
      await loadAll();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async (materialId: string) => {
    try {
      const res = await apiRequest<{ signedUrl: string }>(`/materials/${materialId}/download-url`);
      window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  const handleAssignToCollege = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignCollege || !assignMaterialId) return;
    setSaving(true);
    try {
      await apiRequest(`/materials/${assignMaterialId}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          collegeId: assignCollege.id,
          branchNames: selectedBranches,
          sectionNames: selectedSections,
          passOutYears: selectedYears,
        }),
      });
      pushToast('success', `Material assigned to ${assignCollege.name}`);
      setAssignCollege(null);
      await loadAll();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const activeSubject = subjects.find((s) => s.id === matForm.subjectId);

  return (
    <PortalLayout portalTitle="Study Materials & Subject Library" navItems={adminNav}>
      <div className="space-y-6">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div className="flex flex-wrap gap-2">
            {subjects.map((s) => (
              <Badge key={s.id} tone="purple">
                {s.name} ({s.subSubjects.length})
              </Badge>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setSubjectModal(true)}>
              <FolderPlus className="w-4 h-4" /> Manage Subjects
            </Button>
            <Button onClick={() => setUploadOpen(true)}>
              <Plus className="w-4 h-4" /> Upload Material
            </Button>
          </div>
        </div>

        {loading ? (
          <PageLoader />
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6 min-w-0">
            {/* Materials List (2x2 Grid) */}
            <div className="space-y-4 min-w-0">
              <h3 className="font-bold text-[#0F1E3D]">Uploaded Materials ({materials.length})</h3>
              {materials.length === 0 ? (
                <EmptyState
                  icon={<BookOpen className="w-6 h-6" />}
                  title="No Materials Uploaded"
                  description="Create subjects and upload PDFs, images, or study documents."
                />
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-5 min-w-0">
                  {materials.map((m) => (
                    <NotchedCard
                      key={m.id}
                      tone="light"
                      cornerIcon={<Download className="w-4 h-4" />}
                      onCornerClick={() => handleDownload(m.id)}
                      cornerTitle={`Download ${m.title}`}
                      surfaceClassName="gap-3 sm:gap-4"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <CardChip className="w-6 h-4 sm:w-8 sm:h-5" />
                          <span className="text-[11px] text-slate-400 truncate">{m.upload_date}</span>
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap mb-1.5">
                          <Badge tone="navy">{m.subjects?.name || 'Subject'}</Badge>
                          {m.sub_subjects && <Badge tone="purple">{m.sub_subjects.name}</Badge>}
                        </div>
                        <h4 className="font-bold text-[#0F1E3D] text-sm sm:text-base break-words">{m.title}</h4>
                        {m.description && <p className="text-xs text-slate-500 mt-0.5 break-words">{m.description}</p>}
                        <p className="text-[11px] text-slate-400 mt-1.5 break-words">
                          File: {m.primary_file_name || 'No file'} • Colleges: {m.material_assignments?.length ?? 0}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 pr-12 sm:pr-14 border-t border-indigo-100">
                        <Button size="sm" variant="outline" onClick={() => handleDownload(m.id)}>
                          <Download className="w-3.5 h-3.5" /> Download
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={async () => {
                            await apiRequest(`/materials/${m.id}`, { method: 'DELETE' });
                            pushToast('success', 'Material removed');
                            void loadAll();
                          }}
                        >
                          <Trash2 className="w-4 h-4 text-rose-600" />
                        </Button>
                      </div>
                    </NotchedCard>
                  ))}
                </div>
              )}
            </div>

            {/* College Cards for Material Assignment (2x2 Grid) */}
            <div className="space-y-4 min-w-0">
              <h3 className="font-bold text-[#0F1E3D]">College-Wise Assignment</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 min-w-0">
                {colleges.map((c) => (
                  <NotchedCard
                    key={c.id}
                    tone="light"
                    cornerIcon={<Plus className="w-5 h-5" />}
                    cornerDisabled={materials.length === 0}
                    cornerTitle={`Assign Material to ${c.name}`}
                    onCornerClick={() => {
                      setAssignCollege(c);
                      setAssignMaterialId(materials[0]?.id || '');
                      setSelectedBranches([]);
                      setSelectedSections([]);
                      setSelectedYears([]);
                    }}
                    surfaceClassName="p-3.5 sm:p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <CardChip className="w-6 h-4 sm:w-8 sm:h-5" />
                      <Badge>{c.totalStudents} students</Badge>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <School className="w-4 h-4 text-indigo-700 shrink-0" />
                      <div className="min-w-0">
                        <h4 className="font-semibold text-sm text-[#0F1E3D] truncate">{c.name}</h4>
                        <p className="text-xs text-slate-500 truncate">{c.course}</p>
                      </div>
                    </div>
                    <div className="pt-1 pr-12 sm:pr-14">
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        disabled={materials.length === 0}
                        onClick={() => {
                          setAssignCollege(c);
                          setAssignMaterialId(materials[0]?.id || '');
                          setSelectedBranches([]);
                          setSelectedSections([]);
                          setSelectedYears([]);
                        }}
                      >
                        Assign Material
                      </Button>
                    </div>
                  </NotchedCard>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Subject Modal */}
      <Modal open={subjectModal} onClose={() => setSubjectModal(false)} title="Create Subject or Sub-Subject">
        <form onSubmit={handleCreateSubject} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Add New Top-Level Subject</label>
            <input
              value={subjectName}
              onChange={(e) => { setSubjectName(e.target.value); setParentSubjectId(''); }}
              placeholder="e.g., Mathematics, Computer Science"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div className="border-t pt-3">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Or Add Sub-Subject Under Existing Subject</label>
            <select
              value={parentSubjectId}
              onChange={(e) => setParentSubjectId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm mb-2"
            >
              <option value="">Select parent subject...</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            {parentSubjectId && (
              <input
                value={subSubjectName}
                onChange={(e) => setSubSubjectName(e.target.value)}
                placeholder="e.g., Probability, Data Structures"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            )}
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setSubjectModal(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      {/* Upload Material Modal */}
      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Study Material">
        <form onSubmit={handleUploadMaterial} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Subject</label>
              <select
                required
                value={matForm.subjectId}
                onChange={(e) => setMatForm({ ...matForm, subjectId: e.target.value, subSubjectId: '' })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="">Select subject...</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sub-Subject (Optional)</label>
              <select
                value={matForm.subSubjectId}
                onChange={(e) => setMatForm({ ...matForm, subSubjectId: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="">None</option>
                {(activeSubject?.subSubjects ?? []).map((sub) => (
                  <option key={sub.id} value={sub.id}>{sub.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Material Title</label>
            <input required value={matForm.title} onChange={(e) => setMatForm({ ...matForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
            <textarea value={matForm.description} onChange={(e) => setMatForm({ ...matForm, description: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" rows={2} />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Upload PDF / Images / Documents (Multiple)</label>
            <FileUploadButton
              accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.ppt,.pptx"
              multiple
              buttonLabel="Choose Files"
              helperText="Supported: PDF, Images, Word, PowerPoint"
              onFilesSelected={(list) => setFiles(list)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setUploadOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}><Upload className="w-4 h-4" /> Upload</Button>
          </div>
        </form>
      </Modal>

      {/* College Assignment Modal */}
      <Modal
        open={Boolean(assignCollege)}
        onClose={() => setAssignCollege(null)}
        title={`Assign Material to ${assignCollege?.name}`}
      >
        {assignCollege && (
          <form onSubmit={handleAssignToCollege} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Select Material</label>
              <select
                required
                value={assignMaterialId}
                onChange={(e) => setAssignMaterialId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>{m.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Filter Branches (leave empty for all)
              </label>
              <div className="flex flex-wrap gap-2">
                {assignCollege.branches.map((b) => (
                  <label key={b} className="inline-flex items-center gap-1.5 text-xs bg-slate-100 px-2.5 py-1 rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedBranches.includes(b)}
                      onChange={(e) =>
                        setSelectedBranches(
                          e.target.checked ? [...selectedBranches, b] : selectedBranches.filter((x) => x !== b)
                        )
                      }
                    />
                    {b}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Filter Sections (leave empty for all)
              </label>
              <div className="flex flex-wrap gap-2">
                {assignCollege.sections.map((s) => (
                  <label key={s} className="inline-flex items-center gap-1.5 text-xs bg-slate-100 px-2.5 py-1 rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedSections.includes(s)}
                      onChange={(e) =>
                        setSelectedSections(
                          e.target.checked ? [...selectedSections, s] : selectedSections.filter((x) => x !== s)
                        )
                      }
                    />
                    {s}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Filter Pass-out Years (leave empty for all)
              </label>
              <div className="flex flex-wrap gap-2">
                {assignCollege.passOutYears.map((y) => (
                  <label key={y} className="inline-flex items-center gap-1.5 text-xs bg-slate-100 px-2.5 py-1 rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedYears.includes(y)}
                      onChange={(e) =>
                        setSelectedYears(
                          e.target.checked ? [...selectedYears, y] : selectedYears.filter((x) => x !== y)
                        )
                      }
                    />
                    {y}
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setAssignCollege(null)}>Cancel</Button>
              <Button type="submit" loading={saving}>Assign Material</Button>
            </div>
          </form>
        )}
      </Modal>
    </PortalLayout>
  );
}
