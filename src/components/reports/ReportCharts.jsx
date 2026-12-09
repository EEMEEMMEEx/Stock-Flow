import { useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts';
import { BarChart3, PieChart as PieChartIcon, TrendingUp } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { useTranslation } from '@/i18n';

const LIGHT_COLORS = ['#0284c7', '#0d9488', '#d97706', '#4f46e5', '#0369a1', '#059669', '#475569'];
const DARK_COLORS = ['#38bdf8', '#2dd4bf', '#fbbf24', '#818cf8', '#60a5fa', '#34d399', '#94a3b8'];

const formatCompactAxis = (val) => {
  const num = Number(val) || 0;
  if (Math.abs(num) >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  if (Math.abs(num) >= 1_000) {
    return `${(num / 1_000).toFixed(num % 1_000 === 0 ? 0 : 1)}k`;
  }
  return num.toLocaleString();
};

const CustomTooltip = ({ active, payload, label }) => {
  if (active && payload && payload.length) {
    const displayLabel = payload[0]?.payload?.fullName || payload[0]?.name || label;
    return (
      <div className="bg-popover border border-border p-2.5 rounded-lg shadow-sm text-xs space-y-1 max-w-xs">
        <p className="font-semibold text-popover-foreground break-words">{displayLabel}</p>
        {payload.map((entry, index) => (
          <p key={`item-${index}`} className="flex items-center gap-2 text-popover-foreground">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: entry.color || entry.payload?.color }}
            />
            <span className="text-muted-foreground">{entry.name}:</span>
            <span className="font-bold tabular-nums">{Number(entry.value).toLocaleString()}</span>
          </p>
        ))}
      </div>
    );
  }
  return null;
};

