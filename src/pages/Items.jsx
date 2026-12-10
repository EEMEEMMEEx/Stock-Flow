import { Button } from '@/components/ui/button';
import DataStateBanner from '@/components/data-display/DataStateBanner';
import { Package, RefreshCw } from 'lucide-react';
import { TransferItemDialog } from '@/components/items/TransferItemDialog';
import { ItemStockHistoryDialog } from '@/components/items/ItemStockHistoryDialog';
import { ItemsGridView } from '@/components/items/ItemsGridView';
import { ItemEditModal } from '@/components/items/ItemEditModal';
import { ItemDeleteAlertDialog } from '@/components/items/ItemDeleteAlertDialog';
import { ItemsKpiBar } from '@/components/items/ItemsKpiBar';
import { ItemsFilterBar } from '@/components/items/ItemsFilterBar';
import { ItemsTableView, ItemsPaginationBar } from '@/components/items/ItemsTableView';
import { useItemsPage } from '@/hooks/useItemsPage';

const Items = () => {
  const s = useItemsPage();
  const { t, can } = s;

  return (
    <div className="space-y-6 animate-in fade-in-50 duration-200">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400">
              <Package className="w-7 h-7" />
            </div>
            <span>{t('items.title')}</span>
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {t('items.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => s.fetchItems(false)}
            disabled={s.loading || s.refreshing}
            className="rounded-lg h-11 sm:h-9 px-3 gap-1.5 border-input hover:bg-accent text-xs font-medium cursor-pointer shadow-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${(s.loading || s.refreshing) ? 'animate-spin text-indigo-600' : ''}`} />
            <span>{s.refreshing ? t('common.pleaseWait') : t('common.refresh')}</span>
          </Button>
        </div>
      </div>

      <ItemsKpiBar
        uniqueMasterItemsCount={s.uniqueMasterItemsCount}
        parentKitsCount={s.parentKitsCount}
        childKitsCount={s.childKitsCount}
        totalStockQuantity={s.totalStockQuantity}
        activeLocationsWithStockCount={s.activeLocationsWithStockCount}
        totalCategoriesCount={s.totalCategoriesCount}
        t={t}
      />

      <ItemsFilterBar
        searchQuery={s.searchQuery}
        setSearchQuery={s.setSearchQuery}
        categoryFilter={s.categoryFilter}
        setCategoryFilter={s.setCategoryFilter}
        projectFilter={s.projectFilter}
        setProjectFilter={s.setProjectFilter}
        categories={s.categories}
        projectsList={s.projectsList}
        viewMode={s.viewMode}
        setViewMode={s.setViewMode}
        totalRootGroups={s.totalRootGroups}
        totalFilteredRecords={s.totalFilteredRecords}
        expandAllGroups={s.expandAllGroups}
        collapseAllGroups={s.collapseAllGroups}
        t={t}
      />

      {s.loading ? (
        <DataStateBanner
          state="loading"
          title={t('items.loadingData')}
          skeletonRows={6}
        />
      ) : s.fetchError ? (
        <DataStateBanner
          state="error"
          title={t('items.toasts.loadCatalogFailed')}
          description={s.fetchError}
          onRetry={() => s.fetchItems(true)}
        />
      ) : s.totalRootGroups === 0 ? (
        <DataStateBanner
          state="empty"
          icon={Package}
          title={t('items.noItemsFound')}
          description={t('items.noItemsFoundDesc')}
        />
      ) : s.viewMode === 'table' ? (
        <>
          <ItemsTableView
            paginatedItems={s.paginatedItems}
            searchQuery={s.searchQuery}
            sortConfig={s.sortConfig}
            handleSort={s.handleSort}
            toggleGroupCollapse={s.toggleGroupCollapse}
            canTransferInventory={s.canTransferInventory}
            canUpdate={can('items.update')}
            canDelete={can('items.delete')}
            allowItemDeletion={s.allowItemDeletion}
            onOpenHistory={s.openAdjustmentHistoryDialog}
            onOpenTransfer={s.openTransferDialog}
            onOpenEdit={s.openEditDialog}
            onOpenDelete={s.openDeleteDialog}
            t={t}
          />
          <ItemsGridView
            items={s.paginatedItems}
            variant="mobile"
            searchQuery={s.searchQuery}
            canTransferInventory={s.canTransferInventory}
            canUpdate={can('items.update')}
            canDelete={can('items.delete')}
            allowItemDeletion={s.allowItemDeletion}
            onOpenHistory={s.openAdjustmentHistoryDialog}
            onOpenTransfer={s.openTransferDialog}
            onOpenEdit={s.openEditDialog}
            onOpenDelete={s.openDeleteDialog}
            t={t}
          />
        </>
      ) : (
        <ItemsGridView
          items={s.paginatedItems}
          variant="grid"
          searchQuery={s.searchQuery}
          canTransferInventory={s.canTransferInventory}
          canUpdate={can('items.update')}
          canDelete={can('items.delete')}
          allowItemDeletion={s.allowItemDeletion}
          onOpenHistory={s.openAdjustmentHistoryDialog}
          onOpenTransfer={s.openTransferDialog}
          onOpenEdit={s.openEditDialog}
          onOpenDelete={s.openDeleteDialog}
          t={t}
        />
      )}

      <ItemsPaginationBar
        currentPage={s.currentPage}
        totalPages={s.totalPages}
        pageInput={s.pageInput}
        rowsPerPage={s.rowsPerPage}
        totalRootGroups={s.totalRootGroups}
        totalFilteredRecords={s.totalFilteredRecords}
        setCurrentPage={s.setCurrentPage}
        setPageInput={s.setPageInput}
        setRowsPerPage={s.setRowsPerPage}
        handlePageInputChange={s.handlePageInputChange}
        handlePageInputBlur={s.handlePageInputBlur}
        t={t}
      />

      <ItemEditModal
        open={s.isEditOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && (s.isAdjustingStock || s.uploadingImage)) return;
          s.setIsEditOpen(nextOpen);
          if (!nextOpen) s.setFormErrors({});
        }}
        onSubmit={s.handleEditItem}
        formData={s.formData}
        setFormData={s.setFormData}
        formErrors={s.formErrors}
        setFormErrors={s.setFormErrors}
        categories={s.categories}
        projectsList={s.projectsList}
        uploadingImage={s.uploadingImage}
        onImageUpload={s.handleImageUpload}
        allowDirectStockAdjustment={s.allowDirectStockAdjustment}
        canAdjustStock={s.canAdjustStock}
        adjustProjectId={s.adjustProjectId}
        onProjectChangeForAdjustment={s.handleProjectChangeForAdjustment}
        currentStockQty={s.currentStockQty}
        newStockQty={s.newStockQty}
        setNewStockQty={s.setNewStockQty}
        stockAdjustReason={s.stockAdjustReason}
        setStockAdjustReason={s.setStockAdjustReason}
        isAdjustingStock={s.isAdjustingStock}
        onCancel={() => s.setIsEditOpen(false)}
        t={t}
      />

      <ItemDeleteAlertDialog
        open={s.isDeleteOpen}
        onOpenChange={(open) => {
          if (!open && s.isDeleting) return;
          s.setIsDeleteOpen(open);
          if (!open) {
            s.setHasTransactionConflict(false);
            s.setForceDeleteConfirmInput('');
          }
        }}
        isDeleting={s.isDeleting}
        hasTransactionConflict={s.hasTransactionConflict}
        selectedItem={s.selectedItem}
        forceDeleteTarget={s.forceDeleteTarget}
        forceDeleteConfirmInput={s.forceDeleteConfirmInput}
        onForceDeleteConfirmInputChange={s.setForceDeleteConfirmInput}
        isForceDeleteConfirmed={s.isForceDeleteConfirmed}
        onCancel={() => {
          s.setIsDeleteOpen(false);
          s.setHasTransactionConflict(false);
          s.setForceDeleteConfirmInput('');
        }}
        onConfirmDelete={s.handleDeleteItem}
        t={t}
      />

      <TransferItemDialog
        open={s.isTransferOpen}
        onOpenChange={s.setIsTransferOpen}
        item={s.itemToTransfer}
        projectsList={s.projectsList}
        onSuccess={s.fetchItems}
        currentProfile={s.profile}
      />

      <ItemStockHistoryDialog
        open={s.isHistoryDialogOpen}
        onOpenChange={s.setIsHistoryDialogOpen}
        selectedItem={s.selectedItemForHistory}
        loading={s.loadingHistoryLogs}
        logs={s.adjustmentHistoryLogs}
        stockInEntries={s.stockInHistoryEntries}
        initialSearch={s.searchQuery}
      />
    </div>
  );
};

export default Items;
