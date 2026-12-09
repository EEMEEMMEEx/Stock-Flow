import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

const PosCartSheet = ({
  open = false,
  onOpenChange,
  isSubmitting = false,
  title = '',
  description = '',
  srOnlyHeader = false,
  children,
  className = '',
}) => {
  const handleOpenChange = (nextOpen) => {
    if (!nextOpen && isSubmitting) return;
    onOpenChange?.(nextOpen);
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        hideCloseButton={isSubmitting}
        onEscapeKeyDown={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
        onPointerDownOutside={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (isSubmitting) e.preventDefault();
        }}
        className={cn(
          'max-h-[90dvh] overflow-y-auto p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] rounded-t-2xl',
          className
        )}
      >
        <SheetHeader className={srOnlyHeader ? 'sr-only' : 'pb-3 border-b border-border/40 pr-8'}>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className={srOnlyHeader ? '' : 'pt-4'}>{children}</div>
      </SheetContent>
    </Sheet>
  );
};

export default PosCartSheet;
