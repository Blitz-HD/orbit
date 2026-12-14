import { AuthenticatedRequest } from '@/lib/withAuth';
import prisma from '@/utils/database';
import { sendNoticeEditedStaffingWebhook } from '@/utils/discord/notices';
import { logAudit } from '@/utils/logs';
import { withPermissionCheck } from '@/utils/permissionsManager';
import type { NextApiResponse } from 'next';

type Data = {
  success: boolean;
  error?: string;
  notice?: unknown;
  unchanged?: boolean;
};

export default withPermissionCheck(handler, ['manage_notices', 'approve_notices']);

export async function handler(req: AuthenticatedRequest, res: NextApiResponse<Data>) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }
  if (!req.auth.userId) {
    return res.status(401).json({ success: false, error: 'Not logged in' });
  }

  const workspaceGroupId = parseInt(req.query.id as string, 10);
  if (Number.isNaN(workspaceGroupId)) {
    return res.status(400).json({ success: false, error: 'Invalid workspace id' });
  }

  const { id, startTime, endTime, reason, newRequirement } = req.body;
  if (
    !id ||
    typeof startTime !== 'number' ||
    typeof endTime !== 'number' ||
    !Number.isFinite(startTime) ||
    !Number.isFinite(endTime) ||
    typeof reason !== 'string' ||
    !reason.trim()
  ) {
    return res.status(400).json({ success: false, error: 'Missing or invalid data' });
  }

  const nextStartDate = new Date(startTime);
  const nextEndDate = new Date(endTime);
  const trimmedReason = reason.trim();

  if (Number.isNaN(nextStartDate.getTime()) || Number.isNaN(nextEndDate.getTime())) {
    return res.status(400).json({ success: false, error: 'Invalid date values' });
  }
  if (nextStartDate > nextEndDate) {
    return res.status(400).json({
      success: false,
      error: 'End date must be on or after start date',
    });
  }

  try {
    const existing = await prisma.inactivityNotice.findFirst({
      where: {
        id: String(id),
        workspaceGroupId,
      },
    });

    if (!existing) {
      return res.status(404).json({ success: false, error: 'Notice not found' });
    }

    const existingAny = existing as typeof existing & {
      type?: string | null;
      newRequirement?: string | null;
    };

    const trimmedNewRequirement =
      typeof newRequirement === 'string' ? newRequirement.trim() : undefined;

    if (
      existingAny.type === 'reduced_activity' &&
      newRequirement !== undefined &&
      !trimmedNewRequirement
    ) {
      return res.status(400).json({ success: false, error: 'New requirement cannot be empty' });
    }

    const nextNewRequirement =
      existingAny.type === 'reduced_activity' && trimmedNewRequirement !== undefined
        ? trimmedNewRequirement
        : (existingAny.newRequirement ?? null);

    const serializedExisting = JSON.parse(
      JSON.stringify(existing, (_k, value) =>
        typeof value === 'bigint' ? value.toString() : value,
      ),
    );

    const hasChanges =
      existing.startTime.getTime() !== nextStartDate.getTime() ||
      existing.endTime.getTime() !== nextEndDate.getTime() ||
      existing.reason !== trimmedReason ||
      (existingAny.newRequirement ?? null) !== nextNewRequirement;

    if (!hasChanges) {
      return res.status(200).json({
        success: true,
        unchanged: true,
        notice: serializedExisting,
      });
    }

    const updated = await prisma.inactivityNotice.update({
      where: { id: existing.id },
      data: {
        startTime: nextStartDate,
        endTime: nextEndDate,
        reason: trimmedReason,
        ...(existingAny.type === 'reduced_activity' &&
          trimmedNewRequirement !== undefined && {
            newRequirement: trimmedNewRequirement,
          }),
      },
    });

    try {
      await logAudit(
        workspaceGroupId,
        req.auth.userId || null,
        'notice.edit',
        `notice:${existing.id}`,
        {
          noticeId: existing.id,
          userId: existing.userId.toString(),
          previous: {
            startTime: existing.startTime.toISOString(),
            endTime: existing.endTime.toISOString(),
            reason: existing.reason,
          },
          updated: {
            startTime: updated.startTime.toISOString(),
            endTime: updated.endTime.toISOString(),
            reason: updated.reason,
          },
        },
      );
    } catch (auditError) {
      console.error('Notice edit audit log failed:', auditError);
    }

    try {
      await sendNoticeEditedStaffingWebhook({
        userId: existing.userId,
        editedByUserId: BigInt(req.auth.userId),
        workspaceGroupId,
        oldStartTime: existing.startTime,
        oldEndTime: existing.endTime,
        newStartTime: updated.startTime,
        newEndTime: updated.endTime,
        reason: updated.reason,
      });
    } catch (webhookError) {
      console.error('Notice edit webhook failed:', webhookError);
    }

    return res.status(200).json({
      success: true,
      notice: JSON.parse(
        JSON.stringify(updated, (_k, value) =>
          typeof value === 'bigint' ? value.toString() : value,
        ),
      ),
    });
  } catch (error) {
    console.error('Notice edit error:', error);
    return res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Something went wrong',
    });
  }
}