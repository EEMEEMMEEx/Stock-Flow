import { useRef, useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  PenTool, RotateCcw, Undo2, Save, CheckCircle2, AlertTriangle,
  Trash2, ShieldCheck, Eye, X, RefreshCw, AlertCircle
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { uploadFileWithKey, resolveStorageUrl } from '@/lib/r2Storage';
import { useTranslation } from '@/i18n';

const CANVAS_HEIGHT = 180;

const SignatureCanvas = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { t } = useTranslation();

  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const rectRef = useRef(null);
  const logicalSizeRef = useRef({ width: 480, height: CANVAS_HEIGHT });
  const strokesRef = useRef([]);
  const activeStrokeRef = useRef(null);
  const isDrawingRef = useRef(false);

  const [strokeCount, setStrokeCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [savedSignature, setSavedSignature] = useState(profile?.signature_url || null);

  const isEmpty = strokeCount === 0;

  // Sync savedSignature with profile changes
  useEffect(() => {
    setSavedSignature(profile?.signature_url || null);
  }, [profile?.signature_url]);

  const drawAllStrokes = useCallback((ctx, width, height) => {
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;

    for (const stroke of strokesRef.current) {
      if (!stroke || stroke.length === 0) continue;
      ctx.beginPath();
      const first = stroke[0];
      ctx.moveTo(first.nx * width, first.ny * height);
      if (stroke.length === 1) {
        ctx.lineTo(first.nx * width + 0.01, first.ny * height + 0.01);
      } else {
        for (let i = 1; i < stroke.length; i += 1) {
          ctx.lineTo(stroke[i].nx * width, stroke[i].ny * height);
        }
      }
      ctx.stroke();
    }
  }, []);

  // Canvas dimensions, High-DPI scaling, and resize-safe vector redraw
  const setupCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const rect = container.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(240, rect.width || 480);
    const height = CANVAS_HEIGHT;

    logicalSizeRef.current = { width, height };
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    rectRef.current = canvas.getBoundingClientRect();

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawAllStrokes(ctx, width, height);
  }, [drawAllStrokes]);

  useEffect(() => {
    setupCanvas();
    window.addEventListener('resize', setupCanvas, { passive: true });
    return () => window.removeEventListener('resize', setupCanvas);
  }, [setupCanvas]);

  const getCoordinates = (e, cachedRect) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0, nx: 0, ny: 0 };
    const rect = cachedRect || rectRef.current || canvas.getBoundingClientRect();
    rectRef.current = rect;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const w = rect.width || logicalSizeRef.current.width || 480;
    const h = rect.height || logicalSizeRef.current.height || CANVAS_HEIGHT;
    return { x, y, nx: x / w, ny: y / h };
  };

  // Pointer event handlers (mouse, pen, and touch at 120Hz+)
  const handlePointerDown = (e) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    canvas.setPointerCapture(e.pointerId);

    const rect = canvas.getBoundingClientRect();
    rectRef.current = rect;
    const pt = getCoordinates(e, rect);
    isDrawingRef.current = true;
    const stroke = [{ nx: pt.nx, ny: pt.ny }];
    activeStrokeRef.current = stroke;
    strokesRef.current.push(stroke);
    setStrokeCount(strokesRef.current.length);
    setSaveError('');

    const ctx = canvas.getContext('2d');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.01, pt.y + 0.01);
    ctx.stroke();
  };

  const handlePointerMove = (e) => {
    if (!isDrawingRef.current || !activeStrokeRef.current) return;
    e.preventDefault();

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const rect = rectRef.current || canvas.getBoundingClientRect();
    rectRef.current = rect;

    const coalesced =
      typeof e.nativeEvent?.getCoalescedEvents === 'function'
        ? e.nativeEvent.getCoalescedEvents()
        : null;
    const events = coalesced && coalesced.length > 0 ? coalesced : [e];

    const stroke = activeStrokeRef.current;
    const { width, height } = logicalSizeRef.current;
    let prev = stroke[stroke.length - 1];

    ctx.beginPath();
    for (let i = 0; i < events.length; i += 1) {
      const pt = getCoordinates(events[i], rect);
      if (prev) {
        ctx.moveTo(prev.nx * width, prev.ny * height);
        ctx.lineTo(pt.x, pt.y);
      }
      const normalized = { nx: pt.nx, ny: pt.ny };
      stroke.push(normalized);
      prev = normalized;
    }
    ctx.stroke();
  };

  const handlePointerUp = (e) => {
    if (!isDrawingRef.current) return;
    e.preventDefault();
    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(e.pointerId)) {
      canvas.releasePointerCapture(e.pointerId);
    }
    isDrawingRef.current = false;
    activeStrokeRef.current = null;
  };

  // Undo last stroke
  const handleUndo = () => {
    if (strokesRef.current.length === 0 || saving) return;
    strokesRef.current.pop();
    setStrokeCount(strokesRef.current.length);
    setSaveError('');
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      const { width, height } = logicalSizeRef.current;
      drawAllStrokes(ctx, width, height);
    }
  };

  // Clear canvas
  const handleClear = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setStrokeCount(0);
    setSaveError('');
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      const { width, height } = logicalSizeRef.current;
      ctx.clearRect(0, 0, width, height);
    }
  };

  // Save signature strictly to Cloudflare R2 (no Base64 DB fallback)
  const handleSaveSignature = async () => {
    if (isEmpty || !canvasRef.current || !user?.id) {
      return toast.error(t('profile.toasts.signatureEmptyError', 'กรุณาวาดลายเซ็นก่อนบันทึก'));
    }

    try {
      setSaving(true);
      setSaveError('');
      const canvas = canvasRef.current;

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) {
        throw new Error(t('profile.toasts.signatureUploadFailed', 'Failed to export signature image'));
      }

      const safeUserId = String(user.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      const customFileName = `signature_${safeUserId}_${Date.now()}.png`;
      const file = new File([blob], customFileName, { type: 'image/png' });
      const uploadRes = await uploadFileWithKey(file, 'documents', customFileName, true);
      const finalSignatureUrl = uploadRes?.key || uploadRes?.publicUrl || null;

      if (!finalSignatureUrl) {
        throw new Error(t('profile.toasts.signatureUploadFailed', 'Failed to upload signature to Cloudflare R2'));
      }

      const { error } = await supabase
        .from('profiles')
        .update({
          signature_url: finalSignatureUrl,
          updated_at: new Date().toISOString()
        })
        .eq('id', user.id);

      if (error) throw error;

      setSavedSignature(finalSignatureUrl);
      handleClear();

      if (refreshProfile) {
        await refreshProfile(true);
      }

      toast.success(t('profile.toasts.signatureSaved', 'บันทึกลายเซ็นเรียบร้อยแล้ว'));
    } catch (err) {
      console.error('[SignatureCanvas] Save error:', err);
      const errMsg = err?.message || t('profile.toasts.signatureSaveFailed', 'ไม่สามารถบันทึกลายเซ็นได้');
      setSaveError(errMsg);
      toast.error(t('profile.toasts.signatureSaveFailed', 'ไม่สามารถบันทึกลายเซ็นได้') + (err?.message ? `: ${err.message}` : ''));
    } finally {
      setSaving(false);
    }
  };

  // Delete/Remove existing signature
  const handleRemoveSignature = async () => {
    if (!user?.id || !savedSignature || saving) return;

    try {
      setSaving(true);
      const { error } = await supabase
        .from('profiles')
        .update({
          signature_url: null,
          updated_at: new Date().toISOString()
        })
        .eq('id', user.id);

      if (error) throw error;

      setSavedSignature(null);
      setConfirmRemoveOpen(false);
      if (refreshProfile) {
        await refreshProfile(true);
      }
      toast.success(t('profile.toasts.signatureRemoved', 'ลบลายเซ็นเรียบร้อยแล้ว'));
    } catch (err) {
      console.error('[SignatureCanvas] Remove error:', err);
      toast.error(t('profile.toasts.signatureRemoveFailed', 'ไม่สามารถลบลายเซ็นได้') + (err?.message ? `: ${err.message}` : ''));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Status Banner & Guidelines */}
      <Card className="rounded-xl bg-card border border-border shadow-xs overflow-hidden">
        <CardContent className="p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
            <div className="space-y-1">
              <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                <PenTool className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>{t('profile.signatureTitle', 'ลายเซ็นเจ้าหน้าที่')}</span>
              </h3>
              <p className="text-xs text-muted-foreground">
                {t('profile.signatureSubtitle', 'ต้องมีลายเซ็นก่อนทำธุรกรรมในระบบ')}
              </p>
            </div>

            {/* Status Badge */}
            <div>
              {savedSignature ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('profile.signatureActiveBadge', 'มีลายเซ็นในระบบแล้ว')}</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('profile.signatureRequiredBadge', 'ยังไม่มีลายเซ็น — จำเป็นต้องสร้าง')}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-muted/40 border border-border/60 text-xs text-muted-foreground leading-relaxed">
            <ShieldCheck className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong>{t('profile.signatureNoticeHeader', 'ข้อกำหนดความปลอดภัย:')}</strong>{' '}
              {t(
                'profile.signatureNoticeBody',
                'ลายเซ็นดิจิทัลของคุณจะถูกประทับลงในเอกสารใบเบิกพัสดุ (Withdrawal Voucher) ใบยืมพัสดุ (Checkout Slip) และใบรับคืนพัสดุ (Return Receipt) โดยอัตโนมัติ เพื่อยืนยันความถูกต้องของธุรกรรม'
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Current Saved Signature Preview */}
      {savedSignature && (
        <Card className="rounded-xl bg-card border border-border shadow-xs">
          <CardContent className="p-4 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                <span>{t('profile.currentSignatureLabel', 'ลายเซ็นปัจจุบันของคุณ')}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                onClick={() => setConfirmRemoveOpen(true)}
                className="min-h-[44px] sm:min-h-8 sm:h-8 px-2.5 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('profile.removeSignatureBtn', 'ลบลายเซ็น')}</span>
              </Button>
            </div>

            <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white flex items-center justify-center min-h-27.5 shadow-2xs relative">
              <img
                src={resolveStorageUrl(savedSignature)}
                alt={t('profile.currentSignatureLabel', 'User Signature')}
                className="max-h-24 max-w-full object-contain filter drop-shadow-2xs"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* 3. Drawing Canvas Section */}
      <Card className="rounded-xl bg-card border border-border shadow-xs">
        <CardContent className="p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
              <PenTool className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
              <span>
                {savedSignature
                  ? t('profile.updateSignatureLabel', 'วาดลายเซ็นใหม่เพื่ออัปเดต')
                  : t('profile.drawSignatureLabel', 'วาดลายเซ็นของคุณ')}
              </span>
            </span>
            <span className="text-[11px] text-muted-foreground">
              {t('profile.signatureDrawTip', 'ใช้นิ้วหรือเมาส์วาดลงบนกรอบ')}
            </span>
          </div>

          {saveError && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{saveError}</span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving || isEmpty}
                onClick={handleSaveSignature}
                className="min-h-[36px] sm:h-7 px-2.5 text-xs shrink-0 gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>{t('common.retry', 'Try Again')}</span>
              </Button>
            </div>
          )}

          {/* Canvas Wrapper */}
          <div
            ref={containerRef}
            className="relative w-full rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-primary/50 transition-colors bg-white overflow-hidden shadow-2xs select-none"
            style={{ touchAction: 'none' }}
          >
            <canvas
              ref={canvasRef}
              aria-label={t('profile.drawSignatureLabel', 'Draw your signature')}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="cursor-crosshair w-full block"
              style={{ touchAction: 'none' }}
            />

            {/* Subtle Baseline Watermark */}
            <div className="absolute inset-x-8 bottom-6 pointer-events-none flex items-center justify-between border-b border-dashed border-slate-300 pb-0.5">
              <span className="text-[10px] font-mono text-slate-400 select-none inline-flex items-center gap-1">
                <X className="w-3 h-3" aria-hidden="true" />
                <span>{t('profile.signatureLineHint', 'Sign above this line')}</span>
              </span>
              <span className="text-[10px] text-slate-400 select-none">
                {t('profile.digitalSignatureLabel', 'Digital Signature')}
              </span>
            </div>

            {/* Prompt when empty */}
            {isEmpty && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center text-slate-400 text-xs">
                <span className="flex items-center gap-1.5 select-none">
                  <PenTool className="w-4 h-4 opacity-50 text-slate-400" aria-hidden="true" />
                  {t('profile.canvasWatermark', 'วาดลายเซ็นที่นี่...')}
                </span>
              </div>
            )}
          </div>

          {/* Canvas Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between pt-1 gap-2">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isEmpty || saving}
                onClick={handleUndo}
                className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-9 sm:h-9 px-3.5 text-xs gap-1.5 font-semibold rounded-lg shadow-2xs cursor-pointer inline-flex items-center justify-center"
              >
                <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('profile.undoStrokeBtn', 'Undo')}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isEmpty || saving}
                onClick={handleClear}
                className="flex-1 sm:flex-initial min-h-[44px] sm:min-h-9 sm:h-9 px-3.5 text-xs gap-1.5 font-semibold rounded-lg shadow-2xs cursor-pointer inline-flex items-center justify-center"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('profile.clearCanvasBtn', 'ล้างกระดาน')}</span>
              </Button>
            </div>

            <Button
              type="button"
              size="sm"
              disabled={isEmpty || saving}
              onClick={handleSaveSignature}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-9 sm:h-9 px-4 text-xs gap-1.5 font-semibold rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground shadow-xs cursor-pointer inline-flex items-center justify-center"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? t('common.saving', 'กำลังบันทึก...') : t('profile.saveSignatureBtn', 'บันทึกลายเซ็น')}</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Confirm Delete Saved Signature */}
      <AlertDialog
        open={confirmRemoveOpen}
        onOpenChange={(open) => {
          if (!open && !saving) setConfirmRemoveOpen(false);
        }}
      >
        <AlertDialogContent
          onEscapeKeyDown={(e) => {
            if (saving) e.preventDefault();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-base font-bold text-destructive">
              <Trash2 className="w-5 h-5" aria-hidden="true" />
              <span>{t('profile.confirmRemoveSignatureTitle', 'Remove Saved Signature?')}</span>
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-muted-foreground">
              {t(
                'profile.confirmRemoveSignatureDesc',
                'Your digital signature will be removed from your profile. You will need to create a new signature before submitting or approving transactions.'
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              type="button"
              disabled={saving}
              onClick={() => setConfirmRemoveOpen(false)}
              className="cursor-pointer"
            >
              {t('common.cancel', 'Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              type="button"
              variant="destructive"
              disabled={saving}
              onClick={handleRemoveSignature}
              className="cursor-pointer"
            >
              {saving ? t('common.pleaseWait', 'Please wait...') : t('profile.removeSignatureBtn', 'ลบลายเซ็น')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default SignatureCanvas;
