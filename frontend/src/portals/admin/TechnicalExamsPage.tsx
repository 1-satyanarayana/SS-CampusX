import React from 'react';
import { PortalLayout } from '../../layouts/PortalLayout';
import { adminNav } from './AdminDashboard';
import { ExamBuilderShared } from '../../components/ExamBuilderShared';

export default function TechnicalExamsPage() {
  return (
    <PortalLayout portalTitle="Technical Examination Builder" navItems={adminNav}>
      <ExamBuilderShared kind="technical" />
    </PortalLayout>
  );
}
