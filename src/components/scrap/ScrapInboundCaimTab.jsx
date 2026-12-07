import { CheckCircle2, ExternalLink, PackageCheck, AlertCircle, PackageX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { TabsContent } from '@/components/ui/tabs';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import DataPagination from '@/components/data-display/DataPagination';
import { formatDefectiveSerial } from '@/lib/scrapSerial';
import { getSafeExternalUrl } from '@/lib/urlSafety';

const ScrapInboundCaimTab = ({
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  formatDate,
  canConfirmInbound,
  onOpenInboundConfirmModal,
  t
}) => {
  return (
    <TabsContent value="inbound_caim" className="mt-0 space-y-3">
      {page.totalItems === 0 ? (
        <DataStateBanner
          state="empty"
          icon={CheckCircle2}
          title={t('scrap.noInboundItems')}
        />
      ) : (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-card border border-border/60 rounded-xl shadow-2xs overflow-hidden">
            <Table className="text-xs">
              <TableHeader className="bg-muted/40">
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t('scrap.caimTicket')}</TableHead>
                  <TableHead>{t('scrap.orderNumber')}</TableHead>
                  <TableHead>{t('scrap.itemName')}</TableHead>
                  <TableHead>{t('scrap.serialNumber')}</TableHead>
                  <TableHead>{t('scrap.caimResult')}</TableHead>
                  <TableHead>{t('scrap.project')}</TableHead>
                  <TableHead>วันที่ปิดเคส</TableHead>
                  <TableHead>หมายเหตุจาก CAIM</TableHead>
                  <TableHead className="text-right">{t('common.actions') || 'Action'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((log) => {
                  const itemName = log.checkout_items?.items?.name || '-';
                  const payload = log.caim_inbound_payload || {};
                  const serialNo = payload.newSerialNo || payload.replacedNewSerialNo || payload.serialNo || formatDefectiveSerial(log);
                  const orderNumber = log.checkout_orders?.order_number || '-';
                  const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';
                  const repairResult = log.caim_repair_result || '';
                  const isRestoration = repairResult === 'repaired' || repairResult === 'replaced_new';
                  const ticketId = log.caim_ticket_id || payload.ticketId || '-';
                  const fallbackTicketUrl = `https://claims-nu-taupe.vercel.app/tickets?search=${encodeURIComponent(ticketId)}`;
                  const safeTicketUrl = getSafeExternalUrl(log.caim_ticket_url, fallbackTicketUrl);

                  return (
                    <TableRow key={log.id}>
                      <TableCell className="font-mono font-bold">
                        {safeTicketUrl ? (
                          <a
                            href={safeTicketUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            <span>{ticketId}</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        ) : (
                          <span>{ticketId}</span>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-muted-foreground">{orderNumber}</TableCell>
                      <TableCell className="font-medium text-foreground">{itemName}</TableCell>
                      <TableCell className="font-mono text-xs">
                        <span className="px-1.5 py-0.5 rounded bg-muted text-foreground border border-border/50">
                          {serialNo}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold text-[11px] border ${
                            repairResult === 'repaired'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : repairResult === 'replaced_new'
                              ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                              : repairResult === 'rejected'
                              ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                          }`}
                        >
                          {repairResult === 'repaired'
                            ? t('scrap.caimResultRepaired')
                            : repairResult === 'replaced_new'
                            ? t('scrap.caimResultReplaced')
                            : repairResult === 'rejected'
                            ? t('scrap.caimResultRejected', 'ปฏิเสธเคลม')
                            : t('scrap.caimResultUnrepairable')}
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{projectName}</TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(log.caim_closed_at)}</TableCell>
                      <TableCell className="max-w-xs truncate text-muted-foreground" title={payload.technicianNotes || payload.notes || ''}>
                        {payload.technicianNotes || payload.notes || '-'}
                      </TableCell>
                      <TableCell className="text-right">
                        {canConfirmInbound ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => onOpenInboundConfirmModal(log)}
                            className={`h-11 sm:h-7 px-2.5 text-[11px] gap-1 font-semibold text-white cursor-pointer shadow-2xs ${
                              isRestoration
                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                : repairResult === 'rejected'
                                ? 'bg-red-600 hover:bg-red-700'
                                : 'bg-rose-600 hover:bg-rose-700'
                            }`}
                          >
                            {isRestoration ? (
                              <>
                                <PackageCheck className="w-3 h-3" aria-hidden="true" />
                                <span>{t('scrap.confirmStockInAction')}</span>
                              </>
                            ) : repairResult === 'rejected' ? (
                              <>
                                <AlertCircle className="w-3 h-3" aria-hidden="true" />
                                <span>{t('scrap.manageRejectedAction', 'จัดการรายการ')}</span>
                              </>
                            ) : (
                              <>
                                <PackageX className="w-3 h-3" aria-hidden="true" />
                                <span>{t('scrap.confirmScrapAction')}</span>
                              </>
                            )}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">
                            {t('common.viewOnly', 'View only')}
                          </span>
                        )}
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
              const payload = log.caim_inbound_payload || {};
              const serialNo = payload.newSerialNo || payload.replacedNewSerialNo || payload.serialNo || formatDefectiveSerial(log);
              const orderNumber = log.checkout_orders?.order_number || '-';
              const projectName = log.destination_project?.name || log.checkout_orders?.projects?.name || '-';
              const repairResult = log.caim_repair_result || '';
              const isRestoration = repairResult === 'repaired' || repairResult === 'replaced_new';
              const ticketId = log.caim_ticket_id || payload.ticketId || '-';
              const fallbackTicketUrl = `https://claims-nu-taupe.vercel.app/tickets?search=${encodeURIComponent(ticketId)}`;
              const safeTicketUrl = getSafeExternalUrl(log.caim_ticket_url, fallbackTicketUrl);
              const caimNotes = payload.technicianNotes || payload.notes || '';

              return (
                <div key={log.id} className="rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-2xs text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-foreground break-words">{itemName}</p>
                      <div className="flex items-center gap-2 flex-wrap mt-0.5 font-mono">
                        {safeTicketUrl ? (
                          <a
                            href={safeTicketUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            <span>{ticketId}</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="font-bold">{ticketId}</span>
                        )}
                        <span className="text-muted-foreground">· {orderNumber}</span>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-full font-semibold text-[11px] border ${
                        repairResult === 'repaired'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : repairResult === 'replaced_new'
                          ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                          : repairResult === 'rejected'
                          ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                      }`}
                    >
                      {repairResult === 'repaired'
                        ? t('scrap.caimResultRepaired')
                        : repairResult === 'replaced_new'
                        ? t('scrap.caimResultReplaced')
                        : repairResult === 'rejected'
                        ? t('scrap.caimResultRejected', 'ปฏิเสธเคลม')
                        : t('scrap.caimResultUnrepairable')}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5">
                    <div>
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.serialNumber')}</span>
                      <span className="font-mono font-medium text-foreground break-all">{serialNo}</span>
                    </div>
                    <div>
                      <span className="text-[11px] text-muted-foreground block">วันที่ปิดเคส</span>
                      <span className="text-foreground">{formatDate(log.caim_closed_at)}</span>
                    </div>
                    <div className="col-span-2 min-w-0">
                      <span className="text-[11px] text-muted-foreground block">{t('scrap.project')}</span>
                      <span className="text-foreground break-words">{projectName}</span>
                    </div>
                  </div>

                  {caimNotes && (
                    <p className="text-muted-foreground break-words">
                      <span className="font-medium text-foreground">หมายเหตุจาก CAIM: </span>
                      {caimNotes}
                    </p>
                  )}

                  <div className="pt-1">
                    {canConfirmInbound ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onOpenInboundConfirmModal(log)}
                        className={`min-h-[44px] w-full text-xs gap-1.5 font-semibold text-white cursor-pointer shadow-2xs ${
                          isRestoration
                            ? 'bg-emerald-600 hover:bg-emerald-700'
                            : repairResult === 'rejected'
                            ? 'bg-red-600 hover:bg-red-700'
                            : 'bg-rose-600 hover:bg-rose-700'
                        }`}
                      >
                        {isRestoration ? (
                          <>
                            <PackageCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('scrap.confirmStockInAction')}</span>
                          </>
                        ) : repairResult === 'rejected' ? (
                          <>
                            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('scrap.manageRejectedAction', 'จัดการรายการ')}</span>
                          </>
                        ) : (
                          <>
                            <PackageX className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('scrap.confirmScrapAction')}</span>
                          </>
                        )}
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

export default ScrapInboundCaimTab;
