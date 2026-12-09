import { useMemo } from 'react';
import KpiSummaryGrid from '@/components/data-display/KpiSummaryGrid';
import { ClipboardList, CheckCircle2, PackageCheck, XCircle, AlertTriangle } from 'lucide-react';
import { useTranslation } from '@/i18n';

const HistoryKpiGrid = ({ historyData = [] }) => {
  const { t } = useTranslation();

  const items = useMemo(() => {
    let total = historyData.length;
    let approved = 0;
    let completed = 0;
    let rejected = 0;
    let shortages = 0;

    historyData.forEach((item) => {
      if (item.status === 'approved') approved++;
      if (item.status === 'completed') completed++;
      if (item.status === 'rejected') rejected++;
      if (
        item.has_shortage ||
        item.is_shortage_override ||
        (item.withdrawal_items && item.withdrawal_items.some((i) => (i.shortage_quantity || 0) > 0))
      ) {
        shortages++;
      }
    });

    const formatCount = (count) =>
      `${count.toLocaleString()} ${count === 1 ? t('history.orderWord_one', 'order') : t('history.orderWord_other', 'orders')}`;

    return [
      {
        id: 'total',
        label: t('history.kpis.totalTransactions', 'Total History Requests'),
        value: formatCount(total),
        hint: t('history.kpiAllRecords', 'All historical records in system'),
        icon: ClipboardList,
        tone: 'info',
      },
      {
        id: 'approved',
        label: t('history.kpis.approved', 'Approved (Pending Pickup)'),
        value: formatCount(approved),
        hint: t('history.kpiApprovedSubtext', 'Approved requests ready for handover'),
        icon: CheckCircle2,
        tone: 'primary',
      },
      {
        id: 'completed',
        label: t('history.kpis.completed', 'Completed'),
        value: formatCount(completed),
        hint: t('history.kpiCompletedSubtext', 'Items verified and received'),
        icon: PackageCheck,
        tone: 'success',
      },
      {
        id: 'rejected',
        label: t('history.kpis.rejected', 'Rejected'),
        value: formatCount(rejected),
        hint: t('history.kpiRejectedSubtext', 'Requests rejected by admin'),
        icon: XCircle,
        tone: 'danger',
      },
      {
        id: 'shortages',
        label: t('history.shortages', 'Shortages'),
        value: formatCount(shortages),
        hint: shortages > 0
          ? t('history.kpiShortageActive', 'Items partially fulfilled or pending delivery')
          : t('history.kpiShortageNone', 'No pending shortages'),
        icon: AlertTriangle,
        tone: shortages > 0 ? 'warning' : 'neutral',
      },
    ];
  }, [historyData, t]);

  return (
    <KpiSummaryGrid
      items={items}
      columnsClassName="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
    />
  );
};

export default HistoryKpiGrid;
