import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

const SIZE_CLASSES = {
  sm: 'h-4 w-4',
  md: 'h-6 w-6',
  lg: 'h-8 w-8',
};

export const AppSpinner = ({ size = 'md', className = '', ...props }) => {
  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  return (
    <Loader2
      aria-hidden="true"
      className={cn('motion-safe:animate-spin text-primary shrink-0', sizeClass, className)}
      {...props}
    />
  );
};

export default AppSpinner;
