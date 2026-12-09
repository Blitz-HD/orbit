import prisma from '@/utils/database';
import { fetchworkspace } from '@/utils/configEngine';
import { getDisplayName, getUsername } from '@/utils/userinfoEngine';

const STAFFING_ROLE_ID = '1580243963066060840';

type NoticeWebhookInput = {
  userId: bigint;
  workspaceGroupId: number;
  startTime: Date;
  endTime: Date;
  reason: string;
};

type ResignationWebhookInput = {
  userId: bigint;
  workspaceGroupId: number;
  lastWorkingDay: Date;
  reason: string;
};

async function resolveStaffContext(userId: bigint, workspaceGroupId: number) {
  const userBigInt = BigInt(userId);
  const [username, displayName, workspace, membership] = await Promise.all([
    getUsername(userBigInt).catch(() => null),
    getDisplayName(userBigInt).catch(() => null),
    fetchworkspace(workspaceGroupId).catch(() => null),
    prisma.workspaceMembership.findFirst({
      where: {
        workspaceGroupId,
        userId: userBigInt,
      },
      include: {
        departmentMembers: {
          include: {
            department: true,
          },
        },
      },
    }),
  ]);

  const userLabel =
    displayName && username
      ? `${displayName} (@${username})`
      : username || displayName || `User ${userBigInt.toString()}`;

  const workspaceLabel =
    workspace?.groupName || `Workspace ${workspaceGroupId}`;

  const departments =
    membership?.departmentMembers?.map((dm) => dm.department.name) ?? [];

  return {
    userLabel,
    workspaceLabel,
    departmentsText: departments.length > 0 ? departments.join(', ') : 'None',
  };
}

async function postStaffingWebhook(payload: Record<string, unknown>, context: string) {
  const webhookUrl = process.env.DISCORD_STAFFING_WEBHOOK_URL;
  if (!webhookUrl) return;

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      console.error(
        `Discord Staffing Webhook (${context}) failed:`,
        response.status,
        await response.text(),
      );
    }
  } catch (err) {
    console.error(`Discord Staffing Webhook (${context}) error:`, err);
  }
}

export async function sendNoticeStaffingWebhook(notice: NoticeWebhookInput) {
  const { userLabel, workspaceLabel, departmentsText } = await resolveStaffContext(
    notice.userId,
    notice.workspaceGroupId,
  );

  await postStaffingWebhook(
    {
      content: `<@&${STAFFING_ROLE_ID}> A new LOA has been submitted!`,
      allowed_mentions: {
        roles: [STAFFING_ROLE_ID],
      },
      embeds: [
        {
          title: '📋 | Leave of Absence (LOA)',
          color: 0xf59e0b,
          fields: [
            { name: 'Member', value: userLabel, inline: true },
            { name: 'Department', value: departmentsText, inline: false },
            {
              name: 'Duration',
              value: `${notice.startTime.toISOString().slice(0, 10)} – ${notice.endTime
                .toISOString()
                .slice(0, 10)}`,
              inline: false,
            },
            { name: 'Reason', value: notice.reason || 'No reason provided' },
          ],
          timestamp: new Date().toISOString(),
        },
      ],
    },
    'LOA',
  );
}

export async function sendResignationStaffingWebhook(
  resignation: ResignationWebhookInput,
) {
  const { userLabel, workspaceLabel, departmentsText } = await resolveStaffContext(
    resignation.userId,
    resignation.workspaceGroupId,
  );

  await postStaffingWebhook(
    {
      content: `<@&${STAFFING_ROLE_ID}> A new resignation has been submitted!`,
      allowed_mentions: {
        roles: [STAFFING_ROLE_ID],
      },
      embeds: [
        {
          title: '🚪| Staff Resignation',
          color: 0xef4444,
          fields: [
            { name: 'Member', value: userLabel, inline: true },
            { name: 'Department', value: departmentsText, inline: false },
            {
              name: 'Last Working Day',
              value: resignation.lastWorkingDay.toISOString().slice(0, 10),
              inline: false,
            },
            { name: 'Reason', value: resignation.reason || 'No reason provided' },
          ],
          timestamp: new Date().toISOString(),
        },
      ],
    },
    'Resignation',
  );
}
