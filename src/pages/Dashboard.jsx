import { useEffect, useState, useCallback, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { 
  Package, FolderKanban, ArrowUpFromLine, AlertCircle, 
  CheckCircle2, RefreshCw, BarChart3, 
  Building2 
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { format } from 'date-fns';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, 
  Tooltip as RechartsTooltip, Legend, ResponsiveContainer 
} from 'recharts';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import { useTheme } from '@/components/theme-provider';
import { useTranslation } from '@/i18n';
import DashboardStatCard from '@/components/dashboard/DashboardStatCard';
import SiteKitAvailabilityCards from '@/components/dashboard/SiteKitAvailabilityCards';
import { fetchSiteKitsAvailability } from '@/lib/siteKits';
import StatusBadge from '@/components/ui/StatusBadge';

// Custom Rotated & Truncated X-Axis Tick Component
const CustomXAxisTick = ({ x, y, payload, isItemMode, theme }) => {
  if (!payload || payload.value === undefined) return null;
  const val = String(payload.value);

  if (isItemMode) {
    return (
      <g transform={`translate(${x},${y})`}>
        <text
          x={0}
          y={0}
          dy={12}
          textAnchor="end"
          fill={theme.tick}
          fontSize={11}
          fontWeight={500}
          transform="rotate(-30)"
          className="select-none"
        >
          {val}
        </text>
      </g>
    );
  }

  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={0}
        y={0}
        dy={14}
        textAnchor="middle"
        fill={theme.tick}
        fontSize={11}
        fontWeight={500}
        className="select-none"
      >
        {val}
      </text>
    </g>
  );
};

