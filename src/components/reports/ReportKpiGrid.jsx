import React from 'react';
import {
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  Layers,
  AlertTriangle,
  FolderKanban,
} from 'lucide-react';
import KpiSummaryGrid from '@/components/data-display/KpiSummaryGrid';
import { useTranslation } from '@/i18n';

const ReportKpiGrid = ({ activeTab, reportData = [], projects = [], selectedProjectId = '' }) => {
  const { t } = useTranslation();

  const metrics = React.useMemo(() => {
    const totalItems = reportData.length;
    let stockInTotal = 0;
    let stockOutTotal = 0;
    let balanceTotal = 0;
    let shortageCount = 0;
    let pendingCount = 0;

    if (activeTab === 'stock_in') {
      reportData.forEach((row) => {
        stockInTotal += Number(row.quantity) || 0;
      });
    } else if (activeTab === 'withdrawals') {
      reportData.forEach((row) => {
        stockOutTotal +=
          Number(row.deducted_quantity !== undefined ? row.deducted_quantity : row.quantity) || 0;
        if (row.has_shortage || (row.shortage_quantity && Number(row.shortage_quantity) > 0)) {
          shortageCount++;
        }
        if (row.status === 'pending') pendingCount++;
      });
    } else if (activeTab === 'balance') {
      reportData.forEach((row) => {
        stockInTotal += Number(row.total_in) || 0;
        stockOutTotal += Number(row.total_out) || 0;
        balanceTotal += Number(row.balance) || 0;
        if ((Number(row.balance) || 0) <= 0) shortageCount++;
      });
    }

    const selectedProject = projects.find((p) => p.id === selectedProjectId);
    const projectName = selectedProject ? selectedProject.name : t('reports.kpi.allProjects');

    return {
      totalItems,
      stockInTotal,
      stockOutTotal,
      balanceTotal,
      shortageCount,
      pendingCount,
      projectName,
    };
  }, [activeTab, reportData, projects, selectedProjectId, t]);

  const kpiItems = React.useMemo(() => {
    const stockInValue =
      activeTab === 'withdrawals'
        ? '-'
        : `${metrics.stockInTotal.toLocaleString()} ${
            metrics.stockInTotal === 1 ? t('reports.kpi.unit') : t('reports.kpi.units')
          }`;

    const stockOutValue =
      activeTab === 'stock_in'
        ? '-'
        : `${metrics.stockOutTotal.toLocaleString()} ${
            metrics.stockOutTotal === 1 ? t('reports.kpi.unit') : t('reports.kpi.units')
          }`;

    const balanceValue =
      activeTab === 'balance'
        ? `${metrics.balanceTotal.toLocaleString()} ${
            metrics.balanceTotal === 1 ? t('reports.kpi.unit') : t('reports.kpi.units')
          }`
        : t('reports.kpi.seeBalanceTab');

    return [
      {
        id: 'total_records',
        label: t('reports.kpi.totalRecords'),
        value: `${metrics.totalItems.toLocaleString()} ${
          metrics.totalItems === 1 ? t('reports.record') : t('reports.records')
        }`,
        hint: t('reports.kpi.scope', { name: metrics.projectName }),
        icon: Package,
        tone: 'info',
      },
      {
        id: 'stock_in',
        label: t('reports.kpi.totalStockIn'),
        value: stockInValue,
        hint:
          activeTab === 'stock_in'
            ? t('reports.kpi.filteredTotal')
            : t('reports.kpi.cumulativeStockIn'),
        icon: ArrowDownToLine,
        tone: 'success',
      },
      {
        id: 'stock_out',
        label: t('reports.kpi.totalStockOut'),
        value: stockOutValue,
        hint:
          activeTab === 'withdrawals'
            ? t('reports.kpi.actualStockDeducted')
            : t('reports.kpi.cumulativeDispatched'),
        icon: ArrowUpFromLine,
        tone: 'warning',
      },
      {
        id: 'balance',
        label: t('reports.kpi.currentBalance'),
        value: balanceValue,
        hint:
          activeTab === 'balance'
            ? t('reports.kpi.availableInventory')
            : t('reports.kpi.selectTab3'),
        icon: Layers,
        tone: 'info',
      },
      {
        id: 'shortage',
        label:
          activeTab === 'withdrawals'
            ? t('reports.kpi.shortages')
            : t('reports.kpi.lowStockWarnings'),
        value: `${metrics.shortageCount.toLocaleString()} ${
          metrics.shortageCount === 1 ? t('reports.record') : t('reports.records')
        }`,
        hint:
          activeTab === 'withdrawals'
            ? metrics.pendingCount === 1
              ? t('reports.kpi.pendingRecord', { count: metrics.pendingCount })
              : t('reports.kpi.pendingRecords', { count: metrics.pendingCount })
            : t('reports.kpi.itemsZeroOrLow'),
        icon: AlertTriangle,
        tone: metrics.shortageCount > 0 ? 'danger' : 'neutral',
      },
      {
        id: 'scope',
        label: t('reports.kpi.selectedProject'),
        value: metrics.projectName,
        hint:
          projects.length === 1
            ? t('reports.kpi.totalProjectInSystem', { count: projects.length })
            : t('reports.kpi.totalProjectsInSystem', { count: projects.length }),
        icon: FolderKanban,
        tone: 'neutral',
      },
    ];
  }, [activeTab, metrics, projects.length, t]);

  return (
    <KpiSummaryGrid
      items={kpiItems}
      columnsClassName="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
    />
  );
};

export default ReportKpiGrid;
