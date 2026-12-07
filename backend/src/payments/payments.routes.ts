import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import { requireRole, resolveOrganizationId } from '../middleware/rbac.js';
import { withIdempotency } from '../middleware/idempotency.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import {
  getRazorpay,
  verifyRazorpayPaymentSignature,
  verifyRazorpayWebhookSignature,
} from '../config/razorpay.js';
import { env, isRazorpayConfigured } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordAuditLog } from '../utils/audit.js';
import type { AuthenticatedRequest } from '../types/index.js';

export const paymentsRouter = Router();

export function calculateUpgradeBreakdownPaise(
  additionalSlots: number,
  durationMonths: number,
  pricePerSlotMonthlyPaise = 1200,
  baseMonthlySubscriptionPaise = 0
): {
  slotCostPaise: number;
  subscriptionCostPaise: number;
  totalPaise: number;
} {
  const slotCostPaise = additionalSlots * pricePerSlotMonthlyPaise * durationMonths;
  let subscriptionCostPaise = baseMonthlySubscriptionPaise * durationMonths;
  if (additionalSlots === 0 && subscriptionCostPaise === 0) {
    subscriptionCostPaise = 49900 * durationMonths;
  }
  return {
    slotCostPaise,
    subscriptionCostPaise,
    totalPaise: slotCostPaise + subscriptionCostPaise,
  };
}

export function calculateUpgradeAmountPaise(
  additionalSlots: number,
  durationMonths: number,
  pricePerSlotMonthlyPaise = 1200,
  baseMonthlySubscriptionPaise = 0
): number {
  return calculateUpgradeBreakdownPaise(
    additionalSlots,
    durationMonths,
    pricePerSlotMonthlyPaise,
    baseMonthlySubscriptionPaise
  ).totalPaise;
}

// ===========================================================
// RAZORPAY WEBHOOK ENDPOINT (Unauthenticated, HMAC-verified)
// ===========================================================
paymentsRouter.post('/webhook', async (req: AuthenticatedRequest, res, next) => {
  try {
    const signature = String(req.headers['x-razorpay-signature'] ?? '');
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));

    if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
      res.status(401).json({ error: 'Invalid Razorpay webhook signature' });
      return;
    }

    const payload = req.body as {
      id?: string;
      event?: string;
      payload?: {
        payment?: { entity?: { id: string; order_id?: string; error_description?: string; amount_refunded?: number; amount?: number } };
        refund?: { entity?: { id: string; payment_id: string; amount: number } };
      };
    };

    const eventId =
      String(req.headers['x-razorpay-event-id'] ?? '') ||
      payload.id ||
      `${payload.event}_${payload.payload?.payment?.entity?.id ?? Date.now()}`;
    const eventType = payload.event ?? 'unknown';
    const paymentEntity = payload.payload?.payment?.entity;
    const supabase = getSupabaseAdmin();

    // Duplicate webhook protection via unique razorpay_event_id
    const { data: existingEvent } = await supabase
      .from('payment_webhook_events')
      .select('id, processed')
      .eq('razorpay_event_id', eventId)
      .maybeSingle();

    if (existingEvent) {
      res.json({ received: true, duplicate: true });
      return;
    }

    await supabase.from('payment_webhook_events').insert({
      razorpay_event_id: eventId,
      event_type: eventType,
      razorpay_order_id: paymentEntity?.order_id ?? null,
      razorpay_payment_id: paymentEntity?.id ?? null,
      signature_valid: true,
      payload: payload as unknown as Record<string, unknown>,
      processed: false,
    });

    try {
      if (eventType === 'payment.captured' && paymentEntity?.order_id) {
        const { data: orderRow } = await supabase
          .from('payment_orders')
          .select('id')
          .eq('razorpay_order_id', paymentEntity.order_id)
          .maybeSingle();

        if (orderRow) {
          await supabase.rpc('apply_verified_payment_upgrade', {
            p_order_id: orderRow.id,
            p_razorpay_payment_id: paymentEntity.id,
            p_razorpay_order_id: paymentEntity.order_id,
            p_razorpay_signature: null,
            p_verified_via_webhook: true,
          });
        }
      } else if (eventType === 'payment.failed' && paymentEntity?.order_id) {
        await supabase
          .from('payment_orders')
          .update({ status: 'failed' })
          .eq('razorpay_order_id', paymentEntity.order_id);
      } else if (eventType === 'refund.processed' && payload.payload?.refund?.entity) {
        const ref = payload.payload.refund.entity;
        await supabase
          .from('payments')
          .update({
            status: 'refunded',
            refund_status: 'full',
            refunded_amount_paise: ref.amount,
          })
          .eq('razorpay_payment_id', ref.payment_id);
      }

      await supabase
        .from('payment_webhook_events')
        .update({ processed: true, processed_at: new Date().toISOString() })
        .eq('razorpay_event_id', eventId);
    } catch (procErr) {
      await supabase
        .from('payment_webhook_events')
        .update({ error_message: (procErr as Error).message })
        .eq('razorpay_event_id', eventId);
      throw procErr;
    }

    res.json({ received: true });
  } catch (err) {
    next(err);
  }
});

