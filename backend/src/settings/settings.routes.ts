import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import {
  requireAnyStaffPermissionOrAdmin,
  requireRole,
  resolveOrganizationId,
} from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthenticatedRequest } from '../types/index.js';

const logoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

export const settingsRouter = Router();
settingsRouter.use(authenticateJWT);

settingsRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();

    const [orgRes, settingsRes, leaderboardRes, announcementsRes] = await Promise.all([
      supabase.from('organizations').select('*').eq('id', orgId).single(),
      supabase.from('organization_settings').select('*').eq('organization_id', orgId).maybeSingle(),
      supabase.from('leaderboard_settings').select('*').eq('organization_id', orgId).maybeSingle(),
      supabase.from('announcements').select('*').eq('organization_id', orgId).eq('is_active', true).order('created_at', { ascending: false }).limit(20),
    ]);

    res.json({
      organization: orgRes.data,
      settings: settingsRes.data,
      leaderboardSettings: leaderboardRes.data,
      announcements: announcementsRes.data ?? [],
    });
  } catch (err) {
    next(err);
  }
});

settingsRouter.patch(
  '/',
  requireAnyStaffPermissionOrAdmin('manage_exam_settings', 'toggle_open_new_tab', 'toggle_auto_submit', 'configure_auto_submit_rules', 'manage_exam_tabs'),
  validateBody(
    z.object({
      companyName: z.string().min(2).max(200).optional(),
      companyAddress: z.string().max(400).optional(),
      contactPhone: z.string().max(30).optional(),
      portalSubText: z.string().max(150).optional(),
      academicYear: z.string().max(30).optional(),
      openExamInNewTab: z.boolean().optional(),
      enableTabSwitchMonitoring: z.boolean().optional(),
      maxTabSwitchWarnings: z.coerce.number().int().min(0).max(50).optional(),
      autoSubmitOnExpiry: z.boolean().optional(),
      autoSubmitOnTabLimit: z.boolean().optional(),
      examTabConfig: z.record(z.string(), z.unknown()).optional(),
      notificationSettings: z.record(z.string(), z.unknown()).optional(),
      securitySettings: z.record(z.string(), z.unknown()).optional(),
      examRules: z.record(z.string(), z.unknown()).optional(),
      isPublicLeaderboardEnabled: z.boolean().optional(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();

      if (req.user?.role === 'admin' && (req.body.companyName || req.body.companyAddress !== undefined || req.body.contactPhone !== undefined)) {
        const orgPatch: Record<string, unknown> = {};
        if (req.body.companyName) orgPatch.company_name = req.body.companyName.trim();
        if (req.body.companyAddress !== undefined) orgPatch.company_address = req.body.companyAddress;
        if (req.body.contactPhone !== undefined) orgPatch.contact_phone = req.body.contactPhone;
        await supabase.from('organizations').update(orgPatch).eq('id', orgId);
      }

      const settingsPatch: Record<string, unknown> = { updated_by: req.user!.id };
      if (typeof req.body.portalSubText === 'string') settingsPatch.portal_sub_text = req.body.portalSubText.trim();
      if (req.body.academicYear) settingsPatch.academic_year = req.body.academicYear;
      if (typeof req.body.openExamInNewTab === 'boolean') settingsPatch.open_exam_in_new_tab = req.body.openExamInNewTab;
      if (typeof req.body.enableTabSwitchMonitoring === 'boolean') settingsPatch.enable_tab_switch_monitoring = req.body.enableTabSwitchMonitoring;
      if (typeof req.body.maxTabSwitchWarnings === 'number') settingsPatch.max_tab_switch_warnings = req.body.maxTabSwitchWarnings;
      if (typeof req.body.autoSubmitOnExpiry === 'boolean') settingsPatch.auto_submit_on_expiry = req.body.autoSubmitOnExpiry;
      if (typeof req.body.autoSubmitOnTabLimit === 'boolean') settingsPatch.auto_submit_on_tab_limit = req.body.autoSubmitOnTabLimit;
      if (req.body.examTabConfig) settingsPatch.exam_tab_config = req.body.examTabConfig;
      if (req.body.notificationSettings) settingsPatch.notification_settings = req.body.notificationSettings;
      if (req.body.securitySettings) settingsPatch.security_settings = req.body.securitySettings;
      if (req.body.examRules) settingsPatch.exam_rules = req.body.examRules;

      await supabase
        .from('organization_settings')
        .upsert({ organization_id: orgId, ...settingsPatch }, { onConflict: 'organization_id' });

      if (typeof req.body.isPublicLeaderboardEnabled === 'boolean') {
        await supabase
          .from('leaderboard_settings')
          .upsert(
            {
              organization_id: orgId,
              is_public_leaderboard_enabled: req.body.isPublicLeaderboardEnabled,
              updated_by: req.user!.id,
            },
            { onConflict: 'organization_id' }
          );
      }

      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  }
);

settingsRouter.post(
  '/logo',
  requireAnyStaffPermissionOrAdmin('change_lms_logo'),
  logoUpload.single('logo'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.file) throw new AppError('Logo image file is required', 400);
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const ext = req.file.originalname.split('.').pop() || 'png';
      const path = `${orgId}/logo_${crypto.randomBytes(4).toString('hex')}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from('org-logos')
        .upload(path, req.file.buffer, { contentType: req.file.mimetype, upsert: true });
      if (uploadErr) throw new AppError(uploadErr.message, 400);

      const { data: pub } = supabase.storage.from('org-logos').getPublicUrl(path);
      await supabase.from('organizations').update({ company_logo_url: pub.publicUrl }).eq('id', orgId);

      res.json({ logoUrl: pub.publicUrl });
    } catch (err) {
      next(err);
    }
  }
);

settingsRouter.post(
  '/announcements',
  requireRole('admin', 'staff', 'super_host'),
  validateBody(
    z.object({
      title: z.string().min(2).max(160),
      message: z.string().min(2).max(500),
      announcementType: z.enum(['exam_available', 'exam_starting', 'result_published', 'material_uploaded', 'general']).default('general'),
      targetRoute: z.string().default('/student/exams'),
      collegeId: z.string().uuid().optional().nullable(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('announcements')
        .insert({
          organization_id: orgId,
          college_id: req.body.collegeId ?? null,
          title: req.body.title,
          message: req.body.message,
          announcement_type: req.body.announcementType,
          target_route: req.body.targetRoute,
          created_by: req.user!.id,
        })
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.status(201).json({ announcement: data });
    } catch (err) {
      next(err);
    }
  }
);
