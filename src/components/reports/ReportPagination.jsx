import DataPagination from '@/components/data-display/DataPagination';

const ReportPagination = ({
  currentPage = 1,
  totalPages = 1,
  pageSize = 10,
  totalItems = 0,
  onPageChange,
  onPageSizeChange,
}) => {
  if (totalItems === 0) return null;

  return (
    <div className="p-4 bg-card/60 backdrop-blur border border-border/60 rounded-2xl">
      <DataPagination
        currentPage={currentPage}
        totalPages={totalPages}
        totalItems={totalItems}
        pageSize={pageSize}
        pageSizeOptions={[10, 25, 50, 100]}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        className="border-t-0 pt-0"
      />
    </div>
  );
};

export default ReportPagination;
