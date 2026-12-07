import { CheckCircle2, Hash, Send, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { TabsContent } from '@/components/ui/tabs';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import DataPagination from '@/components/data-display/DataPagination';
import { resolveDefectiveSerial, formatDefectiveSerial } from '@/lib/scrapSerial';

const ScrapPendingTab = ({
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  formatDate,
  canEditSerial,
  canSendClaim,
  canResolveRepair,
  onOpenEditSerialModal,
  onOpenClaimSubmitModal,
  onOpenRepairModal,
  t
}) => {
  return (
    <TabsContent value="pending" className="mt-0 space-y-3">
      {page.totalItems === 0 ? (
        <DataStateBanner
          state="empty"
          icon={CheckCircle2}
          title={t('scrap.noPendingItems')}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-card border border-border/60 rounded-xl shadow-2xs overflow-hidden">
            <Table className="text-xs">
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t('scrap.orderNumber')}</TableHead>
                  <TableHead>{t('scrap.itemName')}</TableHead>
                  <TableHead>{t('scrap.serialNumber')}</TableHead>
                  <TableHead>{t('scrap.quantity')}</TableHead>
                  <TableHead>{t('scrap.project')}</TableHead>
                  <TableHead>{t('scrap.damagedDate')}</TableHead>
                  <TableHead>{t('scrap.damageNotes')}</TableHead>
                  <TableHead className="text-right">{t('common.actions') || 'Action'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((log) => {
                  const itemName = log.checkout_items?.items?.name || '-';
                  const itemUnit = log.checkout_items?.items?.unit || '';
                  const itemSerial = formatDefectiveSerial(log);
                  const hasSerial = Boolean(resolveDefectiveSerial(log));
                  const orderNumber = log.checkout_orders?.order_number || '-';
                  const borrowerName = log.checkout_orders?.borrower_name || '';
                  const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';

                  return (
                    <TableRow key={log.id}>
                      <TableCell className="font-mono font-medium text-foreground">
                        <div>
                          <span>{orderNumber}</span>
                          {borrowerName && (
                            <div className="text-xs text-muted-foreground font-sans">{borrowerName}</div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium text-foreground">{itemName}</TableCell>
                      <TableCell className="font-mono text-xs">
                        {itemSerial !== '-' ? (
                          <span className="px-1.5 py-0.5 rounded bg-muted text-foreground border border-border/50">
                            {itemSerial}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="font-semibold">{log.returned_quantity} {itemUnit}</TableCell>
                      <TableCell className="text-muted-foreground">{projectName}</TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(log.returned_at)}</TableCell>
                      <TableCell className="max-w-xs truncate text-muted-foreground" title={log.damage_notes || ''}>
                        {log.damage_notes || '-'}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {!log.caim_ticket_id && !hasSerial && canEditSerial && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => onOpenEditSerialModal(log)}
                              className="h-11 sm:h-8 px-2 text-xs gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                            >
                              <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('scrap.specifySerial', 'ระบุ S/N')}</span>
                            </Button>
                          )}
                          {!log.caim_ticket_id && canSendClaim && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={!hasSerial}
                              onClick={() => onOpenClaimSubmitModal(log)}
                              className="h-11 sm:h-8 px-2.5 text-xs gap-1 font-semibold border-blue-500/30 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Send className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('scrap.sendCaimAction')}</span>
                            </Button>
                          )}

                          {canResolveRepair ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => onOpenRepairModal(log)}
                              className="h-11 sm:h-8 px-2.5 text-xs gap-1.5 font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-2xs cursor-pointer"
                            >
                              <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('scrap.resolveAction')}</span>
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">
                              {t('common.viewOnly', 'View only')}
                            </span>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden space-y-3">
            {page.rows.map((log) => {
              const itemName = log.checkout_items?.items?.name || '-';
              const itemUnit = log.checkout_items?.items?.unit || '';
              const itemSerial = formatDefectiveSerial(log);
              const hasSerial = Boolean(resolveDefectiveSerial(log));
              const orderNumber = log.checkout_orders?.order_number || '-';
              const borrowerName = log.checkout_orders?.borrower_name || '';
              const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';

              return (
                <div key={log.id} className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-foreground break-words">{itemName}</p>
                    <p className="font-mono text-muted-foreground mt-0.5">
                      {orderNumber}{borrowerName ? ` · ${borrowerName}` : ''}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5">
                    <div>
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.serialNumber')}</span>
                      <span className="font-mono font-medium text-foreground break-all">{itemSerial}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.quantity')}</span>
                      <span className="font-semibold text-foreground">{log.returned_quantity} {itemUnit}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.project')}</span>
                      <span className="text-foreground break-words">{projectName}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.damagedDate')}</span>
                      <span className="text-foreground">{formatDate(log.returned_at)}</span>
                    </div>
                  </div>

                  {log.damage_notes && (
                    <p className="text-muted-foreground break-words">
                      <span className="font-medium text-foreground">{t('scrap.damageNotes')}: </span>
                      {log.damage_notes}
                    </p>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {!log.caim_ticket_id && !hasSerial && canEditSerial && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => onOpenEditSerialModal(log)}
                        className="min-h-[44px] flex-1 text-xs gap-1 border-amber-500/30 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                      >
                        <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('scrap.specifySerial', 'ระบุ S/N')}</span>
                      </Button>
                    )}
                    {!log.caim_ticket_id && canSendClaim && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!hasSerial}
                        onClick={() => onOpenClaimSubmitModal(log)}
                        className="min-h-[44px] flex-1 text-xs gap-1 font-semibold border-blue-500/30 text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('scrap.sendCaimAction')}</span>
                      </Button>
                    )}
                    {canResolveRepair ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onOpenRepairModal(log)}
                        className="min-h-[44px] w-full text-xs gap-1.5 font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-2xs cursor-pointer"
                      >
                        <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{t('scrap.resolveAction')}</span>
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground italic">{t('common.viewOnly', 'View only')}</span>
                    )}
                  </div>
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

export default ScrapPendingTab;
