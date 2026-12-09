import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import { 
  FileSpreadsheet, FileText, Layers, 
  RefreshCw, Search 
} from 'lucide-react';
import toast from 'react-hot-toast';
import { fetchSiteKitsAvailability } from '@/lib/siteKits';
import { useAuth } from '@/contexts/AuthContext';
import { resolveCategoryVisuals } from '@/components/dashboard/SiteKitCategoryCard';
import { useTranslation } from '@/i18n';

const ReportSiteKits = ({ projects = [] }) => {
  const { t } = useTranslation();
  const { can } = useAuth();
  const canExport = can('reports.export');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [siteKits, setSiteKits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [excelLoading, setExcelLoading] = useState(false);
  const tRef = useRef(t);
  tRef.current = t;

  const loadData = useCallback(async (isInitial = false) => {
    try {
      if (isInitial) setLoading(true);
      else setRefreshing(true);
      setFetchError(null);

      const data = await fetchSiteKitsAvailability(selectedProjectId || null);
      setSiteKits(data || []);
    } catch (error) {
      console.error('Error loading site kits report:', error);
      setFetchError(error?.message || tRef.current('reports.siteKits.loadFailed'));
      toast.error(tRef.current('reports.siteKits.loadFailed'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [selectedProjectId]);

  useEffect(() => {
    loadData(true);
  }, [loadData]);

  const filteredItems = useMemo(() => {
    let list = [];
    siteKits.forEach(cat => {
      if (selectedCategoryId !== 'all' && cat.category_id !== selectedCategoryId) {
        return;
      }
      (cat.items || []).forEach(item => {
        const isLimiting = item.is_mandatory && item.sets_possible === cat.complete_sets;
        list.push({
          ...item,
          category_id: cat.category_id,
          category_name: cat.category_name,
          category_complete_sets: cat.complete_sets,
          isLimiting
        });
      });
    });

    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter(i => 
        (i.bom_name && i.bom_name.toLowerCase().includes(q)) ||
        (i.part_number && i.part_number.toLowerCase().includes(q)) ||
        (i.category_name && i.category_name.toLowerCase().includes(q))
      );
    }

    return list;
  }, [siteKits, selectedCategoryId, searchTerm]);

  const handleExportExcel = async () => {
    if (!canExport) {
      toast.error(t('reports.export.permissionDeniedExcel'));
      return;
    }
    setExcelLoading(true);
    try {
      const { utils, writeFile } = await import('xlsx');
      const exportData = filteredItems.map((item, index) => ({
        [t('reports.export.colNo')]: index + 1,
        [t('reports.export.colEquipmentCategory')]: item.category_name,
        [t('reports.export.colPartNumber')]: item.part_number || '-',
        [t('reports.export.colBomItemName')]: item.bom_name,
        [t('reports.export.colQtyPerSite')]: item.qty_per_site,
        [t('reports.export.colUnit')]: item.unit || t('common.piece'),
        [t('reports.export.colCurrentStock')]: item.total_stock,
        [t('reports.export.colKitsPossible')]: item.sets_possible,
        [t('reports.export.colMissingForNextSet')]: item.missing_for_next_set || 0,
        [t('reports.export.colStatus')]: item.total_stock === 0 
          ? t('reports.siteKits.outOfStock') 
          : item.isLimiting 
          ? t('reports.siteKits.limitingStock') 
          : t('reports.siteKits.ready')
      }));

      const ws = utils.json_to_sheet(exportData);
      const wb = utils.book_new();
      utils.book_append_sheet(wb, ws, t('reports.export.sheetSiteKits'));

      const wscols = [
        { wch: 8 }, { wch: 25 }, { wch: 20 },
        { wch: 45 }, { wch: 18 }, { wch: 10 }, { wch: 22 },
        { wch: 18 }, { wch: 20 }, { wch: 20 }
      ];
      ws['!cols'] = wscols;

      const dateStr = new Date().toISOString().split('T')[0];
      writeFile(wb, `Site_Kits_BOM_Availability_Report_${dateStr}.xlsx`);
      toast.success(t('reports.export.excelSuccess'));
    } catch (err) {
      console.error('Export error:', err);
      toast.error(t('reports.export.excelFailed'));
    } finally {
      setExcelLoading(false);
    }
  };

  const handleExportPDF = async () => {
    if (!canExport) {
      toast.error(t('reports.export.permissionDeniedPdf'));
      return;
    }
    let toastId;
    try {
      setPdfLoading(true);
      toastId = toast.loading(t('reports.siteKits.generatingPdf'));

      const { SiteKitsReportPDF } = await import('@/lib/pdf-templates.jsx');
      const { pdf } = await import('@react-pdf/renderer');

      // Always export complete company-wide BOM readiness across all warehouses & all 6 categories,
      // regardless of on-screen project/category/search filters.
      const allSiteKits = await fetchSiteKitsAvailability(null);

      const doc = <SiteKitsReportPDF siteKits={allSiteKits || []} />;

      const blob = await pdf(doc).toBlob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().split('T')[0];
      a.download = `Site_Kits_BOM_Availability_Report_${dateStr}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);

      toast.success(t('reports.export.pdfSuccess'), { id: toastId });
    } catch (err) {
      console.error('Site Kits PDF Export Error:', err);
      toast.error(t('reports.export.pdfFailed'), toastId ? { id: toastId } : undefined);
    } finally {
      setPdfLoading(false);
    }
  };

  const pdfScopeHint = t(
    'reports.export.pdfScopeHint',
    'PDF exports the complete dataset across all warehouses'
  );
  const excelScopeHint = t(
    'reports.export.excelScopeHint',
    'Excel exports the {{count}} currently filtered record(s)',
    { count: filteredItems.length.toLocaleString() }
  );

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-200">
      <div className="flex flex-col gap-3 bg-card p-4 rounded-xl border border-border shadow-xs">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Button
              type="button"
              variant={selectedCategoryId === 'all' ? 'emerald' : 'outline'}
              size="sm"
              onClick={() => setSelectedCategoryId('all')}
              className="rounded-xl text-xs font-bold h-11 sm:h-9 cursor-pointer transition-all"
            >
              <Layers className="w-3.5 h-3.5 mr-1" aria-hidden="true" /> {t('reports.siteKits.allCategories', { count: siteKits.length, unit: siteKits.length === 1 ? t('reports.siteKits.category') : t('reports.siteKits.categories') })}
            </Button>

            {siteKits.map(cat => {
              const { Icon } = resolveCategoryVisuals(cat);
              const isSelected = selectedCategoryId === cat.category_id;
              return (
                <Button
                  key={cat.category_id}
                  type="button"
                  variant={isSelected ? 'emerald' : 'outline'}
                  size="sm"
                  onClick={() => setSelectedCategoryId(cat.category_id)}
                  className="rounded-xl text-xs font-bold h-11 sm:h-9 gap-1.5 cursor-pointer transition-all"
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{cat.category_name.split(' ')[0]}</span>
                  <span className="px-1.5 py-0.5 rounded-full text-xs bg-background/30 font-black">
                    {cat.complete_sets} {cat.complete_sets === 1 ? t('reports.siteKits.set') : t('reports.siteKits.sets')}
                  </span>
                </Button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-wrap lg:flex-nowrap">
            <label htmlFor="site-kits-warehouse-filter" className="sr-only">
              {t('reports.siteKits.warehouseFilter')}
            </label>
            <select
              id="site-kits-warehouse-filter"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              aria-label={t('reports.siteKits.warehouseFilter')}
              className="h-11 sm:h-9 rounded-xl px-3 text-base sm:text-xs bg-background border border-border/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring font-medium text-foreground cursor-pointer"
            >
              <option value="">{t('reports.siteKits.allWarehouses')}</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>
                  {p.location ? `${p.name} (${p.location})` : p.name}
                </option>
              ))}
            </select>

            <div className="relative min-w-[180px] flex-1 sm:flex-initial">
              <label htmlFor="site-kits-search-input" className="sr-only">
                {t('reports.siteKits.searchPlaceholder')}
              </label>
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
              <Input
                id="site-kits-search-input"
                type="text"
                placeholder={t('reports.siteKits.searchPlaceholder')}
                aria-label={t('reports.siteKits.searchPlaceholder')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-11 sm:h-9 pl-8 rounded-xl border-border/80 bg-background"
              />
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => loadData(false)}
              disabled={refreshing}
              className="h-11 sm:h-9 px-3 rounded-xl border-border/80 text-xs font-bold cursor-pointer"
              title={t('common.refresh')}
              aria-label={t('common.refresh')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-emerald-600' : ''}`} aria-hidden="true" />
            </Button>

            {canExport && (
              <>
                <Button
                  type="button"
                  onClick={handleExportPDF}
                  disabled={pdfLoading || loading}
                  variant="outline"
                  size="sm"
                  title={pdfScopeHint}
                  className="h-11 sm:h-9 px-3.5 rounded-xl font-semibold text-xs border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                >
                  <FileText className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                  <span>{pdfLoading ? t('reports.siteKits.generatingPdf') : t('reports.siteKits.exportPdf')}</span>
                </Button>

                <Button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={loading || excelLoading}
                  variant="emerald"
                  size="sm"
                  title={excelScopeHint}
                  className="h-11 sm:h-9 px-3.5 rounded-xl text-xs font-bold gap-1.5 shadow-xs cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{excelLoading ? t('reports.export.generatingExcel', 'Exporting...') : t('reports.siteKits.exportExcel')}</span>
                </Button>
              </>
            )}
          </div>
        </div>

        {canExport && (
          <p className="text-[11px] text-muted-foreground lg:text-right">
            {t(
              'reports.export.scopeSummary',
              'PDF: full dataset (all warehouses) · Excel: current filtered rows ({{count}})',
              { count: filteredItems.length.toLocaleString() }
            )}
          </p>
        )}
      </div>

      {loading ? (
        <div className="space-y-6" role="status" aria-live="polite" aria-label={t('common.loading', 'Loading...')}>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-28 rounded-xl border border-border/60" />
            ))}
          </div>
          <DataStateBanner state="loading" skeletonRows={5} />
        </div>
      ) : fetchError ? (
        <DataStateBanner
          state="error"
          title={t('reports.siteKits.loadFailed')}
          description={fetchError}
          onRetry={() => loadData(true)}
          retryLabel={t('common.retry')}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {siteKits.map(cat => {
              const { Icon } = resolveCategoryVisuals(cat);
              const isReady = cat.complete_sets > 0;

              return (
                <Card key={cat.category_id} className="rounded-xl border border-border bg-card shadow-xs">
                  <CardContent className="p-4 pt-4 sm:p-4 sm:pt-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-success/10 text-success border border-success/20 shrink-0">
                          <Icon className="w-4 h-4" aria-hidden="true" />
                        </div>
                        <span className="text-xs font-bold text-foreground truncate">{cat.category_name}</span>
                      </div>
                      <Badge variant={isReady ? 'success' : 'destructive'} className="font-black text-xs px-2.5 py-0.5 rounded-full shrink-0">
                        {cat.complete_sets} {cat.complete_sets === 1 ? t('reports.siteKits.set') : t('reports.siteKits.sets')}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground pt-1 border-t border-border/50">
                      {cat.bottlenecks && cat.bottlenecks.length > 0 ? (
                        <span className="text-warning font-medium">
                          {t('reports.siteKits.limitingPrefix', { name: cat.bottlenecks[0] })}
                        </span>
                      ) : (
                        <span className="text-success font-medium">
                          {t('reports.siteKits.readyForInstallation')}
                        </span>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
            <CardHeader className="border-b border-border/60 pb-3 px-6">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
                    <Layers className="w-4 h-4 text-success" aria-hidden="true" />
                    <span>{t('reports.siteKits.bomSpecsTitle')}</span>
                  </CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {t('reports.siteKits.bomSpecsSubtitle', { count: filteredItems.length, unit: filteredItems.length === 1 ? t('reports.record') : t('reports.records') })}
                  </p>
                </div>
              </div>
            </CardHeader>

            <CardContent className="p-0 sm:p-0">
              {filteredItems.length === 0 ? (
                <div className="p-6">
                  <DataStateBanner
                    state="empty"
                    icon={Layers}
                    title={t('reports.siteKits.noEquipment')}
                    className="border-0 bg-transparent py-8"
                  />
                </div>
              ) : (
                <Table className="text-xs">
                  <TableHeader className="bg-muted/70">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-12 text-center">{t('reports.siteKits.thNo')}</TableHead>
                      <TableHead>{t('reports.siteKits.thCategory')}</TableHead>
                      <TableHead>{t('reports.siteKits.thPartNumber')}</TableHead>
                      <TableHead>{t('reports.siteKits.thBomItemName')}</TableHead>
                      <TableHead className="text-center">{t('reports.siteKits.thPerSite')}</TableHead>
                      <TableHead className="text-center">{t('reports.siteKits.thActualStock')}</TableHead>
                      <TableHead className="text-center">{t('reports.siteKits.thKitsPossible')}</TableHead>
                      <TableHead className="text-center">{t('reports.siteKits.thMissingForNextSet')}</TableHead>
                      <TableHead className="text-center">{t('reports.siteKits.thStatus')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredItems.map((item, idx) => (
                      <TableRow
                        key={`${item.category_id || ''}-${item.part_number || ''}-${item.bom_name || ''}-${item.item_id || item.bom_item_id || idx}`}
                        className={item.isLimiting ? 'bg-amber-500/8 dark:bg-amber-500/15' : ''}
                      >
                        <TableCell className="text-center font-semibold text-muted-foreground">
                          {idx + 1}
                        </TableCell>
                        <TableCell className="font-bold text-foreground">
                          {item.category_name}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {item.part_number || '-'}
                        </TableCell>
                        <TableCell>
                          <div className="font-semibold text-foreground">{item.bom_name}</div>
                          <div className="text-xs text-muted-foreground">
                            {t('reports.siteKits.matchedInSystem', { name: item.db_matched_name })}
                          </div>
                        </TableCell>
                        <TableCell className="text-center font-bold text-foreground">
                          {item.qty_per_site} <span className="text-xs font-normal text-muted-foreground">{item.unit || t('common.piece')}</span>
                        </TableCell>
                        <TableCell className="text-center font-bold text-foreground">
                          <span className={item.total_stock === 0 ? 'text-destructive' : ''}>
                            {item.total_stock?.toLocaleString() || 0}
                          </span>
                        </TableCell>
                        <TableCell className="text-center font-black">
                          <span className={`px-2.5 py-1 rounded-lg ${
                            item.sets_possible === 0
                              ? 'bg-destructive/10 text-destructive'
                              : item.isLimiting
                              ? 'bg-warning/10 text-warning'
                              : 'bg-success/10 text-success'
                          }`}>
                            {item.sets_possible} {item.sets_possible === 1 ? t('reports.siteKits.set') : t('reports.siteKits.sets')}
                          </span>
                        </TableCell>
                        <TableCell className="text-center font-semibold text-muted-foreground">
                          {item.missing_for_next_set > 0 ? (
                            <span className="text-destructive font-bold">
                              +{item.missing_for_next_set} {item.unit || t('common.piece')}
                            </span>
                          ) : (
                            <span className="text-success font-medium">
                              {t('reports.siteKits.complete')}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {item.total_stock === 0 ? (
                            <Badge variant="destructive" className="text-xs font-bold">
                              {t('reports.siteKits.outOfStock')}
                            </Badge>
                          ) : item.isLimiting ? (
                            <Badge variant="warning" className="text-xs font-bold">
                              {t('reports.siteKits.limitingStock')}
                            </Badge>
                          ) : (
                            <Badge variant="success" className="text-xs font-bold">
                              {t('reports.siteKits.ready')}
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};

export default ReportSiteKits;