const ReportCharts = ({ activeTab, reportData = [] }) => {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  const palette = isDark ? DARK_COLORS : LIGHT_COLORS;
  const chartTextColor = isDark ? '#cbd5e1' : '#475569';
  const gridColor = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.06)';

  // Process data for Project Breakdown Chart
  const projectChartData = useMemo(() => {
    const projectMap = {};

    reportData.forEach((row) => {
      let pName = '';
      let qty = 0;

      if (activeTab === 'stock_in') {
        pName = row.projects?.name || t('reports.charts.unassignedProject');
        qty = Number(row.quantity) || 0;
      } else if (activeTab === 'withdrawals') {
        pName = row.projects?.name || t('reports.charts.unassignedProject');
        qty = Number(row.deducted_quantity !== undefined ? row.deducted_quantity : row.quantity) || 0;
      } else if (activeTab === 'balance') {
        pName = row.project_name || t('reports.charts.unassignedProject');
        qty = Number(row.balance) || 0;
      }

      if (!projectMap[pName]) {
        projectMap[pName] = 0;
      }
      projectMap[pName] += qty;
    });

    return Object.keys(projectMap)
      .map((key) => ({
        name: key.length > 15 ? `${key.substring(0, 15)}...` : key,
        fullName: key,
        value: projectMap[key]
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [reportData, activeTab, t]);

  // Process data for Status / Breakdown Pie Chart
  const statusPieData = useMemo(() => {
    if (activeTab === 'withdrawals') {
      let approvedCount = 0;
      let completedCount = 0;
      let pendingCount = 0;
      let rejectedCount = 0;
      let shortageCount = 0;

      reportData.forEach((row) => {
        if (row.has_shortage) {
          shortageCount++;
        } else if (row.status === 'approved') {
          approvedCount++;
        } else if (row.status === 'completed') {
          completedCount++;
        } else if (row.status === 'pending') {
          pendingCount++;
        } else if (row.status === 'rejected') {
          rejectedCount++;
        }
      });

      return [
        { name: t('reports.charts.approved'), value: approvedCount, color: isDark ? '#34d399' : '#059669' },
        { name: t('reports.charts.completed'), value: completedCount, color: isDark ? '#60a5fa' : '#2563eb' },
        { name: t('reports.charts.pending'), value: pendingCount, color: isDark ? '#fbbf24' : '#d97706' },
        { name: t('reports.charts.shortage'), value: shortageCount, color: isDark ? '#fb923c' : '#ea580c' },
        { name: t('reports.charts.rejected'), value: rejectedCount, color: isDark ? '#f87171' : '#dc2626' }
      ].filter((d) => d.value > 0);
    } else if (activeTab === 'balance') {
      let normalCount = 0;
      let lowCount = 0;

      reportData.forEach((row) => {
        if ((Number(row.balance) || 0) <= 0) lowCount++;
        else normalCount++;
      });

      return [
        { name: t('reports.charts.inStock'), value: normalCount, color: isDark ? '#34d399' : '#059669' },
        { name: t('reports.charts.lowOrZeroStock'), value: lowCount, color: isDark ? '#f87171' : '#dc2626' }
      ].filter((d) => d.value > 0);
    } else {
      // Stock In supplier breakdown: sort descending and group tail beyond top 5 into "Other"
      const supplierMap = {};
      reportData.forEach((row) => {
        const sup = row.supplier || t('reports.charts.unspecifiedSupplier');
        supplierMap[sup] = (supplierMap[sup] || 0) + (Number(row.quantity) || 0);
      });
      const sortedSuppliers = Object.entries(supplierMap)
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value);

      const topSuppliers = sortedSuppliers.slice(0, 5);
      const tailTotal = sortedSuppliers.slice(5).reduce((sum, item) => sum + item.value, 0);
      if (tailTotal > 0) {
        topSuppliers.push({
          name: t('reports.charts.otherSuppliers', 'Other'),
          value: tailTotal,
        });
      }

      return topSuppliers.map((item, idx) => ({
        ...item,
        fullName: item.name,
        color: palette[idx % palette.length],
      }));
    }
  }, [reportData, activeTab, t, isDark, palette]);

  if (reportData.length === 0) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      {/* Chart 1: Project Distribution Bar Chart */}
      <Card className="lg:col-span-2 border border-border/60 shadow-xs">
        <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-primary" />
            <span>
              {activeTab === 'stock_in'
                ? t('reports.charts.stockInByProject')
                : activeTab === 'withdrawals'
                ? t('reports.charts.withdrawalsByProject')
                : t('reports.charts.balanceByProject')}
            </span>
          </CardTitle>
          <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
            <TrendingUp className="w-3 h-3 text-emerald-500" /> {t('reports.charts.quantity')}
          </span>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {/* Screen Reader Fallback Data Table */}
          <div className="sr-only">
            <table>
              <caption>
                {activeTab === 'stock_in'
                  ? t('reports.charts.stockInByProject')
                  : activeTab === 'withdrawals'
                  ? t('reports.charts.withdrawalsByProject')
                  : t('reports.charts.balanceByProject')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t('common.name', 'Name')}</th>
                  <th scope="col">{t('reports.charts.quantity')}</th>
                </tr>
              </thead>
              <tbody>
                {projectChartData.map((row) => (
                  <tr key={row.fullName}>
                    <th scope="row">{row.fullName}</th>
                    <td>{row.value.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="h-[220px] w-full mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projectChartData} margin={{ top: 10, right: 12, left: 4, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  dataKey="name"
                  stroke={chartTextColor}
                  fontSize={11}
                  tickLine={false}
                  interval={0}
                  angle={-15}
                  textAnchor="end"
                />
                <YAxis
                  stroke={chartTextColor}
                  fontSize={11}
                  tickLine={false}
                  width={48}
                  tickFormatter={formatCompactAxis}
                />
                <Tooltip content={<CustomTooltip />} />
                <Bar
                  dataKey="value"
                  name={activeTab === 'stock_in' ? t('reports.charts.stockIn') : activeTab === 'withdrawals' ? t('reports.charts.withdrawals') : t('reports.charts.balance')}
                  fill={
                    activeTab === 'stock_in'
                      ? (isDark ? '#34d399' : '#059669')
                      : activeTab === 'withdrawals'
                      ? (isDark ? '#fbbf24' : '#d97706')
                      : (isDark ? '#60a5fa' : '#2563eb')
                  }
                  radius={[6, 6, 0, 0]}
                  maxBarSize={45}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* Chart 2: Status / Breakdown Pie Chart */}
      <Card className="border border-border/60 shadow-xs">
        <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-sm font-bold flex items-center gap-2">
            <PieChartIcon className="w-4 h-4 text-primary" />
            <span>
              {activeTab === 'stock_in'
                ? t('reports.charts.supplierDistribution')
                : activeTab === 'withdrawals'
                ? t('reports.charts.withdrawalStatusBreakdown')
                : t('reports.charts.inventoryStatusBreakdown')}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          {/* Screen Reader Fallback Data Table */}
          <div className="sr-only">
            <table>
              <caption>
                {activeTab === 'stock_in'
                  ? t('reports.charts.supplierDistribution')
                  : activeTab === 'withdrawals'
                  ? t('reports.charts.withdrawalStatusBreakdown')
                  : t('reports.charts.inventoryStatusBreakdown')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t('common.name', 'Name')}</th>
                  <th scope="col">{t('reports.charts.quantity')}</th>
                </tr>
              </thead>
              <tbody>
                {statusPieData.map((row) => (
                  <tr key={row.name}>
                    <th scope="row">{row.name}</th>
                    <td>{row.value.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="h-[220px] w-full flex items-center justify-center">
            {statusPieData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusPieData}
                    cx="50%"
                    cy="45%"
                    innerRadius={45}
                    outerRadius={70}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {statusPieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color || palette[index % palette.length]} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} />
                  <Legend
                    layout="horizontal"
                    verticalAlign="bottom"
                    align="center"
                    wrapperStyle={{ fontSize: '11px', paddingTop: '10px', color: chartTextColor }}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="text-xs text-muted-foreground">{t('reports.charts.noData')}</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default ReportCharts;
