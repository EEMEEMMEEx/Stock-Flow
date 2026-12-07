import { useState, useMemo, useEffect, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  Package, Building2, User, 
  Calendar, Layers, Plus, Minus, Trash2, CheckCircle2, 
  Send, Tag, Hash, ShoppingCart,
  ClipboardPaste, Barcode, Infinity as InfinityIcon, Clock
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useTranslation } from '@/i18n';
import { ProjectLocationSelector } from '@/components/common/ProjectLocationSelector';
import SignatureRequiredModal from '@/components/common/SignatureRequiredModal';
import PosCatalogGrid from '@/components/pos/PosCatalogGrid';
import PosCartSheet from '@/components/pos/PosCartSheet';
import { cleanRpcMessage, isSchemaMismatchError } from '@/lib/rpcErrors';

const CheckoutPosTerminal = ({
  projects = [],
  items = [],
  categories = [],
  rawBalances = [],
  onCheckoutSuccess
}) => {
  const { t } = useTranslation();
  const { profile, user, isAdmin, isSuperAdmin, can } = useAuth();
  const canChooseBorrower = isAdmin || isSuperAdmin || can('checkouts.update') || can('checkouts.approve');
  
  // Selected source project
  const [selectedProjectId, setSelectedProjectId] = useState('all');
  
  // Borrower Info Form
  const [borrowerType, setBorrowerType] = useState('profile');
  const [borrowerId, setBorrowerId] = useState('');
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerPhone, setBorrowerPhone] = useState('');
  const [borrowerDepartment, setBorrowerDepartment] = useState('');
  const [borrowerOptions, setBorrowerOptions] = useState([]);
  const [loadingBorrowers, setLoadingBorrowers] = useState(false);
  
  // Today + 7 days default expected return date
  const defaultDueDate = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().split('T')[0];
  }, []);
  const [borrowType, setBorrowType] = useState('standard'); // 'standard' | 'indefinite'
  const [expectedReturnDate, setExpectedReturnDate] = useState(defaultDueDate);
  const [purpose, setPurpose] = useState('');
  const [notes, setNotes] = useState('');

  // Cart for items being checked out
  const [cart, setCart] = useState([]);
  const [qtyDrafts, setQtyDrafts] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [stockFilter, setStockFilter] = useState('all');
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  
  // Active batch paste input states per item: { [itemId]: string }
  const [batchInputText, setBatchInputText] = useState({});
  const [showBatchInput, setShowBatchInput] = useState({});
  const [showSigModal, setShowSigModal] = useState(false);
  const snInputRefs = useRef({});

  // Keep the default borrower tied to the authenticated profile.
  useEffect(() => {
    if (!profile?.id) return;

    setBorrowerType('profile');
    setBorrowerId(profile.id);
    setBorrowerName(profile.full_name?.trim() || user?.email?.split('@')[0] || 'User');
    setBorrowerPhone(profile.phone || '');
    setBorrowerDepartment(profile.department || '');
  }, [profile?.id, profile?.full_name, profile?.phone, profile?.department, user?.email]);

  // ADMIN/SUPER may select an active profile when checking out on behalf of another user.
  useEffect(() => {
    let isMounted = true;

    if (!canChooseBorrower) {
      setBorrowerOptions([]);
      return undefined;
    }

    const loadBorrowers = async () => {
      setLoadingBorrowers(true);
      const { data, error } = await supabase.rpc('get_checkout_borrowers');

      if (!isMounted) return;

      if (error) {
        console.error('Error loading checkout borrowers:', error);
        toast.error(t('checkouts.noActiveUsers'));
        setBorrowerOptions([]);
      } else {
        setBorrowerOptions(data || []);
      }
      setLoadingBorrowers(false);
    };

    loadBorrowers();
    return () => {
      isMounted = false;
    };
  }, [canChooseBorrower, t]);

  const handleBorrowerChange = (selectedId) => {
    if (selectedId === '__external__') {
      setBorrowerType('external');
      setBorrowerId('');
      setBorrowerName('');
      setBorrowerPhone('');
      setBorrowerDepartment('');
      return;
    }

    const selectedBorrower = borrowerOptions.find((borrower) => borrower.id === selectedId);
    if (!selectedBorrower) return;

    setBorrowerType('profile');
    setBorrowerId(selectedBorrower.id);
    setBorrowerName(selectedBorrower.full_name || '');
    setBorrowerPhone(selectedBorrower.phone || '');
    setBorrowerDepartment(selectedBorrower.department || '');
  };



  // Available items in the selected project location (or system-wide when 'all')
  const availableItems = useMemo(() => {
    if (!selectedProjectId) return [];
    
    return items.map(item => {
      let balance = 0;
      if (selectedProjectId === 'all') {
        balance = (rawBalances || [])
          .filter(r => r.item_id === item.id)
          .reduce((sum, r) => sum + (Number(r.balance) || 0), 0);
      } else {
        const b = (rawBalances || []).find(
          r => r.project_id === selectedProjectId && r.item_id === item.id
        );
        balance = b ? (Number(b.balance) || 0) : 0;
      }
      return {
        ...item,
        availableStock: balance
      };
    }).filter(i => i.availableStock > 0);
  }, [items, rawBalances, selectedProjectId]);

  const cartQuantityById = useMemo(() => {
    const map = {};
    for (const entry of cart) {
      map[entry.item_id] = entry.quantity;
    }
    return map;
  }, [cart]);

  // Add item to cart
  const handleAddToCart = (item) => {
    const existing = cart.find(c => c.item_id === item.id);
    if (existing) {
      if (existing.quantity >= item.availableStock) {
        toast.error(t('checkouts.cannotCheckoutMoreThanStock', {
          available: item.availableStock,
          unit: item.unit || t('common.piece')
        }));
        return;
      }
      handleUpdateQuantity(item.id, existing.quantity + 1);
    } else {
      const bestWarehouse = (rawBalances || [])
        .filter(r => (selectedProjectId === 'all' || r.project_id === selectedProjectId) && r.item_id === item.id && (Number(r.balance) || 0) > 0)
        .sort((a, b) => (Number(b.balance) || 0) - (Number(a.balance) || 0))[0];
      const sourceProjectId = selectedProjectId !== 'all' ? selectedProjectId : (bestWarehouse?.project_id || projects[0]?.id || '');

      setCart(prev => [
        ...prev,
        {
          item_id: item.id,
          item_name: item.name,
          sku: item.sku,
          model: item.model,
          unit: item.unit || 'ชิ้น',
          quantity: 1,
          availableStock: item.availableStock,
          source_project_id: sourceProjectId,
          serial_numbers: [''], // Array with length matching quantity
          condition: 'normal',
          notes: ''
        }
      ]);
    }
  };

  // Update item quantity and sync serial_numbers array length
  const handleUpdateQuantity = (itemId, newQty) => {
    const parsedQty = Math.max(1, parseInt(newQty, 10) || 1);
    setQtyDrafts(prev => {
      if (!(itemId in prev)) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    setCart(prev => prev.map(item => {
      if (item.item_id !== itemId) return item;
      const cappedQty = Math.min(parsedQty, item.availableStock);
      const existingSNs = Array.isArray(item.serial_numbers) 
        ? item.serial_numbers 
        : (item.serial_number ? [item.serial_number] : ['']);
      
      const newSNs = Array.from({ length: cappedQty }, (_, idx) => existingSNs[idx] || '');
      
      return {
        ...item,
        quantity: cappedQty,
        serial_numbers: newSNs
      };
    }));
  };

  // Allow empty/partial draft string while typing; clamp & commit on blur/Enter so S/N slots are never wiped mid-edit
  const handleQtyInputChange = (itemId, rawValue) => {
    if (rawValue !== '' && !/^\d+$/.test(rawValue)) return;
    setQtyDrafts(prev => ({ ...prev, [itemId]: rawValue }));
  };

  const handleQtyInputCommit = (itemId) => {
    const draft = qtyDrafts[itemId];
    if (draft === undefined) return;
    const item = cart.find(c => c.item_id === itemId);
    if (!item) return;
    const parsed = parseInt(draft, 10);
    const clamped = Number.isFinite(parsed)
      ? Math.min(Math.max(1, parsed), item.availableStock)
      : 1;
    handleUpdateQuantity(itemId, clamped);
  };

  // Intercept USB barcode scanner Enter in S/N fields: advance to next empty slot instead of submitting the checkout form
  const handleSnKeyDown = (e, itemId, slotIdx, totalSlots) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const targetItem = cart.find(c => c.item_id === itemId);
    const sns = targetItem?.serial_numbers || [];
    let nextIdx = -1;
    for (let i = slotIdx + 1; i < totalSlots; i += 1) {
      if (!String(sns[i] || '').trim()) {
        nextIdx = i;
        break;
      }
    }
    if (nextIdx === -1 && slotIdx + 1 < totalSlots) {
      nextIdx = slotIdx + 1;
    }
    if (nextIdx !== -1) {
      snInputRefs.current[`${itemId}:${nextIdx}`]?.focus();
    }
  };

  // Update a single serial number slot
  const handleUpdateItemSN = (itemId, index, value) => {
    setCart(prev => prev.map(item => {
      if (item.item_id !== itemId) return item;
      const sns = [...(item.serial_numbers || [])];
      sns[index] = value;
      return { ...item, serial_numbers: sns };
    }));
  };

  // Quick Batch Paste / Scan Multi-SN helper
  const handleApplyBatchSN = (itemId) => {
    const rawText = batchInputText[itemId] || '';
    if (!rawText.trim()) return;

    const parts = rawText
      .split(/[\r\n,;\t]+/)
      .map(s => s.trim())
      .filter(Boolean);

    if (parts.length === 0) return;

    setCart(prev => prev.map(item => {
      if (item.item_id !== itemId) return item;
      // Auto expand quantity if pasted SNs count exceeds current quantity
      const targetQty = Math.min(Math.max(item.quantity, parts.length), item.availableStock);
      const newSNs = Array.from({ length: targetQty }, (_, idx) => parts[idx] || (item.serial_numbers && item.serial_numbers[idx]) || '');

      return {
        ...item,
        quantity: targetQty,
        serial_numbers: newSNs
      };
    }));

    toast.success(t('checkouts.importedSns', {
      count: parts.length,
      plural: parts.length === 1 ? '' : 's'
    }));
    setBatchInputText(prev => ({ ...prev, [itemId]: '' }));
    setShowBatchInput(prev => ({ ...prev, [itemId]: false }));
  };

  // Clear all Serial Numbers for an item
  const handleClearItemSNs = (itemId) => {
    setCart(prev => prev.map(item => {
      if (item.item_id !== itemId) return item;
      return {
        ...item,
        serial_numbers: Array.from({ length: item.quantity }, () => '')
      };
    }));
    toast.success(t('checkouts.snsCleared'));
  };

  const handleRemoveFromCart = (itemId) => {
    setCart(prev => prev.filter(c => c.item_id !== itemId));
    setQtyDrafts(prev => {
      if (!(itemId in prev)) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  };

  const totalUnits = cart.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);

  // Submit checkout order
  const handleCheckoutSubmit = async (e) => {
    e.preventDefault();
    if (!profile?.signature_url) {
      toast.error(t('profile.signatureRequired', 'กรุณาเพิ่มลายเซ็นก่อนทำรายการ'));
      setShowSigModal(true);
      return;
    }
    if (!selectedProjectId) {
      return toast.error(t('checkouts.errSelectLocation'));
    }

    let orderProjectId = selectedProjectId;
    if (selectedProjectId === 'all') {
      const candidate = cart[0]?.source_project_id || (rawBalances || []).find(
        b => b.item_id === cart[0]?.item_id && Number(b.balance) >= (cart[0]?.quantity || 1)
      )?.project_id || projects[0]?.id;

      if (!candidate) {
        return toast.error(t('checkouts.errSelectLocation', 'กรุณาระบุโครงการหรือคลังสินค้าต้นทาง'));
      }
      orderProjectId = candidate;
    }
    if (borrowerType === 'profile' && !borrowerId) {
      return toast.error(t('checkouts.errResolveUser'));
    }
    if (borrowerType === 'external' && !canChooseBorrower) {
      return toast.error(t('checkouts.errExternalAdminOnly'));
    }
    if (!borrowerName.trim()) {
      return toast.error(t('checkouts.errSpecifyBorrowerName'));
    }
    if (borrowType === 'standard' && !expectedReturnDate) {
      return toast.error(t('checkouts.errSpecifyDueDate'));
    }
    if (cart.length === 0) {
      return toast.error(t('checkouts.errSelectAtLeastOne'));
    }

    // Commit any pending qty drafts before validating/submitting
    const resolvedCart = cart.map((item) => {
      const draft = qtyDrafts[item.item_id];
      if (draft === undefined) return item;
      const parsed = parseInt(draft, 10);
      const cappedQty = Number.isFinite(parsed)
        ? Math.min(Math.max(1, parsed), item.availableStock)
        : 1;
      const existingSNs = Array.isArray(item.serial_numbers) ? item.serial_numbers : [''];
      return {
        ...item,
        quantity: cappedQty,
        serial_numbers: Array.from({ length: cappedQty }, (_, idx) => existingSNs[idx] || ''),
      };
    });
    if (Object.keys(qtyDrafts).length > 0) {
      setCart(resolvedCart);
      setQtyDrafts({});
    }

    // Verify stock availability
    for (const item of resolvedCart) {
      if (Number(item.quantity) <= 0) {
        return toast.error(t('checkouts.errQtyGreaterThanZero', { item: item.item_name }));
      }
      if (Number(item.quantity) > item.availableStock) {
        return toast.error(t('checkouts.errQtyExceedsStock', {
          item: item.item_name,
          available: item.availableStock
        }));
      }
    }

    try {
      setSubmitting(true);

      // Expand items with multi-SN into distinct line items, or single row if no SNs
      const expandedItems = [];
      for (const item of resolvedCart) {
        const sns = (item.serial_numbers || []).map(s => s.trim());
        const hasAnySN = sns.some(Boolean);
        const qty = Number(item.quantity);

        if (hasAnySN) {
          // If individual SNs are specified, create 1 line item per unit for serialized custody & audit
          for (let i = 0; i < qty; i++) {
            expandedItems.push({
              item_id: item.item_id,
              quantity: 1,
              serial_number: sns[i] || null,
              condition: item.condition || 'normal',
              notes: item.notes?.trim() || null
            });
          }
        } else {
          // Bulk consumable / non-serialized items
          expandedItems.push({
            item_id: item.item_id,
            quantity: qty,
            serial_number: null,
            condition: item.condition || 'normal',
            notes: item.notes?.trim() || null
          });
        }
      }

      const payload = {
        project_id: orderProjectId,
        borrower_type: borrowerType,
        borrower_id: borrowerType === 'profile' ? borrowerId : null,
        borrower_name: borrowerName.trim(),
        borrower_phone: borrowerPhone.trim() || null,
        borrower_department: borrowerDepartment.trim() || null,
        borrow_type: borrowType,
        expected_return_date: borrowType === 'standard' ? expectedReturnDate : null,
        purpose: purpose.trim() || null,
        notes: notes.trim() || null,
        created_by: profile?.id || user?.id || null,
        items: expandedItems
      };

      const { data, error } = await supabase.rpc('process_checkout_order', {
        p_payload: payload
      });

      if (error) throw error;

      toast.success(data?.message || t('checkouts.checkoutOrderCreated', {
        orderNo: data?.order_number || ''
      }));
      setCart([]);
      setQtyDrafts({});
      setIsMobileCartOpen(false);
      setBorrowType('standard');
      setExpectedReturnDate(defaultDueDate);
      setBorrowerType('profile');
      setBorrowerId(profile?.id || '');
      setBorrowerName(profile?.full_name?.trim() || user?.email?.split('@')[0] || 'User');
      setBorrowerPhone(profile?.phone || '');
      setBorrowerDepartment(profile?.department || '');
      setPurpose('');
      setNotes('');
      setBatchInputText({});
      setShowBatchInput({});
      if (onCheckoutSuccess) onCheckoutSuccess(data);
    } catch (err) {
      console.error('Checkout error:', err);
      if (isSchemaMismatchError(err)) {
        toast.error(t('checkouts.checkoutOrderFailed'));
      } else {
        const cleaned = cleanRpcMessage(err);
        const isTechnical = err?.code === '0A000' || !cleaned || /FOR UPDATE|GROUP BY|syntax error|Cannot check permissions/i.test(cleaned);
        toast.error(isTechnical ? t('checkouts.checkoutOrderFailed') : cleaned);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const renderCheckoutForm = (idSuffix = '') => (
    <form onSubmit={handleCheckoutSubmit} className="space-y-5">
      {/* Step 3: Borrower & Due Date Form */}
      <div className="bg-card text-card-foreground rounded-xl border border-border shadow-xs">
        <div className="flex flex-col space-y-1.5 p-6 border-b border-border/40 pb-3">
          <h3 className="tracking-tight text-sm font-bold flex items-center gap-2 text-foreground">
            <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <User className="w-4 h-4" />
            </div>
            <span>{t('checkouts.step3Borrower')}</span>
          </h3>
        </div>
        <div className="p-6 pt-4 space-y-3">

          {canChooseBorrower && (
            <div className="space-y-1">
              <Label htmlFor={`checkout_borrower${idSuffix}`} className="text-xs font-semibold text-foreground">
                {t('checkouts.checkoutOnBehalfOf')}
              </Label>
              <select
                id={`checkout_borrower${idSuffix}`}
                value={borrowerType === 'external' ? '__external__' : borrowerId}
                onChange={(e) => handleBorrowerChange(e.target.value)}
                disabled={loadingBorrowers}
                className="flex h-10 sm:h-9 w-full rounded-lg border border-input bg-background px-3 py-1 text-base sm:text-xs text-foreground shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                {borrowerOptions.length === 0 ? (
                  <option value="">{t('checkouts.noActiveUsers')}</option>
                ) : (
                  borrowerOptions.map((borrower) => (
                    <option key={borrower.id} value={borrower.id}>
                      {borrower.full_name || 'Unnamed user'}{borrower.phone ? ' — ' + borrower.phone : ''}
                    </option>
                  ))
                )}
                <option value="__external__">{t('checkouts.externalBorrowerOption')}</option>
              </select>
              <p className="text-[10px] text-muted-foreground">
                {borrowerType === 'external' ? t('checkouts.externalBorrowerHint') : t('checkouts.internalBorrowerHint')}
              </p>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor={`checkout_borrower_name${idSuffix}`} className="text-xs font-semibold text-foreground">{t('checkouts.borrowerNameTechnician')} <span className="text-destructive">*</span></Label>
              <Input
                id={`checkout_borrower_name${idSuffix}`}
                required
                placeholder={borrowerType === 'external' ? t('checkouts.enterBorrowerName') : 'e.g. John Doe'}
                value={borrowerName}
                readOnly={borrowerType === 'profile'}
                onChange={(e) => setBorrowerName(e.target.value)}
                className="h-10 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor={`checkout_borrower_phone${idSuffix}`} className="text-xs font-semibold text-foreground">{t('checkouts.borrowerPhone')}</Label>
              <Input
                id={`checkout_borrower_phone${idSuffix}`}
                placeholder={borrowerType === 'external' ? t('checkouts.enterPhoneOptional') : 'e.g. 081-234-5678'}
                value={borrowerPhone}
                readOnly={borrowerType === 'profile'}
                onChange={(e) => setBorrowerPhone(e.target.value)}
                className="h-10 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
              />
            </div>
          </div>

          {/* Borrow Type Selector */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold text-foreground">{t('checkouts.loanType')}</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBorrowType('standard')}
                className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer flex flex-col justify-between ${
                  borrowType === 'standard'
                    ? 'bg-indigo-500/10 border-indigo-600 dark:border-indigo-400 ring-1 ring-indigo-500/30 text-foreground'
                    : 'bg-muted/30 hover:bg-muted/60 border-border/70 text-muted-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-xs text-foreground">
                  <Clock className={`w-3.5 h-3.5 ${borrowType === 'standard' ? 'text-indigo-600 dark:text-indigo-400' : 'text-muted-foreground'}`} />
                  <span>{t('checkouts.standardLoan')}</span>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">
                  {t('checkouts.standardLoanDesc')}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setBorrowType('indefinite')}
                className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer flex flex-col justify-between ${
                  borrowType === 'indefinite'
                    ? 'bg-primary/10 border-primary ring-1 ring-primary/30 text-foreground'
                    : 'bg-muted/30 hover:bg-muted/60 border-border/70 text-muted-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-xs text-primary">
                  <InfinityIcon className="w-3.5 h-3.5 text-primary" />
                  <span>{t('checkouts.indefiniteLoan')}</span>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">
                  {t('checkouts.indefiniteLoanDesc')}
                </p>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor={`checkout_borrower_dept${idSuffix}`} className="text-xs font-semibold text-foreground">{t('checkouts.borrowerDepartment')}</Label>
              <Input
                id={`checkout_borrower_dept${idSuffix}`}
                placeholder={t('checkouts.departmentPlaceholder')}
                value={borrowerDepartment}
                onChange={(e) => setBorrowerDepartment(e.target.value)}
                className="h-10 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
              />
            </div>

            {borrowType === 'standard' ? (
              <div className="space-y-1">
                <Label htmlFor={`checkout_return_date${idSuffix}`} className="text-xs font-semibold text-foreground flex items-center gap-1">
                  <Calendar className="w-3 h-3" aria-hidden="true" />
                  <span>{t('checkouts.expectedReturnDate')} <span className="text-destructive">*</span></span>
                </Label>
                <Input
                  id={`checkout_return_date${idSuffix}`}
                  type="date"
                  required
                  value={expectedReturnDate}
                  onChange={(e) => setExpectedReturnDate(e.target.value)}
                  className="h-10 sm:h-9 text-base sm:text-xs rounded-lg font-semibold bg-background border border-input"
                />
              </div>
            ) : (
              <div className="p-2.5 rounded-lg bg-slate-500/10 dark:bg-slate-900/40 border border-slate-500/20 flex items-start gap-2">
                <InfinityIcon className="w-4 h-4 shrink-0 mt-0.5 text-slate-600 dark:text-slate-400" />
                <div className="space-y-0.5 min-w-0">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    {t('checkouts.noReturnDate')}
                  </div>
                  <div className="text-[10px] text-muted-foreground leading-tight">
                    {t('checkouts.noReturnDateDesc')}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor={`checkout_purpose${idSuffix}`} className="text-xs font-semibold text-foreground">{t('checkouts.purposeLabel')}</Label>
            <Input
              id={`checkout_purpose${idSuffix}`}
              placeholder={t('checkouts.purposePlaceholder')}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className="h-10 sm:h-9 text-base sm:text-xs rounded-lg bg-background border border-input"
            />
          </div>
        </div>
      </div>

      {/* Step 4: Checkout Cart & Multi-SN Batch Inputs */}
      <Card className="rounded-xl bg-card border border-border shadow-xs">
        <CardHeader className="border-b border-border/40 pb-3 flex items-center justify-between">
          <CardTitle className="text-sm font-bold flex items-center gap-2 text-foreground">
            <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
              <Layers className="w-4 h-4" />
            </div>
            <span>
              {t('checkouts.step4Cart', {
                itemCount: cart.length,
                itemLabel: cart.length === 1 ? t('common.item') : t('common.items'),
                unitCount: totalUnits,
                unitLabel: totalUnits === 1 ? t('common.unit') : t('common.units')
              })}
            </span>
          </CardTitle>

          {cart.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setCart([]);
                setQtyDrafts({});
                setBatchInputText({});
                setShowBatchInput({});
              }}
              className="min-h-[44px] sm:min-h-7 sm:h-7 px-2 text-[11px] text-muted-foreground hover:text-destructive cursor-pointer"
            >
              {t('withdrawals.clearCart')}
            </Button>
          )}
        </CardHeader>

        <CardContent className="pt-4 space-y-3">
          {cart.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground text-xs bg-muted/15 rounded-xl border border-dashed border-border/60">
              {t('checkouts.noItemsSelected')}
            </div>
          ) : (
            <div className="space-y-3.5 max-h-95 overflow-y-auto pr-1">
              {cart.map((item) => {
                const sns = item.serial_numbers || [''];
                const filledSNCount = sns.filter(s => s && s.trim()).length;
                const isMulti = item.quantity > 1;
                const isBatchOpen = showBatchInput[item.item_id];
                const qtyDisplayValue = qtyDrafts[item.item_id] !== undefined ? qtyDrafts[item.item_id] : String(item.quantity);

                return (
                  <div key={item.item_id} className="p-3.5 rounded-xl bg-card border border-border shadow-xs space-y-3">
                    {/* Item Header & Delete */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-xs text-foreground line-clamp-1">{item.item_name}</p>
                        <div className="flex items-center gap-2 text-[10px] text-muted-foreground font-mono mt-0.5">
                          {item.sku && <span>SKU: {item.sku}</span>}
                          <span>• {t('common.inStock')}: {item.availableStock} {item.unit || t('common.piece')}</span>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRemoveFromCart(item.item_id)}
                        className="min-h-[44px] min-w-[44px] sm:h-6 sm:w-6 sm:min-h-0 sm:min-w-0 flex items-center justify-center text-muted-foreground hover:text-destructive rounded-lg shrink-0 cursor-pointer"
                        title={t('common.delete')}
                        aria-label={t('common.delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </Button>
                    </div>

                    {/* Quantity Controls */}
                    <div className="flex items-center justify-between gap-2 bg-muted/30 p-2 rounded-lg border border-border/40">
                      <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                        <Hash className="w-3.5 h-3.5 text-indigo-500" aria-hidden="true" />
                        <span>{t('checkouts.checkoutQuantity', { unit: item.unit || t('common.piece') })}</span>
                      </span>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          disabled={item.quantity <= 1}
                          onClick={() => handleUpdateQuantity(item.item_id, item.quantity - 1)}
                          aria-label={t('common.previous', 'Previous')}
                          className="min-h-[44px] min-w-[44px] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0 rounded-lg text-xs flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" aria-hidden="true" />
                        </Button>

                        <Input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          aria-label={t('checkouts.checkoutQuantity', { unit: item.unit || t('common.piece') })}
                          value={qtyDisplayValue}
                          onChange={(e) => handleQtyInputChange(item.item_id, e.target.value)}
                          onBlur={() => handleQtyInputCommit(item.item_id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleQtyInputCommit(item.item_id);
                            }
                          }}
                          className="h-10 sm:h-7 w-16 text-center text-base sm:text-xs font-semibold font-mono rounded-lg p-0"
                        />

                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          disabled={item.quantity >= item.availableStock}
                          onClick={() => handleUpdateQuantity(item.item_id, item.quantity + 1)}
                          aria-label={t('common.add', 'Add')}
                          className="min-h-[44px] min-w-[44px] sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0 rounded-lg text-xs flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>

                    {/* Single-SN Input Mode (Quantity = 1) */}
                    {!isMulti ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <Label htmlFor={`checkout-sn-${item.item_id}${idSuffix}`} className="text-[10px] font-semibold text-muted-foreground flex items-center gap-1">
                            <Barcode className="w-3 h-3 text-indigo-500" aria-hidden="true" />
                            <span>{t('checkouts.serialNumberIdentifier')}</span>
                          </Label>
                          {sns[0] && (
                            <span className="text-[9px] font-semibold text-emerald-600 bg-emerald-500/10 px-1.5 py-0.5 rounded">
                              {t('checkouts.specifiedBadge')}
                            </span>
                          )}
                        </div>
                        <Input
                          id={`checkout-sn-${item.item_id}${idSuffix}`}
                          ref={(el) => {
                            snInputRefs.current[`${item.item_id}:0`] = el;
                          }}
                          placeholder={t('checkouts.scanOrTypeSn')}
                          value={sns[0] || ''}
                          onChange={(e) => handleUpdateItemSN(item.item_id, 0, e.target.value)}
                          onKeyDown={(e) => handleSnKeyDown(e, item.item_id, 0, 1)}
                          className="h-10 sm:h-8 text-base sm:text-xs rounded-lg font-mono"
                        />
                      </div>
                    ) : (
                      /* Multi-SN Batch Input Mode (Quantity > 1) */
                      <div className="space-y-2.5 pt-1 border-t border-border/50">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-foreground flex items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
                            <span>{t('checkouts.serialNumbersTitle', { count: item.quantity, unitLabel: item.quantity === 1 ? t('common.unit') : t('common.units') })}</span>
                          </span>

                          <div className="flex items-center gap-1.5">
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-lg border ${
                              filledSNCount === item.quantity
                                ? 'bg-emerald-500/15 text-emerald-600 border-emerald-500/30'
                                : filledSNCount > 0
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                : 'bg-muted text-muted-foreground border-border/50'
                            }`}>
                              {t('checkouts.filledCount', { filled: filledSNCount, total: item.quantity })}
                            </span>

                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              aria-expanded={isBatchOpen}
                              onClick={() => setShowBatchInput(prev => ({ ...prev, [item.item_id]: !prev[item.item_id] }))}
                              className="min-h-[44px] sm:min-h-6 sm:h-6 px-2 text-[10px] font-semibold text-indigo-600 hover:bg-indigo-500/10 rounded-lg gap-1 cursor-pointer"
                              title={t('checkouts.batchPaste')}
                            >
                              <ClipboardPaste className="w-3 h-3" aria-hidden="true" />
                              <span>{isBatchOpen ? t('checkouts.closeBatch') : t('checkouts.batchPaste')}</span>
                            </Button>
                          </div>
                        </div>

                        {/* Batch Paste / Scanner Bar */}
                        {isBatchOpen && (
                          <div className="p-2.5 rounded-lg bg-indigo-500/5 dark:bg-indigo-950/20 border border-indigo-500/20 space-y-2 animate-in fade-in duration-200">
                            <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                              <span className="font-semibold text-indigo-600 dark:text-indigo-400 flex items-center gap-1">
                                <ClipboardPaste className="w-3 h-3 inline" aria-hidden="true" />
                                <span>{t('checkouts.batchPastePrompt')}</span>
                              </span>
                              {filledSNCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleClearItemSNs(item.item_id)}
                                  className="text-destructive hover:underline text-[10px]"
                                >
                                  {t('checkouts.clearAllSns')}
                                </button>
                              )}
                            </div>
                            <div className="flex gap-1.5">
                              <Input
                                aria-label={t('checkouts.batchSnPlaceholder')}
                                placeholder={t('checkouts.batchSnPlaceholder')}
                                value={batchInputText[item.item_id] || ''}
                                onChange={(e) => setBatchInputText(prev => ({ ...prev, [item.item_id]: e.target.value }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleApplyBatchSN(item.item_id);
                                  }
                                }}
                                className="h-10 sm:h-8 text-base sm:text-xs font-mono rounded-lg flex-1"
                              />
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleApplyBatchSN(item.item_id)}
                                className="min-h-[44px] sm:min-h-8 sm:h-8 px-3 bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold rounded-lg cursor-pointer shrink-0"
                              >
                                {t('checkouts.importButton')}
                              </Button>
                            </div>
                          </div>
                        )}

                        {/* Individual Unit S/N Input Slots */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto pr-1">
                          {sns.map((snVal, sIdx) => (
                            <div key={sIdx} className="flex items-center gap-1.5 bg-muted/20 p-1.5 rounded-lg border border-border/40">
                              <span className="text-[10px] font-semibold text-muted-foreground w-12 shrink-0 text-right">
                                {t('checkouts.unitSlot', { index: sIdx + 1 })}
                              </span>
                              <Input
                                aria-label={t('checkouts.snSlotPlaceholder', { index: sIdx + 1 })}
                                ref={(el) => {
                                  snInputRefs.current[`${item.item_id}:${sIdx}`] = el;
                                }}
                                placeholder={t('checkouts.snSlotPlaceholder', { index: sIdx + 1 })}
                                value={snVal}
                                onChange={(e) => handleUpdateItemSN(item.item_id, sIdx, e.target.value)}
                                onKeyDown={(e) => handleSnKeyDown(e, item.item_id, sIdx, sns.length)}
                                className="h-10 sm:h-7 text-base sm:text-[11px] rounded-lg font-mono flex-1 p-2 sm:p-1.5"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Submit Button */}
          <Button
            type="submit"
            disabled={submitting || cart.length === 0 || !selectedProjectId}
            className="w-full h-12 sm:h-10 min-h-[44px] rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm sm:text-xs gap-2 cursor-pointer shadow-xs transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>
              {submitting 
                ? t('common.saving') 
                : t('checkouts.confirmCheckoutBtn', {
                    count: totalUnits,
                    unitLabel: totalUnits === 1 ? t('common.unit') : t('common.units')
                  })
              }
            </span>
          </Button>
        </CardContent>
      </Card>
    </form>
  );

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left Column: Project Location & Item Selection (7 Cols) */}
        <div className="lg:col-span-7 space-y-5">
          {/* Step 1: Project & Location Picker */}
          <Card className="rounded-xl bg-card border border-border shadow-xs">
            <CardHeader className="border-b border-border/40 pb-3">
              <CardTitle className="text-sm font-bold flex items-center gap-2 text-foreground">
                <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <Building2 className="w-4 h-4" />
                </div>
                <span>{t('checkouts.step1Location')}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-3">
              <ProjectLocationSelector
                projects={projects}
                value={selectedProjectId}
                onChange={(id) => {
                  setSelectedProjectId(id);
                  setCart([]); // Clear cart when project changes
                  setQtyDrafts({});
                }}
                allowAll={true}
                allLabel={t('withdrawals.allLocationsLabel', '-- ทุกโครงการและคลังสินค้า (ยอดรวมทั้งระบบ) --')}
                required={false}
                mode="unified"
                label={t('checkouts.step1Location')}
                showSummaryCard={selectedProjectId !== 'all'}
              />

              {selectedProjectId && (
                <div className="flex items-center justify-between text-xs text-muted-foreground bg-indigo-500/5 dark:bg-indigo-950/20 p-2.5 rounded-lg border border-indigo-500/20">
                  <span className="flex items-center gap-1.5 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{selectedProjectId === 'all' ? t('checkouts.availableInAllWarehouses', 'พร้อมให้ยืม (รวมทุกคลัง)') : t('checkouts.availableInWarehouse')}</span>
                  </span>
                  <span className="font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
                    {availableItems.length} {availableItems.length === 1 ? t('common.item') : t('common.items')}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Step 2: Paginated & Filterable Item Catalog */}
          <Card className="rounded-xl bg-card border border-border shadow-xs">
            <CardHeader className="border-b border-border/40 pb-3">
              <CardTitle className="text-sm font-bold flex items-center gap-2 text-foreground">
                <div className="p-1.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
                  <Package className="w-4 h-4" />
                </div>
                <span>{t('checkouts.step2SelectItems')}</span>
              </CardTitle>
            </CardHeader>

            <CardContent className="pt-4">
              {!selectedProjectId ? (
                <div className="py-12 text-center text-muted-foreground text-xs space-y-1 bg-muted/20 rounded-xl border border-dashed border-border/60">
                  <Building2 className="w-8 h-8 mx-auto mb-2 opacity-40 stroke-1" aria-hidden="true" />
                  <p className="font-semibold text-foreground">{t('checkouts.selectLocationFirst')}</p>
                  <p className="text-[11px]">{t('checkouts.selectLocationFirstDesc')}</p>
                </div>
              ) : (
                <PosCatalogGrid
                  items={availableItems}
                  categories={categories}
                  cartQuantityById={cartQuantityById}
                  onAddItem={handleAddToCart}
                  disabled={!selectedProjectId}
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  searchPlaceholder={t('checkouts.searchPlaceholder')}
                  selectedCategory={selectedCategory}
                  onCategoryChange={setSelectedCategory}
                  stockFilter={stockFilter}
                  onStockFilterChange={setStockFilter}
                  defaultPageSize={12}
                />
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Desktop Checkout Details & Cart (5 Cols) */}
        <div className="hidden lg:block lg:col-span-5">
          {!isMobileCartOpen && renderCheckoutForm('-desktop')}
        </div>

      </div>

      {/* Mobile/Tablet Floating Bottom Cart Bar */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 p-3 sm:p-4 pb-[max(1rem,env(safe-area-inset-bottom))] z-40 bg-background/95 backdrop-blur-md border-t border-border shadow-2xl">
          <Button
            type="button"
            onClick={() => setIsMobileCartOpen(true)}
            className="w-full h-12 min-h-[48px] rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-semibold shadow-xs flex items-center justify-between px-4 gap-2 border border-primary cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-white/20">
                <ShoppingCart className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="text-left">
                <p className="text-xs font-extrabold uppercase tracking-wide">{t('checkouts.posTab')}</p>
                <p className="text-[11px] font-mono opacity-90">
                  {cart.length} {cart.length === 1 ? t('common.item') : t('common.items')} ({totalUnits} {totalUnits === 1 ? t('common.unit') : t('common.units')})
                </p>
              </div>
            </div>
            <span className="text-xs font-extrabold bg-white/20 px-3 py-1 rounded-lg">
              {t('withdrawals.viewCartAndSubmit', 'View Cart & Submit →')}
            </span>
          </Button>
        </div>
      )}

      {/* Mobile/Tablet Cart Sheet */}
      <PosCartSheet
        open={isMobileCartOpen}
        onOpenChange={setIsMobileCartOpen}
        isSubmitting={submitting}
        title={t('checkouts.step4Cart', {
          itemCount: cart.length,
          itemLabel: cart.length === 1 ? t('common.item') : t('common.items'),
          unitCount: totalUnits,
          unitLabel: totalUnits === 1 ? t('common.unit') : t('common.units')
        })}
        description={t('checkouts.step3Borrower')}
        srOnlyHeader={true}
      >
        {isMobileCartOpen && renderCheckoutForm('-mobile')}
      </PosCartSheet>

      {/* Signature Required Gate Modal */}
      <SignatureRequiredModal 
        isOpen={showSigModal} 
        onClose={() => setShowSigModal(false)} 
      />
    </div>
  );
};

export default CheckoutPosTerminal;
