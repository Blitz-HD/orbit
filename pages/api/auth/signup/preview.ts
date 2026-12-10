import type { AuthenticatedRequest } from '@/lib/withAuth';
import prisma from '@/utils/database';
import {
  getRobloxDisplayName,
  getRobloxThumbnail,
  getRobloxUserIdFromUsername,
} from '@/utils/roblox';
import type { NextApiResponse } from 'next';

function normalizeImageUrl(url: string | null | undefined, fallbackUrl: string): string {
  if (!url) return fallbackUrl;
  const trimmed = url.trim();
  if (!trimmed) return fallbackUrl;
  if (trimmed.startsWith('/')) return trimmed;
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  return `https://${trimmed}`;
}

export default async function handler(req: AuthenticatedRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const { username } = req.body;
  if (!username || typeof username !== 'string') {
    return res.status(400).json({ success: false, error: 'Missing username' });
  }

  const cleanUsername = username.trim();
  const userid = await getRobloxUserIdFromUsername(cleanUsername);
  if (!userid) {
    return res.status(404).json({ success: false, error: 'Username not found' });
  }

  const existingUser = await prisma.user.findUnique({
    where: { userid: BigInt(userid) },
    select: { registered: true, info: { select: { passwordhash: true } } },
  });
  if (existingUser?.registered || existingUser?.info?.passwordhash) {
    return res.status(400).json({
      success: false,
      error: 'This account is already registered. Please use the login form instead.',
    });
  }

  const [thumbnail, displayName] = await Promise.all([
    getRobloxThumbnail(userid).catch(() => ''),
    getRobloxDisplayName(userid).catch(() => cleanUsername),
  ]);

  const fallbackAvatar = `/api/user/${userid}/avatar`;

  return res.status(200).json({
    success: true,
    thumbnail: normalizeImageUrl(thumbnail, fallbackAvatar),
    displayName: displayName || cleanUsername,
  });
}
