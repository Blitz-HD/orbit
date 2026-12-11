import { setSessionCookie } from '@/utils/authCookies';
import fetchAvatar from '@/utils/avatar';
import prisma from '@/utils/database';
import { checkRateLimit, sendRateLimitExceeded } from '@/utils/rateLimit';
import { getRobloxThumbnail } from '@/utils/roblox';
import { createSession } from '@/utils/session';
import bcryptjs from 'bcryptjs';
import type { NextApiRequest, NextApiResponse } from 'next';
import * as noblox from 'noblox.js';

type Data = {
  success: boolean;
  error?: string;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse<Data>) {
  if (req.method !== 'POST')
    return res.status(405).json({ success: false, error: 'Method not allowed' });

  if (!(await checkRateLimit(req, 'signup-finish', 5, 15 * 60_000))) {
    return sendRateLimitExceeded(res);
  }

  const { code, userid, password } = req.body;

  if (!code || !userid || !password) {
    return res.status(400).json({ success: false, error: 'Missing required fields' });
  }

  if (password.length < 7) {
    return res
      .status(400)
      .json({ success: false, error: 'Password must be at least 7 characters long.' });
  }

  if (!/[0-9!@#$%^&*]/.test(password)) {
    return res.status(400).json({
      success: false,
      error: 'Password must contain at least one number or special character.',
    });
  }

  console.log('[SIGNUP DEBUG] incoming', {
    userid,
    useridType: typeof userid,
    code,
    codeLength: code?.length,
  });

  const validationState = await prisma.validationState.findFirst({
    where: { userId: userid, code },
  });

  console.log('[SIGNUP DEBUG] validationState found:', !!validationState);

  if (!validationState) {
    return res.status(400).json({
      success: false,
      error: 'Verification session not found or expired. Please start again.',
    });
  }

  let blurb: string;
  try {
    const apiKey = process.env.ROBLOX_OPEN_CLOUD_API_KEY;
    if (!apiKey) {
      console.error('[SIGNUP] ROBLOX_OPEN_CLOUD_API_KEY is not configured');
      return res.status(500).json({
        success: false,
        error: 'Server misconfiguration. Please contact an administrator.',
      });
    }

    const cloudRes = await fetch(`https://apis.roblox.com/cloud/v2/users/${userid}`, {
      headers: { 'x-api-key': apiKey },
    });

    if (!cloudRes.ok) {
      console.log('[SIGNUP DEBUG] Open Cloud users fetch failed:', cloudRes.status);
      return res.status(400).json({
        success: false,
        error: 'Unable to verify your Roblox profile. Please ensure your profile is public.',
      });
    }

    const cloudData = (await cloudRes.json()) as { about?: string };
    blurb = cloudData.about ?? '';
  } catch (e) {
    console.log('[SIGNUP DEBUG] Open Cloud users fetch threw:', e);
    return res.status(400).json({
      success: false,
      error: 'Unable to verify your Roblox profile. Please ensure your profile is public.',
    });
  }

  console.log('[SIGNUP DEBUG] blurb:', JSON.stringify(blurb), 'code:', JSON.stringify(code));

  if (!blurb.trim().normalize('NFC').includes(code.trim().normalize('NFC'))) {
    return res.status(400).json({
      success: false,
      error:
        'Verification code not found in your Roblox bio. Please paste the exact code and try again.',
    });
  }

  try {
    const hashedPassword = await bcryptjs.hash(password, 10);
    const thumbnail = await fetchAvatar(userid).catch(() => undefined);
    const username = await noblox.getUsernameFromId(userid).catch(() => undefined);

    await prisma.user.upsert({
      where: { userid: BigInt(userid) },
      update: {
        username: username || undefined,
        picture: thumbnail,
        registered: true,
        info: {
          upsert: {
            create: { passwordhash: hashedPassword },
            update: { passwordhash: hashedPassword },
          },
        },
      },
      create: {
        userid: BigInt(userid),
        username: username || undefined,
        picture: thumbnail,
        registered: true,
        info: {
          create: { passwordhash: hashedPassword },
        },
      },
    });

    await prisma.validationState.deleteMany({ where: { userId: userid } });

    const ipAddress = (req.headers['cf-connecting-ip'] ||
      req.headers['x-real-ip'] ||
      (req.headers['x-forwarded-for'] as string)?.split(',')[0] ||
      req.socket.remoteAddress) as string;

    const session = await createSession(BigInt(userid), ipAddress, req.headers['user-agent']);

    setSessionCookie(res, session.token);

    return res.status(200).json({ success: true });
  } catch (error) {
    console.error('Signup finish error:', error);
    return res
      .status(500)
      .json({ success: false, error: 'An unexpected error occurred. Please try again.' });
  }
}