// Authenticated payment routes
paymentsRouter.use(authenticateJWT);

async function getOrgPricingPaise(req: AuthenticatedRequest): Promise<{
  pricePerSlotMonthlyPaise: number;
  baseMonthlySubscriptionPaise: number;
}> {
  if (!req.user?.organizationId) {
    return { pricePerSlotMonthlyPaise: 1200, baseMonthlySubscriptionPaise: 0 };
  }
  const supabase = getSupabaseAdmin();
  const { data: org } = await supabase
    .from('organizations')
    .select('price_per_slot_monthly_paise, base_monthly_subscription_paise')
    .eq('id', req.user.organizationId)
    .maybeSingle();

  return {
    pricePerSlotMonthlyPaise: Number(org?.price_per_slot_monthly_paise ?? 1200),
    baseMonthlySubscriptionPaise: Number(org?.base_monthly_subscription_paise ?? 0),
  };
}

paymentsRouter.get('/config', requireRole('admin', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const pricing = await getOrgPricingPaise(req);
    res.json({
      configured: isRazorpayConfigured(),
      mode: env.RAZORPAY_MODE,
      keyId: isRazorpayConfigured() ? env.RAZORPAY_KEY_ID : null,
      pricing: {
        paisePerSlotPerMonth: pricing.pricePerSlotMonthlyPaise,
        inrPerSlotPerMonth: pricing.pricePerSlotMonthlyPaise / 100,
        baseMonthlySubscriptionPaise: pricing.baseMonthlySubscriptionPaise,
        baseMonthlySubscriptionInr: pricing.baseMonthlySubscriptionPaise / 100,
        currency: 'INR',
      },
    });
  } catch (err) {
    next(err);
  }
});

