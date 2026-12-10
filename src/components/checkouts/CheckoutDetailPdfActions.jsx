import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { FileText, FileSpreadsheet, RotateCcw } from 'lucide-react';
import { CHECKOUT_DISPATCH_STATUSES, toSafeFileToken } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { canAccessCheckoutRecord } from '@/lib/orderHistoryAuth';
import { useTranslation } from '@/i18n';
import toast from 'react-hot-toast';

export function CheckoutDetailPdfActions({
  order,
  checkoutItems = [],
  returnLogs = [],
  staffProfile = null,
  approverProfile = null,
  isSuperAdmin = false,
}) {
  const { t } = useTranslation();
  const { can, user, profile, isAdmin, isSuperAdmin: authIsSuperAdmin, canAny, permissions } = useAuth();
  const [generatingPdf, setGeneratingPdf] = useState(false);

  if (!order) return null;

  const getAuthContext = () => ({
    user,
    profile,
    isAdmin,
    isSuperAdmin: isSuperAdmin || authIsSuperAdmin,
    can,
    canAny,
    permissions,
  });

  const handleDownloadCheckoutPDF = async () => {
    if (!canAccessCheckoutRecord(order, getAuthContext())) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }

    if (!CHECKOUT_DISPATCH_STATUSES.includes(order.status)) {
      toast.error(
        t(
          'checkouts.toasts.checkoutSlipNotAllowed',
          'Checkout slip is available only for approved or dispensed loans'
        )
      );
      return;
    }

    try {
      setGeneratingPdf(true);
      const [{ pdf }, { MaterialCheckoutPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/checkout-pdf-templates'),
      ]);
      const blob = await pdf(
        <MaterialCheckoutPDF order={order} staffProfile={approverProfile || staffProfile} />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Checkout_Slip_${order.order_number || 'DOC'}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t('checkouts.toasts.checkoutSlipDownloaded'));
    } catch (err) {
      console.error('PDF Error:', err);
      toast.error(t('checkouts.toasts.checkoutSlipPdfFailed'));
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadReturnPDF = async () => {
    if (!canAccessCheckoutRecord(order, getAuthContext())) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }

    try {
      setGeneratingPdf(true);
      const [{ pdf }, { MaterialReturnPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/checkout-pdf-templates'),
      ]);
      const blob = await pdf(
        <MaterialReturnPDF order={order} returnLogs={returnLogs} staffProfile={staffProfile} />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Return_Receipt_${order.order_number || 'DOC'}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t('checkouts.toasts.returnReceiptDownloaded'));
    } catch (err) {
      console.error('PDF Error:', err);
      toast.error(t('checkouts.toasts.returnReceiptPdfFailed'));
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadDispatchPDF = async () => {
    if (!canAccessCheckoutRecord(order, getAuthContext())) {
      toast.error(t('common.unauthorized', 'Unauthorized access'));
      return;
    }

    if (!CHECKOUT_DISPATCH_STATUSES.includes(order.status)) {
      toast.error(
        t(
          'checkouts.toasts.dispatchNoteNotAllowed',
          'Dispatch note is available only for approved or dispensed loans'
        )
      );
      return;
    }

    try {
      setGeneratingPdf(true);
      const [{ pdf }, { MaterialDispatchPDF }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/lib/pdf-templates'),
      ]);
      const blob = await pdf(
        <MaterialDispatchPDF order={order} items={checkoutItems} mode="checkout" />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Dispatch_Note_${toSafeFileToken(order.order_number)}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success(t('checkouts.toasts.dispatchNoteDownloaded', 'Dispatch note downloaded'));
    } catch (err) {
      console.error('PDF Error:', err);
      toast.error(
        t('checkouts.toasts.dispatchNotePdfFailed', 'Failed to generate dispatch note PDF')
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      {CHECKOUT_DISPATCH_STATUSES.includes(order.status) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={generatingPdf}
          onClick={handleDownloadCheckoutPDF}
          className="rounded-lg h-11 sm:h-9 text-xs gap-1.5 font-semibold text-indigo-700 dark:text-indigo-400 border-indigo-500/30 hover:bg-indigo-500/10 shadow-2xs cursor-pointer"
        >
          <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>{t('checkouts.printCheckoutSlip')}</span>
        </Button>
      )}

      {CHECKOUT_DISPATCH_STATUSES.includes(order.status) && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={generatingPdf}
          onClick={handleDownloadDispatchPDF}
          className="rounded-lg h-11 sm:h-9 text-xs gap-1.5 font-semibold text-sky-700 dark:text-sky-400 border-sky-500/30 hover:bg-sky-500/10 shadow-2xs cursor-pointer"
        >
          <FileSpreadsheet className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
          <span className="hidden sm:inline">
            {t('checkouts.printDispatchPdf', 'พิมพ์ใบนำส่งเบิกของ (PDF)')}
          </span>
        </Button>
      )}

      {returnLogs.length > 0 && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={generatingPdf}
          onClick={handleDownloadReturnPDF}
          className="rounded-lg h-11 sm:h-9 text-xs gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10 shadow-2xs cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>{t('checkouts.printReturnReceipt')}</span>
        </Button>
      )}
    </div>
  );
}

export default CheckoutDetailPdfActions;
