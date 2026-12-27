'use client';
import * as S from '@radix-ui/react-switch';
import { cn } from '@/lib/utils';

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  id,
  label,
}: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
  id?: string;
  label?: string;
}) {
  return (
    <S.Root
      id={id}
      aria-label={label}
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        checked ? 'bg-ink' : 'bg-ink/15',
      )}
    >
      <S.Thumb
        className={cn(
          'block h-[18px] w-[18px] translate-x-[3px] rounded-full shadow-sm transition-[transform,background-color] data-[state=checked]:translate-x-[19px]',
          checked ? 'bg-lemon' : 'bg-white',
        )}
      />
    </S.Root>
  );
}
