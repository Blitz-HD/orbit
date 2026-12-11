import prisma from '@/utils/database';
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

type NoticeEditedWebhookInput = {
  userId: bigint;
  editedByUserId: bigint;
  workspaceGroupId: number;
  oldStartTime: Date | null;
  oldEndTime: Date | null;
  newStartTime: Date | null;
  newEndTime: Date | null;
  oldReason?: string | null;
  reason: string | null;
};

type DiscordTimestampStyle = 't' | 'T' | 'd' | 'D' | 'f' | 'F' | 'R';

function formatDiscordTimestamp(date: Date, style: DiscordTimestampStyle = 'D'): string {
  const unixSeconds = Math.floor(date.getTime() / 1000);
  return `<t:${unixSeconds}:${style}>`;
}

export async function sendNoticeEditedStaffingWebhook(data: NoticeEditedWebhookInput) {
  const [{ userLabel, departmentsText }, editorUsername, editorDisplayName] =
    await Promise.all([
      resolveStaffContext(data.userId, data.workspaceGroupId),
      getUsername(BigInt(data.editedByUserId)).catch(() => null),
      getDisplayName(BigInt(data.editedByUserId)).catch(() => null),
    ]);

  const editorLabel =
    editorDisplayName && editorUsername
      ? `${editorDisplayName} (@${editorUsername})`
      : editorUsername || editorDisplayName || `User ${data.editedByUserId.toString()}`;

  const oldRange =
    data.oldStartTime && data.oldEndTime
      ? `${formatDiscordTimestamp(data.oldStartTime, 'D')} – ${formatDiscordTimestamp(data.oldEndTime, 'D')}`
      : 'Unknown';

  const newRange =
    data.newStartTime && data.newEndTime
      ? `${formatDiscordTimestamp(data.newStartTime, 'D')} – ${formatDiscordTimestamp(data.newEndTime, 'D')}`
      : 'Unknown';

  const fields: Array<{ name: string; value: string; inline: boolean }> = [
    { name: 'Member', value: userLabel, inline: true },
    { name: 'Department', value: departmentsText, inline: true },
    { name: 'Edited by', value: editorLabel, inline: false },
    { name: 'Previous Duration', value: oldRange, inline: true },
    { name: 'New Duration', value: newRange, inline: true },
  ];

  if (data.oldReason && data.oldReason !== data.reason) {
    fields.push({ name: 'Previous Reason', value: data.oldReason, inline: false });
  }

  fields.push({
    name: 'Reason',
    value: data.reason || 'No reason provided',
    inline: false,
  });

  await postStaffingWebhook(
    {
      allowed_mentions: { parse: [] },
      embeds: [
        {
          title: '✏️ | LOA Updated',
          color: 0x3b82f6,
          fields,
          timestamp: new Date().toISOString(),
        },
      ],
    },
    'LOA-Edit',
  );
}

async function resolveStaffContext(userId: bigint, workspaceGroupId: number) {
  const userBigInt = BigInt(userId);
  const [username, displayName, userRecord] = await Promise.all([
    getUsername(userBigInt).catch(() => null),
    getDisplayName(userBigInt).catch(() => null),
    prisma.user
      .findFirst({
        where: {
          userid: userBigInt,
        },
        include: {
          workspaceMemberships: {
            where: {
              workspaceGroupId,
            },
            include: {
              departmentMembers: {
                include: {
                  department: true,
                },
              },
            },
          },
        },
      })
      .catch(() => null),
  ]);

  const userLabel =
    displayName && username
      ? `${displayName} (@${username})`
      : username || displayName || `User ${userBigInt.toString()}`;

  const departments =
    userRecord?.workspaceMemberships?.[0]?.departmentMembers?.map(
      (dm) => dm.department.name,
    ) ?? [];

  return {
    userLabel,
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
  const { userLabel, departmentsText } = await resolveStaffContext(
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
            { name: 'Department', value: departmentsText, inline: true },
            {
              name: 'Duration',
              value: `${formatDiscordTimestamp(notice.startTime, 'D')} – ${formatDiscordTimestamp(notice.endTime, 'D')}`,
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
  const { userLabel, departmentsText } = await resolveStaffContext(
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
          title: '🚪 | Staff Resignation',
          color: 0xef4444,
          fields: [
            { name: 'Member', value: userLabel, inline: true },
            { name: 'Department', value: departmentsText, inline: true },
            {
              name: 'Last Working Day',
              value: formatDiscordTimestamp(resignation.lastWorkingDay, 'D'),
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
