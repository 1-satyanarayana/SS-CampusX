import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './hooks/useAuth';
import { ToastProvider } from './hooks/useToast';
import { ProtectedRoute } from './routes/ProtectedRoute';
import { PageLoader } from './components/ui/Primitives';

const LoginPage = lazy(() => import('./portals/auth/LoginPage'));
const SetPasswordPage = lazy(() => import('./portals/auth/SetPasswordPage'));

const SuperHostDashboard = lazy(() => import('./portals/superhost/SuperHostDashboard'));
const AdminsManagement = lazy(() => import('./portals/superhost/AdminsManagement'));
const SuperHostPayments = lazy(() => import('./portals/superhost/SuperHostPayments'));
const ServerLoadBalancerControl = lazy(() => import('./portals/superhost/ServerLoadBalancerControl'));

const AdminDashboard = lazy(() => import('./portals/admin/AdminDashboard'));
const CollegesPage = lazy(() => import('./portals/admin/CollegesPage'));
const MaterialsPage = lazy(() => import('./portals/admin/MaterialsPage'));
const GeneralExamsPage = lazy(() => import('./portals/admin/GeneralExamsPage'));
const TechnicalExamsPage = lazy(() => import('./portals/admin/TechnicalExamsPage'));
const ResultsPage = lazy(() => import('./portals/admin/ResultsPage'));
const ResultUploadsPage = lazy(() => import('./portals/admin/ResultUploadsPage'));
const StaffManagementPage = lazy(() => import('./portals/admin/StaffManagementPage'));
const AdminSettingsPage = lazy(() => import('./portals/admin/AdminSettingsPage'));

const StaffPortal = lazy(() => import('./portals/staff/StaffPortal'));

const StudentDashboard = lazy(() => import('./portals/student/StudentDashboard'));
const StudentMaterialsPage = lazy(() => import('./portals/student/StudentMaterialsPage'));
const StudentExamsPage = lazy(() => import('./portals/student/StudentExamsPage'));
const StudentExamRunner = lazy(() => import('./portals/student/StudentExamRunner'));
const StudentResultsPage = lazy(() => import('./portals/student/StudentResultsPage'));

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/auth/set-password" element={<SetPasswordPage />} />

              {/* Super Host Portal */}
              <Route path="/superhost" element={<ProtectedRoute allowedRoles={['super_host']}><SuperHostDashboard /></ProtectedRoute>} />
              <Route path="/superhost/admins" element={<ProtectedRoute allowedRoles={['super_host']}><AdminsManagement /></ProtectedRoute>} />
              <Route path="/superhost/payments" element={<ProtectedRoute allowedRoles={['super_host']}><SuperHostPayments /></ProtectedRoute>} />
              <Route path="/superhost/infrastructure" element={<ProtectedRoute allowedRoles={['super_host']}><ServerLoadBalancerControl /></ProtectedRoute>} />

              {/* Admin Portal */}
              <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><AdminDashboard /></ProtectedRoute>} />
              <Route path="/admin/colleges" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><CollegesPage /></ProtectedRoute>} />
              <Route path="/admin/materials" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><MaterialsPage /></ProtectedRoute>} />
              <Route path="/admin/general-exams" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><GeneralExamsPage /></ProtectedRoute>} />
              <Route path="/admin/technical-exams" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><TechnicalExamsPage /></ProtectedRoute>} />
              <Route path="/admin/results" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><ResultsPage /></ProtectedRoute>} />
              <Route path="/admin/result-uploads" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><ResultUploadsPage /></ProtectedRoute>} />
              <Route path="/admin/staff" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><StaffManagementPage /></ProtectedRoute>} />
              <Route path="/admin/settings" element={<ProtectedRoute allowedRoles={['admin', 'super_host']}><AdminSettingsPage /></ProtectedRoute>} />

              {/* Staff Portal */}
              <Route path="/staff/*" element={<ProtectedRoute allowedRoles={['staff']}><StaffPortal /></ProtectedRoute>} />

              {/* Student Portal */}
              <Route path="/student" element={<ProtectedRoute allowedRoles={['student']}><StudentDashboard /></ProtectedRoute>} />
              <Route path="/student/materials" element={<ProtectedRoute allowedRoles={['student']}><StudentMaterialsPage /></ProtectedRoute>} />
              <Route path="/student/exams" element={<ProtectedRoute allowedRoles={['student']}><StudentExamsPage /></ProtectedRoute>} />
              <Route path="/student/exam-runner/:assessmentId" element={<ProtectedRoute allowedRoles={['student']}><StudentExamRunner /></ProtectedRoute>} />
              <Route path="/student/results" element={<ProtectedRoute allowedRoles={['student']}><StudentResultsPage /></ProtectedRoute>} />

              <Route path="*" element={<Navigate to="/login" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
