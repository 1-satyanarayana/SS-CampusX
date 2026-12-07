import React, { useEffect, useState } from 'react';
import { BookOpen, Download, Eye, Calendar } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { studentNav } from './StudentDashboard';
import { Badge, Button, CardChip, EmptyState, Modal, NotchedCard, PageLoader } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';

interface StudentMaterial {
  id: string;
  title: string;
  description?: string;
  upload_date: string;
  primary_file_name?: string;
  primary_file_mime?: string;
  subjects?: { name: string };
  sub_subjects?: { name: string } | null;
}

export default function StudentMaterialsPage() {
  const { pushToast } = useToast();
  const [materials, setMaterials] = useState<StudentMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSubject, setSelectedSubject] = useState('All');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ materials: StudentMaterial[] }>('/materials')
      .then((res) => setMaterials(res.materials))
      .catch((err) => pushToast('error', (err as Error).message))
      .finally(() => setLoading(false));
  }, [pushToast]);

  const subjects = ['All', ...Array.from(new Set(materials.map((m) => m.subjects?.name || 'General')))];
  const filtered = selectedSubject === 'All' ? materials : materials.filter((m) => (m.subjects?.name || 'General') === selectedSubject);

  const openMaterial = async (materialId: string, preview: boolean) => {
    try {
      const res = await apiRequest<{ signedUrl: string }>(`/materials/${materialId}/download-url`);
      if (preview) {
        setPreviewUrl(res.signedUrl);
      } else {
        window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  return (
    <PortalLayout portalTitle="Study Materials Library" navItems={studentNav}>
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          {subjects.map((sub) => (
            <button
              key={sub}
              onClick={() => setSelectedSubject(sub)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                selectedSubject === sub
                  ? 'bg-violet-700 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {sub}
            </button>
          ))}
        </div>

        {loading ? (
          <PageLoader />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="w-6 h-6" />}
            title="No Assigned Study Materials"
            description="Materials assigned to your college, branch, section, and batch will appear here."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 min-w-0">
            {filtered.map((m) => (
              <NotchedCard
                key={m.id}
                tone="light"
                cornerIcon={<Download className="w-4 h-4" />}
                onCornerClick={() => openMaterial(m.id, false)}
                cornerTitle={`Download ${m.title}`}
                surfaceClassName="gap-4"
              >
                <div>
                  <div className="flex items-center gap-2 flex-wrap mb-2">
                    <CardChip />
                    <Badge tone="navy">{m.subjects?.name || 'Subject'}</Badge>
                    {m.sub_subjects && <Badge tone="purple">{m.sub_subjects.name}</Badge>}
                  </div>
                  <h3 className="font-bold text-[#0F1E3D] break-words">{m.title}</h3>
                  {m.description && <p className="text-xs text-slate-500 mt-1 break-words">{m.description}</p>}
                  <p className="text-[11px] text-slate-400 mt-2 inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" /> Uploaded: {m.upload_date}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-2.5 pr-14 border-t border-indigo-100">
                  {m.primary_file_mime === 'application/pdf' && (
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => openMaterial(m.id, true)}>
                      <Eye className="w-3.5 h-3.5" /> PDF Preview
                    </Button>
                  )}
                  <Button size="sm" className="flex-1" onClick={() => openMaterial(m.id, false)}>
                    <Download className="w-3.5 h-3.5" /> Download
                  </Button>
                </div>
              </NotchedCard>
            ))}
          </div>
        )}
      </div>

      <Modal open={Boolean(previewUrl)} onClose={() => setPreviewUrl(null)} title="PDF Material Preview" maxWidth="max-w-5xl">
        {previewUrl && (
          <iframe src={previewUrl} title="PDF Preview" className="w-full h-[70vh] rounded-xl border" />
        )}
      </Modal>
    </PortalLayout>
  );
}
