import { Boxes } from 'lucide-react';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { TabsContent } from '@/components/ui/tabs';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import DataPagination from '@/components/data-display/DataPagination';
import { renderDisposalBadge } from './scrapHelpers';

const ScrapDisposedTab = ({
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  formatDate,
  t
}) => {
  return (
    <TabsContent value="disposed" className="mt-0 space-y-3">
      {page.totalItems === 0 ? (
        <DataStateBanner
          state="empty"
          icon={Boxes}
          title={t('scrap.noDisposedItems')}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-card border border-border/60 rounded-xl shadow-2xs overflow-hidden">
            <Table className="text-xs">
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t('scrap.disposedDate')}</TableHead>
                  <TableHead>{t('scrap.itemName')}</TableHead>
                  <TableHead>{t('scrap.serialNumber')}</TableHead>
                  <TableHead>{t('scrap.quantity')}</TableHead>
                  <TableHead>{t('scrap.project')}</TableHead>
                  <TableHead>{t('scrap.disposalMethod')}</TableHead>
                  <TableHead>{t('scrap.orderNumber')}</TableHead>
                  <TableHead>{t('scrap.damageNotes')}</TableHead>
                  <TableHead>{t('scrap.disposedBy')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((item) => {
                  const itemName = item.items?.name || '-';
                  const itemUnit = item.items?.unit || '';
                  const orderNumber = item.checkout_orders?.order_number || (item.caim_ticket_id ? `CAIM: ${item.caim_ticket_id}` : '-');
                  const projectName = item.projects?.name || '-';

                  return (
                    <TableRow key={item.id}>
                      <TableCell className="text-muted-foreground">{formatDate(item.disposed_at)}</TableCell>
                      <TableCell className="font-medium text-foreground">{itemName}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {item.serial_number ? (
                          <span className="px-1.5 py-0.5 rounded bg-muted text-foreground border border-border/50">
                            {item.serial_number}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="font-semibold">{item.quantity} {itemUnit}</TableCell>
                      <TableCell className="text-muted-foreground">{projectName}</TableCell>
                      <TableCell>{renderDisposalBadge(item.disposal_method, t)}</TableCell>
                      <TableCell className="font-mono text-muted-foreground">{orderNumber}</TableCell>
                      <TableCell className="max-w-xs truncate text-muted-foreground" title={item.reason || item.notes || ''}>
                        {item.reason || item.notes || '-'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{item.closed_by || '-'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden space-y-3">
            {page.rows.map((item) => {
              const itemName = item.items?.name || '-';
              const itemUnit = item.items?.unit || '';
              const orderNumber = item.checkout_orders?.order_number || (item.caim_ticket_id ? `CAIM: ${item.caim_ticket_id}` : '-');
              const projectName = item.projects?.name || '-';
              const notes = item.reason || item.notes || '';

              return (
                <div key={item.id} className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-foreground break-words">{itemName}</p>
                      <p className="font-mono text-muted-foreground mt-0.5">{orderNumber}</p>
                    </div>
                    <div className="shrink-0">{renderDisposalBadge(item.disposal_method, t)}</div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5">
                    <div>
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.serialNumber')}</span>
                      <span className="font-mono font-medium text-foreground break-all">{item.serial_number || '-'}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.quantity')}</span>
                      <span className="font-semibold text-foreground">{item.quantity} {itemUnit}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.project')}</span>
                      <span className="text-foreground break-words">{projectName}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.disposedDate')}</span>
                      <span className="text-foreground">{formatDate(item.disposed_at)}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.disposedBy')}</span>
                      <span className="text-foreground">{item.closed_by || '-'}</span>
                    </div>
                  </div>

                  {notes && (
                    <p className="text-muted-foreground break-words">
                      <span className="font-medium text-foreground">{t('scrap.damageNotes')}: </span>
                      {notes}
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          <DataPagination
            currentPage={page.currentPage}
            totalPages={page.totalPages}
            totalItems={page.totalItems}
            pageSize={pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </>
      )}
    </TabsContent>
  );
};

export default ScrapDisposedTab;
