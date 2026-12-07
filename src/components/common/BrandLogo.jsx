import { Package } from 'lucide-react';
import { cn } from '@/lib/utils';

const SIZE_MAP = {
  sm: {
    box: 'h-7 w-7 rounded-lg',
    icon: 'h-4 w-4',
    text: 'text-base',
    gap: 'gap-2',
  },
  md: {
    box: 'h-9 w-9 rounded-xl',
    icon: 'h-5 w-5',
    text: 'text-lg',
    gap: 'gap-2.5',
  },
  lg: {
    box: 'h-11 w-11 rounded-xl',
    icon: 'h-6 w-6',
    text: 'text-xl',
    gap: 'gap-3',
  },
};

export const BrandLogo = ({
  variant = 'app',
  size = 'md',
  showWordmark = true,
  className = '',
}) => {
  const dims = SIZE_MAP[size] || SIZE_MAP.md;
  const isShowcase = variant === 'showcase';

  return (
    <span className={cn('inline-flex items-center shrink-0 select-none', dims.gap, className)}>
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex items-center justify-center border shrink-0 transition-colors',
          dims.box,
          isShowcase
            ? 'bg-primary/15 text-primary border-primary/30 shadow-[0_0_20px_rgba(99,102,241,0.18)]'
            : 'bg-primary/10 text-primary border-primary/20'
        )}
      >
        <Package className={dims.icon} />
      </span>

      {showWordmark && (
        <span
          className={cn(
            'font-bold tracking-tight whitespace-nowrap leading-none',
            dims.text,
            isShowcase ? 'text-white' : 'text-foreground'
          )}
        >
          Stock<span className="text-primary">Flow</span>
        </span>
      )}
    </span>
  );
};

export default BrandLogo;