const Dashboard = () => {
  const { resolvedTheme } = useTheme();
  const { t } = useTranslation();
  
  const [stats, setStats] = useState({
    projectCount: 0,
    logicalProjectCount: 0,
    itemCount: 0,
    pendingCount: 0,
    todayWithdrawals: 0,
    totalStockUnits: 0,
  });
  
  const [recentActivity, setRecentActivity] = useState([]);
  const [stockByProjects, setStockByProjects] = useState([]);
  const [topItemsStock, setTopItemsStock] = useState([]);
  const [siteKits, setSiteKits] = useState([]);
  const [chartViewMode, setChartViewMode] = useState('project'); // 'project' | 'item'
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [realtimeStatus, setRealtimeStatus] = useState('connecting'); // 'connecting' | 'connected' | 'disconnected'

  const fetchDashboardData = useCallback(async (isInitial = false) => {
    try {
      if (isInitial) setLoading(true);
      else setRefreshing(true);
      setFetchError(null);

      const today = new Date().toISOString().split('T')[0];

      // Concurrent parallel query execution
      const [
        { data: pData, error: projErr },
        { count: itemCount, error: itemErr },
        { count: pendingCount, error: pendingErr },
        { count: todayWithdrawals, error: todayErr },
        { data: balanceData, error: balanceErr },
        { data: activityData, error: activityErr }
      ] = await Promise.all([
        supabase.from('projects').select('id, name, project_code, location, status').eq('status', 'active'),
        supabase.from('items').select('*', { count: 'exact', head: true }),
        supabase.from('withdrawal_orders').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('withdrawal_orders').select('*', { count: 'exact', head: true }).gte('requested_at', today),
        supabase.from('stock_balance').select('project_id, item_id, balance'),
        supabase.from('withdrawal_orders')
          .select('*, projects(name), profiles!withdrawal_orders_requested_by_fkey(full_name), withdrawal_items(items(name))')
          .order('requested_at', { ascending: false })
          .limit(6)
      ]);

      const firstError = projErr || itemErr || pendingErr || todayErr || balanceErr || activityErr;
      if (firstError) {
        setFetchError({ message: firstError.message || '' });
      }

      const activeProjects = pData || [];
      const activeProjectIds = new Set(activeProjects.map(p => p.id));
      
      // Calculate logical project count (unique canonical names/codes)
      const logicalProjectNames = new Set(activeProjects.map(p => (p.name || '').trim().toLowerCase()));

      // Filter stock balance to ONLY active projects
      const activeStockBalances = (balanceData || []).filter(b => activeProjectIds.has(b.project_id));
      const totalUnits = activeStockBalances.reduce((sum, b) => sum + (Number(b.balance) || 0), 0);

      // Process Stock by Project
      const projectStockMap = new Map();
      activeProjects.forEach(p => {
        const label = p.location ? `${p.name} (${p.location})` : p.name;
        const short = p.location || p.name;
        const shortTruncated = short.length > 16 ? `${short.slice(0, 15)}…` : short;
        projectStockMap.set(p.id, {
          projectId: p.id,
          name: label,
          fullName: label,
          shortName: shortTruncated,
          total_in: 0,
          total_out: 0,
          balance: 0,
          itemCount: 0
        });
      });

      activeStockBalances.forEach(b => {
        const group = projectStockMap.get(b.project_id);
        if (group) {
          group.total_in += (Number(b.total_in) || 0);
          group.total_out += (Number(b.total_out) || 0);
          group.balance += (Number(b.balance) || 0);
          if ((Number(b.balance) || 0) > 0) group.itemCount += 1;
        }
      });

      setStockByProjects(Array.from(projectStockMap.values()));

      // Process Top 10 Items by Balance
      const itemStockAgg = new Map();
      activeStockBalances.forEach(b => {
        if (!itemStockAgg.has(b.item_id)) {
          itemStockAgg.set(b.item_id, {
            item_id: b.item_id,
            item_name: b.item_name || 'Item',
            unit: b.unit || 'ชิ้น',
            total_in: 0,
            total_out: 0,
            balance: 0
          });
        }
        const itemAgg = itemStockAgg.get(b.item_id);
        itemAgg.total_in += (Number(b.total_in) || 0);
        itemAgg.total_out += (Number(b.total_out) || 0);
        itemAgg.balance += (Number(b.balance) || 0);
      });

      const topItems = Array.from(itemStockAgg.values())
        .sort((a, b) => b.balance - a.balance)
        .slice(0, 10)
        .map(item => {
          const raw = item.item_name || 'Item';
          const truncated = raw.length > 15 ? `${raw.slice(0, 14)}…` : raw;
          return {
            ...item,
            fullName: raw,
            shortName: truncated
          };
        });

      setTopItemsStock(topItems);

      setStats({
        projectCount: activeProjects.length,
        logicalProjectCount: logicalProjectNames.size,
        itemCount: itemCount || 0,
        pendingCount: pendingCount || 0,
        todayWithdrawals: todayWithdrawals || 0,
        totalStockUnits: totalUnits,
      });

      setRecentActivity(activityData || []);

      // 7. Fetch Site Kits BOM Availability
      const kitsData = await fetchSiteKitsAvailability();
      setSiteKits(kitsData || []);

    } catch (error) {
      console.error('Dashboard fetch error:', error);
      setFetchError({ message: error?.message || '' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // Initial Load + Auto Realtime Synchronization
  useEffect(() => {
    fetchDashboardData(true);

    // Debounced Realtime trigger to prevent fetch floods
    let debounceTimer = null;
    const triggerDebouncedFetch = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchDashboardData(false);
      }, 400);
    };

    // Set up Realtime subscriptions for live dashboard sync
    const channel = supabase
      .channel('dashboard-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'projects' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'withdrawal_orders' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_in_orders' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_transactions' }, triggerDebouncedFetch)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'site_bom_templates' }, triggerDebouncedFetch)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('connected');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setRealtimeStatus('disconnected');
        } else {
          setRealtimeStatus('connecting');
        }
      });

    // Also auto-refresh when tab gains focus
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        fetchDashboardData(false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchDashboardData]);

  // Prioritized KPI Stat Cards Configuration (Memoized to prevent unnecessary re-renders)
  const statCards = useMemo(() => [
    {
      id: 'pending',
      label: t('dashboard.pendingWithdrawals', 'Pending Approvals'),
      value: stats.pendingCount,
      subtext: t('dashboard.pendingWithdrawalsSubtext', 'Requests awaiting review'),
      icon: AlertCircle,
      tone: 'warning',
      href: '/withdrawals',
      permission: 'withdrawals.view'
    },
    {
      id: 'projects',
      label: t('nav.projects'),
      value: stats.projectCount,
      subtext: t('dashboard.projectsSubtext', { logicalCount: stats.logicalProjectCount, count: stats.projectCount }),
      icon: FolderKanban,
      tone: 'info',
      href: '/projects',
      permission: 'projects.view'
    },
    {
      id: 'items',
      label: t('nav.items'),
      value: stats.itemCount,
      subtext: t('dashboard.itemsSubtext', { count: stats.totalStockUnits.toLocaleString() }),
      icon: Package,
      tone: 'indigo',
      href: '/items',
      permission: 'items.view'
    },
    {
      id: 'today_withdrawals',
      label: t('dashboard.recentMovements', "Today's Withdrawals"),
      value: stats.todayWithdrawals,
      subtext: t('dashboard.withdrawalsSubtext', 'Withdrawals today'),
      icon: ArrowUpFromLine,
      tone: 'success',
      href: '/withdrawals',
      permission: 'withdrawals.view'
    },
  ], [t, stats.pendingCount, stats.projectCount, stats.logicalProjectCount, stats.itemCount, stats.totalStockUnits, stats.todayWithdrawals]);



  const chartTheme = useMemo(() => (
    resolvedTheme === 'dark'
      ? {
          grid: '#334155',
          tick: '#94a3b8',
          cursor: 'rgba(99, 102, 241, 0.12)',
          tooltipBackground: '#1e293b',
          tooltipBorder: '#334155',
          tooltipText: '#f8fafc',
          tooltipShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.3), 0 4px 6px -4px rgba(0, 0, 0, 0.3)',
        }
      : {
          grid: '#f1f5f9',
          tick: '#64748b',
          cursor: 'rgba(241, 245, 249, 0.8)',
          tooltipBackground: '#ffffff',
          tooltipBorder: '#e2e8f0',
          tooltipText: '#0f172a',
          tooltipShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.07), 0 2px 4px -2px rgba(0, 0, 0, 0.05)',
        }
  ), [resolvedTheme]);

  const currentChartData = useMemo(() => (
    chartViewMode === 'project' ? stockByProjects : topItemsStock
  ), [chartViewMode, stockByProjects, topItemsStock]);

  const liveStatus = useMemo(() => {
    if (fetchError) {
      return {
        dotClass: 'bg-destructive',
        label: t('common.error', 'Error'),
      };
    }
    if (loading || refreshing || realtimeStatus === 'connecting') {
      return {
        dotClass: 'bg-amber-500 motion-safe:animate-pulse',
        label: t('dashboard.syncing', 'Syncing...'),
      };
    }
    if (realtimeStatus === 'connected') {
      return {
        dotClass: 'bg-emerald-500',
        label: t('settings.system.connected', 'Connected'),
      };
    }
    return {
      dotClass: 'bg-muted-foreground/60',
      label: t('dashboard.statusDisconnected', 'Disconnected'),
    };
  }, [fetchError, loading, refreshing, realtimeStatus, t]);

  if (loading) {
    return (
      <div className="space-y-8" role="status" aria-live="polite" aria-label={t('common.loading', 'Loading...')}>
        <div>
          <Skeleton className="h-10 w-[200px] max-w-full" />
          <Skeleton className="h-4 w-full max-w-[350px] mt-2" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {[1,2,3,4].map(i => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Skeleton className="lg:col-span-8 h-[450px] rounded-xl" />
          <Skeleton className="lg:col-span-4 h-[450px] rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12 animate-in fade-in-50 duration-200">
      
      {/* Header with Live Status & Manual Refresh */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <span>{t('dashboard.title', 'Dashboard')}</span>
            <span
              className={`inline-flex h-2 w-2 rounded-full ${liveStatus.dotClass}`}
              title={liveStatus.label}
              aria-label={liveStatus.label}
            />
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            {t('dashboard.subtitle')}
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => fetchDashboardData(false)}
          disabled={refreshing}
          className="rounded-lg h-11 sm:h-9 px-3 gap-2 text-xs font-medium border-border hover:bg-accent cursor-pointer shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-emerald-600' : ''}`} aria-hidden="true" />
          <span>{refreshing ? t('dashboard.syncingData', 'Syncing...') : t('dashboard.refreshData', 'Refresh Data')}</span>
        </Button>
      </div>

      {fetchError && (
        <DataStateBanner
          state="error"
          title={t('common.errorLoadData')}
          description={fetchError.message || undefined}
          onRetry={() => fetchDashboardData(false)}
          retryLabel={t('common.retry')}
        />
      )}

      {/* Real-time Site Installation Kits Availability (BOM) */}
      <SiteKitAvailabilityCards siteKits={siteKits} loading={loading} onRefresh={() => fetchDashboardData(false)} />

      {/* Redesigned Actionable KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-6">
        {statCards.map((stat) => (
          <DashboardStatCard
            key={stat.id}
            label={stat.label}
            value={stat.value}
            subtext={stat.subtext}
            icon={stat.icon}
            tone={stat.tone}
            href={stat.href}
            permission={stat.permission}
            loading={loading}
            error={Boolean(fetchError)}
          />
        ))}
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Stock Balance Chart (8 columns wide) */}
        <Tabs value={chartViewMode} onValueChange={setChartViewMode} className="lg:col-span-8 flex flex-col">
        <Card className="flex-1 flex flex-col rounded-xl bg-card border border-border shadow-xs">
          <CardHeader className="border-b border-border/40 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-0.5">
              <CardTitle className="text-sm font-semibold tracking-tight text-foreground flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
                <span>
                  {chartViewMode === 'project' 
                    ? t('dashboard.stockBalanceByProject', 'Stock Balance by Active Project') 
                    : t('dashboard.top10Items', 'Top 10 Items by Stock Balance')}
                </span>
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                {chartViewMode === 'project' 
                  ? t('dashboard.showingProjectDesc', { count: stockByProjects.length, defaultValue: `Showing total in, total out, and balance across ${stockByProjects.length} storage locations` })
                  : t('dashboard.showingItemDesc', 'Showing total in, total out, and balance by item (hover for full name)')}
              </p>
            </div>

            {/* Canonical Radix Tabs View Mode Toggle */}
            <TabsList
              aria-label={t('dashboard.viewMode', 'Chart View Mode')}
              className="shrink-0 self-start sm:self-auto"
            >
              <TabsTrigger
                value="project"
                className="min-h-[44px] sm:min-h-[32px] px-3.5 sm:px-3 text-xs font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
              >
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('dashboard.byProject', 'By Project')}</span>
              </TabsTrigger>
              <TabsTrigger
                value="item"
                className="min-h-[44px] sm:min-h-[32px] px-3.5 sm:px-3 text-xs font-semibold data-[state=active]:bg-primary data-[state=active]:text-primary-foreground"
              >
                <Package className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('dashboard.topItems', 'Top Items')}</span>
              </TabsTrigger>
            </TabsList>
          </CardHeader>

          <CardContent className="flex-1 pt-6 sm:pt-6">
            <TabsContent value={chartViewMode} className="mt-0">
            {/* Screen Reader Fallback Data Table */}
            <div className="sr-only">
              <table>
                <caption>{chartViewMode === 'project' ? t('dashboard.stockBalanceByProject', 'Stock Balance by Project') : t('dashboard.top10Items', 'Top 10 Most Withdrawn Items')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('common.name', 'Name')}</th>
                    <th scope="col">{t('dashboard.totalIn', 'Total In')}</th>
                    <th scope="col">{t('dashboard.totalOut', 'Total Out')}</th>
                    <th scope="col">{t('dashboard.balance', 'Balance')}</th>
                  </tr>
                </thead>
                <tbody>
                  {currentChartData.map((d, i) => (
                    <tr key={i}>
                      <td>{d.fullName || d.name}</td>
                      <td>{d.total_in}</td>
                      <td>{d.total_out}</td>
                      <td>{d.balance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {currentChartData.length > 0 ? (
              <div
                role="img"
                aria-label={chartViewMode === 'project' ? t('dashboard.showingProjectDesc', 'Chart showing stock balance by project') : t('dashboard.showingItemDesc', 'Chart showing top withdrawn items')}
                className="h-[380px] w-full"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={currentChartData}
                    margin={{ 
                      top: 10, 
                      right: 10, 
                      left: -15, 
                      bottom: chartViewMode === 'item' ? 48 : 22 
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartTheme.grid} />
                    <XAxis 
                      dataKey="shortName" 
                      axisLine={false} 
                      tickLine={false} 
                      interval={0}
                      tick={<CustomXAxisTick isItemMode={chartViewMode === 'item'} theme={chartTheme} />}
                    />
                    <YAxis 
                      axisLine={false} 
                      tickLine={false} 
                      tick={{ fill: chartTheme.tick, fontSize: 11 }}
                    />
                    <RechartsTooltip 
                      cursor={{ fill: chartTheme.cursor }}
                      contentStyle={{ 
                        backgroundColor: chartTheme.tooltipBackground, 
                        color: chartTheme.tooltipText, 
                        borderRadius: '8px', 
                        border: `1px solid ${chartTheme.tooltipBorder}`, 
                        boxShadow: chartTheme.tooltipShadow, 
                        fontSize: '12px',
                        padding: '10px 14px'
                      }}
                      labelStyle={{ color: chartTheme.tooltipText, fontWeight: 'bold', marginBottom: '6px', maxWidth: '320px', wordBreak: 'break-word' }}
                      labelFormatter={(_, payload) => {
                        if (payload && payload.length > 0 && payload[0]?.payload) {
                          const p = payload[0].payload;
                          return p.fullName || p.name || p.item_name || '-';
                        }
                        return '';
                      }}
                      formatter={(val, name) => [`${Number(val).toLocaleString()} ${Number(val) === 1 ? t('dashboard.unit', 'unit') : t('dashboard.units', 'units')}`, name]}
                    />
                    <Legend wrapperStyle={{ paddingTop: chartViewMode === 'item' ? '24px' : '15px', fontSize: '12px' }} />
                    <Bar dataKey="total_in" name={t('dashboard.totalIn', 'Total In')} fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="total_out" name={t('dashboard.totalOut', 'Total Out')} fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={28} />
                    <Bar dataKey="balance" name={t('dashboard.balance', 'Balance')} fill="#0284c7" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : fetchError ? (
              <DataStateBanner
                state="error"
                title={t('common.errorLoadData')}
                description={fetchError.message || undefined}
                onRetry={() => fetchDashboardData(false)}
                retryLabel={t('common.retry')}
                className="min-h-[350px]"
              />
            ) : (
              <DataStateBanner
                state="empty"
                icon={Package}
                title={t('dashboard.noStockData', 'No stock data in active projects')}
                description={t('dashboard.noStockDataDesc', 'When stock is added, chart data will appear here automatically.')}
                className="min-h-[350px] border-0 bg-transparent"
              />
            )}
            </TabsContent>
          </CardContent>
        </Card>
        </Tabs>

        {/* Right Column: Recent Activity (4 columns wide) */}
        <Card className="lg:col-span-4 flex flex-col rounded-xl bg-card border border-border shadow-xs">
          <CardHeader className="border-b border-border/40 pb-3">
            <CardTitle className="text-sm font-bold tracking-wide uppercase text-foreground flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-muted-foreground" />
              <span>{t('dashboard.recentActivity', 'Recent Activity')}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex-1 p-0">
            {recentActivity.length > 0 ? (
              <div className="flex flex-col divide-y divide-border/40">
                {recentActivity.map((item, i) => (
                  <div key={i} className="flex flex-col p-4 hover:bg-muted/10 transition-colors">
                      <div className="flex justify-between items-start mb-1.5">
                        <span className="text-xs font-mono font-medium text-muted-foreground/80">
                          {format(new Date(item.requested_at), 'dd/MM HH:mm')}
                        </span>
                        <StatusBadge status={item.status} size="sm" />
                      </div>
                      <p className="text-xs font-bold text-foreground leading-snug mb-1">
                        {t('dashboard.withdrewItem', {
                          item: item.withdrawal_items?.[0]?.items?.name || t('dashboard.item', 'Item'),
                          defaultValue: `Withdrew ${item.withdrawal_items?.[0]?.items?.name || 'Item'}`
                        })} {item.withdrawal_items?.length > 1 ? t('dashboard.andOtherItems', {
                          count: item.withdrawal_items.length - 1,
                          itemWord: item.withdrawal_items.length - 1 === 1 ? t('dashboard.item', 'item') : t('dashboard.items', 'items'),
                          defaultValue: `and ${item.withdrawal_items.length - 1} other ${item.withdrawal_items.length - 1 === 1 ? 'item' : 'items'}`
                        }) : ''}
                      </p>
                      <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                        {item.projects?.name || t('dashboard.centralWarehouse', 'Central Warehouse')}
                      </p>
                  </div>
                ))}
              </div>
            ) : fetchError ? (
              <div className="p-4">
                <DataStateBanner
                  state="error"
                  title={t('common.errorLoadData')}
                  description={fetchError.message || undefined}
                  onRetry={() => fetchDashboardData(false)}
                  retryLabel={t('common.retry')}
                />
              </div>
            ) : (
              <DataStateBanner
                state="empty"
                icon={ArrowUpFromLine}
                title={t('dashboard.noRecentActivity', 'No recent activity')}
                description={t('dashboard.noRecentActivityDesc', 'When withdrawals occur, recent activity will show here.')}
                className="min-h-[350px] border-0 bg-transparent"
              />
            )}
          </CardContent>
        </Card>
        
      </div>
    </div>
  );
};

export default Dashboard;
