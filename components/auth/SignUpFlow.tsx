import { getAvatarBgColor } from '@/utils/avatarColor';
import { useEffect, useState } from 'react';

import AuthButton from './AuthButton';
import AuthHeading from './AuthHeading';
import type { Identity } from './types';

type IdentityStepProps = {
  identity?: Identity | null;
  title: string;
  subtitle: string;
  confirmLabel: string;
  onBack: () => void;
  onContinue: () => void;
};

export default function IdentityStep({
  identity,
  title,
  subtitle,
  confirmLabel,
  onBack,
  onContinue,
}: IdentityStepProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const thumbnail = identity?.thumbnail ?? '';
  const displayName = identity?.displayName ?? '';

  useEffect(() => {
    setImgFailed(false);
  }, [thumbnail]);

  const showImage = Boolean(thumbnail) && !imgFailed;

  return (
    <>
      <div
        className='mb-6 flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl p-2'
        style={{ backgroundColor: getAvatarBgColor(displayName) }}
      >
        {showImage ? (
          <img
            src={thumbnail}
            alt={displayName}
            referrerPolicy='no-referrer'
            onError={() => setImgFailed(true)}
            className='h-full w-full object-contain object-bottom'
          />
        ) : (
          <span className='text-3xl font-medium text-zinc-500'>?</span>
        )}
      </div>

      <AuthHeading
        title={title}
        subtitle={subtitle}
      />

      <div className='space-y-1'>
        <AuthButton
          type='button'
          className='w-full'
          onClick={onContinue}
        >
          {confirmLabel}
        </AuthButton>
        <AuthButton
          type='button'
          variant='ghost'
          className='w-full'
          onClick={onBack}
        >
          Back
        </AuthButton>
      </div>
    </>
  );
}
