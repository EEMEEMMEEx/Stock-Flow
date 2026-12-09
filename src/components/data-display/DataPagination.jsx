import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

const getVisiblePages = (currentPage, totalPages) => {
  if (totalPages <= 5) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const start = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
  return Array.from({ length: 5 }, (_, i) => start + i);
};

const DataPagination = ({
  currentPage = 1,
  totalPages = 1,
  totalItems = 0,
  pageSize = 20,
  pageSizeOptions = [10, 20, 50, 100],
  onPageChange,
  onPageSizeChange,
  className = '',
}) => {
  const { t } = useTranslation();
  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, currentPage), safeTotalPages);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(safePage * pageSize, totalItems);
  const pages = getVisiblePages(safePage, safeTotalPages);

  return (
    <nav
      aria-label={t('common.pagination', 'Pagination')}
      className={cn(
        'flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-t border-border/60 pt-3 text-xs text-muted-foreground',
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between sm:justify-start gap-3">
        <span className="tabular-nums">
          {startIdx}–{endIdx} / {totalItems}
        </span>

        {onPageSizeChange && pageSizeOptions.length > 0 && (
          <label className="inline-flex items-center gap-1.5">
            <span className="sr-only">{t('common.rowsPerPage', 'Rows per page')}</span>
            <select
              aria-label={t('common.rowsPerPage', 'Rows per page')}
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="h-10 sm:h-8 rounded-lg border border-input bg-background px-2 text-base sm:text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {/* Compact mobile controls (zero horizontal overflow on 375px) */}
      <div className="flex items-center justify-between gap-2 sm:hidden">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={safePage <= 1}
          onClick={() => onPageChange?.(safePage - 1)}
          aria-label={t('common.previous', 'Previous page')}
          className="min-h-[44px] px-3"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t('common.back', 'Back')}</span>
        </Button>

        <span className="font-medium text-foreground tabular-nums">
          {safePage} / {safeTotalPages}
        </span>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={safePage >= safeTotalPages}
          onClick={() => onPageChange?.(safePage + 1)}
          aria-label={t('common.next', 'Next page')}
          className="min-h-[44px] px-3"
        >
          <span>{t('common.next', 'Next')}</span>
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      {/* Full desktop pagination */}
      <div className="hidden sm:flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={safePage <= 1}
          onClick={() => onPageChange?.(1)}
          aria-label={t('common.firstPage', 'First page')}
        >
          <ChevronsLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={safePage <= 1}
          onClick={() => onPageChange?.(safePage - 1)}
          aria-label={t('common.previous', 'Previous page')}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>

        {pages.map((page) => (
          <Button
            key={page}
            type="button"
            variant={page === safePage ? 'default' : 'outline'}
            size="icon-sm"
            aria-current={page === safePage ? 'page' : undefined}
            aria-label={`${t('common.page', 'Page')} ${page}`}
            onClick={() => onPageChange?.(page)}
            className="tabular-nums"
          >
            {page}
          </Button>
        ))}

        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={safePage >= safeTotalPages}
          onClick={() => onPageChange?.(safePage + 1)}
          aria-label={t('common.next', 'Next page')}
        >
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          disabled={safePage >= safeTotalPages}
          onClick={() => onPageChange?.(safeTotalPages)}
          aria-label={t('common.lastPage', 'Last page')}
        >
          <ChevronsRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
};

export default DataPagination;
