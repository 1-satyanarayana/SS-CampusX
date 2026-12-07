import React from 'react';
import { PortalLayout } from '../../layouts/PortalLayout';
import { adminNav } from './AdminDashboard';
import { ExamBuilderShared } from '../../components/ExamBuilderShared';

export default function GeneralExamsPage() {
  return (
    <PortalLayout portalTitle="General Examination Builder" navItems={adminNav}>
      <ExamBuilderShared kind="general" />
    </PortalLayout>
  );
}