paymentsRouter.post(
  '/quote',
  requireRole('admin', 'super_host'),
  validateBody(
    z.object({
      additionalSlots: z.coerce.number().int().min(0).max(500000),
      durationMonths: z.coerce.number().int().min(1).max(120),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const pricing = await getOrgPricingPaise(req);
      const breakdown = calculateUpgradeBreakdownPaise(
        req.body.additionalSlots,
        req.body.durationMonths,
        pricing.pricePerSlotMonthlyPaise,
        pricing.baseMonthlySubscriptionPaise
      );
      res.json({
        additionalSlots: req.body.additionalSlots,
        durationMonths: req.body.durationMonths,
        perSlotMonthlyInr: pricing.pricePerSlotMonthlyPaise / 100,
        monthlySubscriptionInr: pricing.baseMonthlySubscriptionPaise / 100,
        slotCostInr: breakdown.slotCostPaise / 100,
        subscriptionCostInr: breakdown.subscriptionCostPaise / 100,
        amountPaise: breakdown.totalPaise,
        amountInr: breakdown.totalPaise / 100,
        currency: 'INR',
      });
    } catch (err) {
      next(err);
    }
  }
);

paymentsRouter.post(
  '/orders',
  requireRole('admin'),
  withIdempotency('create_razorpay_order'),
  validateBody(
    z.object({
      additionalSlots: z.coerce.number().int().min(0).max(500000),
      durationMonths: z.coerce.number().int().min(1).max(120),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const pricing = await getOrgPricingPaise(req);
      const amountPaise = calculateUpgradeAmountPaise(
        req.body.additionalSlots,
        req.body.durationMonths,
        pricing.pricePerSlotMonthlyPaise,
        pricing.baseMonthlySubscriptionPaise
      );
      if (amountPaise <= 0) throw new AppError('Calculated order amount must be positive', 400);

      const razorpay = getRazorpay();
      const receipt = `rcpt_${orgId.slice(0, 8)}_${Date.now()}`;
      const rzpOrder = await razorpay.orders.create({
        amount: amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          organizationId: orgId,
          adminUserId: req.user!.id,
          additionalSlots: String(req.body.additionalSlots),
          durationMonths: String(req.body.durationMonths),
        },
      });

      const supabase = getSupabaseAdmin();
      const { data: savedOrder, error } = await supabase
        .from('payment_orders')
        .insert({
          organization_id: orgId,
          admin_user_id: req.user!.id,
          razorpay_order_id: rzpOrder.id,
          receipt,
          additional_slots: req.body.additionalSlots,
          duration_months: req.body.durationMonths,
          amount_paise: amountPaise,
          currency: 'INR',
          status: 'created',
          idempotency_key: req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : null,
        })
        .select('*')
        .single();

      if (error) throw new AppError(error.message, 400);

      res.status(201).json({
        order: savedOrder,
        checkout: {
          keyId: env.RAZORPAY_KEY_ID,
          razorpayOrderId: rzpOrder.id,
          amountPaise,
          currency: 'INR',
          mode: env.RAZORPAY_MODE,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

paymentsRouter.post(
  '/verify',
  requireRole('admin'),
  withIdempotency('verify_razorpay_payment'),
  validateBody(
    z.object({
      razorpayOrderId: z.string().min(5),
      razorpayPaymentId: z.string().min(5),
      razorpaySignature: z.string().min(10),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const validSig = verifyRazorpayPaymentSignature({
        razorpayOrderId: req.body.razorpayOrderId,
        razorpayPaymentId: req.body.razorpayPaymentId,
        razorpaySignature: req.body.razorpaySignature,
      });

      if (!validSig) {
        throw new AppError('Payment signature verification failed. Limit has not been altered.', 400);
      }

      const supabase = getSupabaseAdmin();
      const { data: orderRow, error: orderErr } = await supabase
        .from('payment_orders')
        .select('*')
        .eq('razorpay_order_id', req.body.razorpayOrderId)
        .eq('organization_id', orgId)
        .single();

      if (orderErr || !orderRow) {
        throw new AppError('Payment order not found for this organization', 404);
      }

      const { data: rpcResult, error: rpcErr } = await supabase.rpc('apply_verified_payment_upgrade', {
        p_order_id: orderRow.id,
        p_razorpay_payment_id: req.body.razorpayPaymentId,
        p_razorpay_order_id: req.body.razorpayOrderId,
        p_razorpay_signature: req.body.razorpaySignature,
        p_verified_via_webhook: false,
      });

      if (rpcErr) throw new AppError(rpcErr.message, 400);

      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'razorpay_payment_verified',
        resourceType: 'payment',
        resourceId: req.body.razorpayPaymentId,
        details: rpcResult as Record<string, unknown>,
      });

      res.json({
        verified: true,
        receipt: rpcResult,
      });
    } catch (err) {
      next(err);
    }
  }
);

paymentsRouter.get('/history', requireRole('admin', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    let query = supabase
      .from('payments')
      .select('*, organizations(company_name)')
      .order('created_at', { ascending: false })
      .limit(100);

    if (req.user!.role !== 'super_host') {
      const orgId = resolveOrganizationId(req);
      query = query.eq('organization_id', orgId);
    }

    const { data, error } = await query;
    if (error) throw new AppError(error.message, 400);
    res.json({ payments: data ?? [] });
  } catch (err) {
    next(err);
  }
});
