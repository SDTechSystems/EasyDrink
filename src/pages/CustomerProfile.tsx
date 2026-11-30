import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, AtSign, Banknote, Edit2, FileImage, HandCoins, Mail, MapPin, MessageCircle, Phone, PiggyBank,
  Receipt as ReceiptIcon, ShoppingBag, ShoppingCart, Undo2, UserRound, Wallet,
} from 'lucide-react';
import { db, type TransactionItemRecord } from '@/lib/db';
import { useAuth } from '@/hooks/use-auth';
import LockedPage from '@/components/LockedPage';
import CustomerFormDialog from '@/components/CustomerFormDialog';
import CustomerStatement from '@/components/CustomerStatement';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { CURRENCY_SYMBOL, NUMBER_LOCALE } from '@/lib/currency';
import { getDateLocale } from '@/i18n';
import type { StatementLine } from '@/lib/customer-statement';
import {
  addCustomerCredit,
  applyCreditToDebts,
  creditBalance,
  CREDIT_METHOD_CATEGORY,
  recordCustomerPayment,
  whatsappNumber,
  whatsappUserUrl,
} from '@/lib/customer-account';

type CreditMode = 'add' | 'refund';

/** Perfil del cliente: datos, compras, fiados, abonos y saldo a favor en un solo lugar. */
export default function CustomerProfilePage() {
  const { id } = useParams();
  const customerId = Number(id);
  const navigate = useNavigate();
  const { can, currentUser } = useAuth();
  const { t, i18n } = useTranslation('settings');
  const dateLocale = getDateLocale(i18n.language);
  const rp = (n: number) => `${CURRENCY_SYMBOL} ${Math.round(n).toLocaleString(NUMBER_LOCALE)}`;

  const [editOpen, setEditOpen] = useState(false);
  const [statementOpen, setStatementOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [creditMode, setCreditMode] = useState<CreditMode | null>(null);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditNote, setCreditNote] = useState('');
  const [saving, setSaving] = useState(false);

  const customer = useLiveQuery(() => (customerId ? db.customers.get(customerId) : undefined), [customerId]);
  const transactions = useLiveQuery(
    async () => {
      const all = await db.transactions.filter((tx) => tx.customerId === customerId).toArray();
      return all.sort((a, b) => +new Date(b.date) - +new Date(a.date));
    },
    [customerId],
  );
  const debts = useLiveQuery(() => db.debts.where('customerId').equals(customerId).toArray(), [customerId]);
  const payments = useLiveQuery(async () => {
    const ids = (await db.debts.where('customerId').equals(customerId).toArray()).map((d) => d.id!);
    if (!ids.length) return [];
    const list = await db.debtPayments.where('debtId').anyOf(ids).toArray();
    return list.sort((a, b) => +new Date(b.date) - +new Date(a.date));
  }, [customerId]);
  const items = useLiveQuery(async () => {
    const ids = (await db.debts.where('customerId').equals(customerId).toArray()).map((d) => d.transactionId);
    return ids.length ? db.transactionItems.where('transactionId').anyOf(ids).toArray() : [];
  }, [customerId]);
  const paymentMethods = useLiveQuery(() => db.paymentMethods.toArray());
  const storeSettings = useLiveQuery(() => db.storeSettings.toCollection().first());

  const itemsByTx = useMemo(() => {
    const map = new Map<number, TransactionItemRecord[]>();
    for (const it of items ?? []) {
      const list = map.get(it.transactionId) ?? [];
      list.push(it);
      map.set(it.transactionId, list);
    }
    return map;
  }, [items]);

  if (!can('manage_customers')) {
    return <LockedPage title={t('customers.locked.title')} permissionLabel={t('customers.locked.permissionLabel')} />;
  }

  if (customer === undefined && transactions === undefined) return null;
  if (!customer || customer.isDeleted) {
    return (
      <div className="px-4 pt-6 space-y-4 text-center">
        <p className="text-sm text-muted-foreground">{t('customerProfile.notFound')}</p>
        <Button variant="outline" onClick={() => navigate('/customers')}>{t('customerProfile.backToList')}</Button>
      </div>
    );
  }

  const txById = new Map((transactions ?? []).map((tx) => [tx.id, tx]));
  const completed = (transactions ?? []).filter((tx) => tx.status !== 'open');
  const totalSpent = completed.reduce((s, tx) => s + tx.total, 0);
  const lastPurchase = completed[0]?.date;
  const pending = (debts ?? [])
    .filter((d) => d.status !== 'paid' && d.remainingAmount > 0)
    .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
  const owed = pending.reduce((s, d) => s + d.remainingAmount, 0);
  const credit = creditBalance(customer);
  const movements = [...(customer.creditMovements ?? [])].reverse();
  const cashMethods = (paymentMethods ?? []).filter((m) => m.category !== CREDIT_METHOD_CATEGORY);
  const methodName = (mid: number) => paymentMethods?.find((m) => m.id === mid)?.name ?? t('debts.deletedMethodFallback');
  const wa = whatsappNumber(customer.phone);

  const statementLines: StatementLine[] = pending.map((d) => {
    const tx = txById.get(d.transactionId);
    return {
      date: new Date(tx?.date ?? d.createdAt),
      items: (itemsByTx.get(d.transactionId) ?? []).map((i) => ({ name: i.productName, quantity: i.quantity, subtotal: i.subtotal })),
      original: d.originalAmount,
      paid: d.originalAmount - d.remainingAmount,
      remaining: d.remainingAmount,
    };
  });

  const openPayment = () => {
    setPaymentAmount(owed > 0 ? String(owed) : '');
    setPaymentMethodId(cashMethods[0]?.id?.toString() ?? '');
    setPaymentNotes('');
    setPaymentOpen(true);
  };

  const savePayment = async () => {
    const amount = Math.round(Number(paymentAmount) || 0);
    if (amount <= 0) return toast.error(t('customerProfile.toast.invalidAmount'));
    if (!paymentMethodId) return toast.error(t('debts.toast.selectMethod'));
    setSaving(true);
    try {
      const { toCredit } = await recordCustomerPayment({
        debts: pending,
        customerId,
        amount,
        paymentMethodId: Number(paymentMethodId),
        notes: paymentNotes.trim() || undefined,
        userId: currentUser?.id,
      });
      setPaymentOpen(false);
      if (toCredit > 0) toast.success(t('debtsAccount.toast.excessToCredit', { amount: rp(toCredit) }));
      else toast.success(amount >= owed ? t('debts.toast.paidOff') : t('debts.toast.recorded'));
    } catch {
      toast.error(t('debts.toast.failed'));
    } finally {
      setSaving(false);
    }
  };

  const openCredit = (mode: CreditMode) => {
    setCreditMode(mode);
    setCreditAmount(mode === 'refund' ? String(Math.max(0, credit)) : '');
    setCreditNote('');
  };

  const saveCredit = async () => {
    const amount = Math.round(Number(creditAmount) || 0);
    if (amount <= 0) return toast.error(t('customerProfile.toast.invalidAmount'));
    if (creditMode === 'refund' && amount > credit) return toast.error(t('customerProfile.toast.notEnoughCredit'));
    setSaving(true);
    try {
      if (creditMode === 'refund') {
        await addCustomerCredit(customerId, -amount, creditNote.trim() || t('customerProfile.refund.defaultNote'));
        toast.success(t('customerProfile.toast.refunded', { amount: rp(amount) }));
      } else {
        await addCustomerCredit(customerId, amount, creditNote.trim() || t('debtsAccount.credit.defaultNote'));
        toast.success(t('debtsAccount.toast.creditAdded'));
      }
      setCreditMode(null);
    } catch {
      toast.error(t('debts.toast.failed'));
    } finally {
      setSaving(false);
    }
  };

  const applyCreditOnDebts = async () => {
    setSaving(true);
    try {
      const applied = await applyCreditToDebts(customerId, pending, currentUser?.id);
      toast.success(t('debtsAccount.toast.creditUsed', { amount: rp(applied) }));
    } catch {
      toast.error(t('debts.toast.failed'));
    } finally {
      setSaving(false);
    }
  };

  const newSale = () => navigate('/cashier', { state: { customerId, customerName: customer.name } });

  return (
    <div className="px-4 pt-6 pb-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => navigate('/customers')} aria-label={t('customerProfile.backToList')}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <h1 className="text-xl font-bold flex items-center gap-2 min-w-0">
            <UserRound className="w-5 h-5 text-primary shrink-0" />
            <span className="truncate">{customer.name}</span>
          </h1>
        </div>
        <Button variant="outline" size="sm" className="h-9 gap-1.5 shrink-0" onClick={() => setEditOpen(true)}>
          <Edit2 className="w-3.5 h-3.5" /> {t('customerProfile.edit')}
        </Button>
      </div>

      <Card className="border-0 shadow-sm">
        <CardContent className="p-3 space-y-1.5">
          {customer.phone && (
            <p className="text-sm text-muted-foreground flex items-center gap-2 flex-wrap">
              <Phone className="w-3.5 h-3.5" />
              <a href={`tel:${customer.phone}`} className="underline-offset-2 hover:underline">{customer.phone}</a>
              {wa && (
                <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-success font-semibold">
                  <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                </a>
              )}
            </p>
          )}
          {customer.whatsappUser && (
            <p className="text-sm text-muted-foreground flex items-center gap-2 min-w-0">
              <AtSign className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{customer.whatsappUser}</span>
              <a href={whatsappUserUrl(customer.whatsappUser)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-success font-semibold shrink-0">
                <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
              </a>
            </p>
          )}
          {customer.email && <p className="text-sm text-muted-foreground flex items-center gap-2 min-w-0"><Mail className="w-3.5 h-3.5 shrink-0" /> <span className="truncate">{customer.email}</span></p>}
          {customer.address && <p className="text-sm text-muted-foreground flex items-center gap-2"><MapPin className="w-3.5 h-3.5 shrink-0" /> {customer.address}</p>}
          {customer.notes && <p className="text-sm text-muted-foreground italic">{customer.notes}</p>}
          <p className="text-[11px] text-muted-foreground">
            {t('customerProfile.since', { date: format(new Date(customer.createdAt), 'dd MMM yyyy', { locale: dateLocale }) })}
            {lastPurchase ? ` · ${t('customerProfile.lastPurchase', { date: format(new Date(lastPurchase), 'dd MMM yyyy', { locale: dateLocale }) })}` : ''}
          </p>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-warning/10 p-3">
          <p className="text-[10px] text-muted-foreground">{t('debtsAccount.owes')}</p>
          <p className="text-lg font-bold text-warning">{rp(owed)}</p>
        </div>
        <div className="rounded-xl bg-success/10 p-3">
          <p className="text-[10px] text-muted-foreground">{t('debtsAccount.creditLabel')}</p>
          <p className="text-lg font-bold text-success">{rp(credit)}</p>
        </div>
        <div className="rounded-xl bg-muted/50 p-3">
          <p className="text-[10px] text-muted-foreground">{t('customers.viewDialog.summary.totalTransactions')}</p>
          <p className="text-lg font-bold">{completed.length}</p>
        </div>
        <div className="rounded-xl bg-primary/5 p-3">
          <p className="text-[10px] text-muted-foreground">{t('customers.viewDialog.summary.totalSpent')}</p>
          <p className="text-lg font-bold text-primary">{rp(totalSpent)}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {can('create_transaction') && (
          <Button className="h-11 gap-1.5 col-span-2" onClick={newSale}>
            <ShoppingCart className="w-4 h-4" /> {t('customerProfile.actions.newSale')}
          </Button>
        )}
        <Button variant="outline" className="h-11 gap-1.5 text-xs" onClick={openPayment}>
          <Banknote className="w-4 h-4" /> {t('debts.recordPayment')}
        </Button>
        <Button variant="outline" className="h-11 gap-1.5 text-xs" onClick={() => openCredit('add')}>
          <PiggyBank className="w-4 h-4" /> {t('debtsAccount.addCredit')}
        </Button>
        {credit > 0 && owed > 0 && (
          <Button variant="outline" className="h-11 gap-1.5 text-xs" onClick={applyCreditOnDebts} disabled={saving}>
            <Wallet className="w-4 h-4" /> {t('customerProfile.actions.useCreditOnDebts')}
          </Button>
        )}
        {credit > 0 && (
          <Button variant="outline" className="h-11 gap-1.5 text-xs" onClick={() => openCredit('refund')}>
            <Undo2 className="w-4 h-4" /> {t('customerProfile.actions.refundCredit')}
          </Button>
        )}
        {pending.length > 0 && (
          <Button variant="outline" className="h-11 gap-1.5 text-xs" onClick={() => setStatementOpen(true)}>
            <FileImage className="w-4 h-4" /> {t('debtsAccount.statement')}
          </Button>
        )}
      </div>

      <Tabs defaultValue="purchases">
        <TabsList className="grid w-full grid-cols-4 h-auto">
          <TabsTrigger value="purchases" className="text-[11px] px-1 py-1.5">{t('customerProfile.tabs.purchases')}</TabsTrigger>
          <TabsTrigger value="debts" className="text-[11px] px-1 py-1.5">{t('customerProfile.tabs.debts')}</TabsTrigger>
          <TabsTrigger value="credit" className="text-[11px] px-1 py-1.5">{t('customerProfile.tabs.credit')}</TabsTrigger>
          <TabsTrigger value="payments" className="text-[11px] px-1 py-1.5">{t('customerProfile.tabs.payments')}</TabsTrigger>
        </TabsList>

        <TabsContent value="purchases" className="space-y-2 mt-3">
          {(transactions ?? []).length === 0 ? (
            <div className="text-center py-8">
              <ShoppingBag className="w-10 h-10 mx-auto text-muted-foreground/30 mb-2" />
              <p className="text-xs text-muted-foreground">{t('customers.viewDialog.empty')}</p>
            </div>
          ) : (transactions ?? []).map((tx) => {
            const debt = debts?.find((d) => d.transactionId === tx.id);
            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => navigate(`/history?txId=${tx.id}`)}
                className="w-full text-left rounded-lg border border-border p-2.5 hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <Badge variant="secondary" className="text-[10px] shrink-0">{tx.receiptNumber}</Badge>
                    {tx.status === 'open' && <Badge className="text-[9px] bg-warning/15 text-warning shrink-0">{t('transactionHistory.badges.open')}</Badge>}
                    {debt && debt.status !== 'paid' && <Badge className="text-[9px] bg-warning/15 text-warning shrink-0">{t('transactionHistory.badges.debt')}</Badge>}
                    {tx.creditUsed ? <Badge className="text-[9px] bg-success/15 text-success shrink-0">{t('customerProfile.badges.paidWithCredit')}</Badge> : null}
                    {tx.creditAdded ? <Badge className="text-[9px] bg-primary/10 text-primary shrink-0">{t('customerProfile.badges.changeToCredit', { amount: rp(tx.creditAdded) })}</Badge> : null}
                  </div>
                  <span className="text-sm font-bold text-primary shrink-0">{rp(tx.total)}</span>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">{format(new Date(tx.date), 'dd MMM yyyy, HH:mm', { locale: dateLocale })}</p>
              </button>
            );
          })}
        </TabsContent>

        <TabsContent value="debts" className="space-y-2 mt-3">
          {(debts ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center">{t('customerProfile.empty.debts')}</p>
          ) : [...(debts ?? [])].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt)).map((d) => {
            const tx = txById.get(d.transactionId);
            const txItems = itemsByTx.get(d.transactionId) ?? [];
            const paid = d.status === 'paid' || d.remainingAmount <= 0;
            return (
              <button key={d.id} type="button" className="w-full text-left rounded-lg border p-3" onClick={() => navigate(`/history?txId=${d.transactionId}`)}>
                <div className="flex justify-between gap-3">
                  <p className="text-[11px] text-muted-foreground">{format(new Date(tx?.date ?? d.createdAt), 'dd MMM yyyy, HH:mm', { locale: dateLocale })}</p>
                  {paid
                    ? <Badge variant="secondary" className="text-[10px] text-success">{t('debts.detail.status.paid')}</Badge>
                    : <p className="text-sm font-bold text-warning">{rp(d.remainingAmount)}</p>}
                </div>
                <p className="text-xs mt-1">{txItems.map((i) => `${i.quantity} × ${i.productName}`).join(', ') || tx?.receiptNumber}</p>
                {!paid && d.remainingAmount < d.originalAmount && (
                  <p className="text-[10px] text-success mt-0.5">{t('debtsAccount.partiallyPaid', { paid: rp(d.originalAmount - d.remainingAmount), total: rp(d.originalAmount) })}</p>
                )}
                {paid && <p className="text-[10px] text-muted-foreground mt-0.5">{rp(d.originalAmount)}</p>}
              </button>
            );
          })}
        </TabsContent>

        <TabsContent value="credit" className="space-y-2 mt-3">
          <p className="text-[11px] text-muted-foreground">{t('customerProfile.creditHelp')}</p>
          {movements.length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center">{t('customerProfile.empty.credit')}</p>
          ) : movements.map((m) => (
            <button
              key={m.id}
              type="button"
              disabled={!m.transactionId}
              onClick={() => m.transactionId && navigate(`/history?txId=${m.transactionId}`)}
              className="w-full text-left flex justify-between gap-3 rounded-lg border p-2.5 disabled:cursor-default"
            >
              <div className="min-w-0">
                <p className="text-xs">{m.note}</p>
                <p className="text-[10px] text-muted-foreground">{format(new Date(m.date), 'dd MMM yyyy, HH:mm', { locale: dateLocale })}</p>
              </div>
              <p className={`text-sm font-bold shrink-0 ${m.amount >= 0 ? 'text-success' : 'text-muted-foreground'}`}>{m.amount >= 0 ? '+' : '−'} {rp(Math.abs(m.amount))}</p>
            </button>
          ))}
        </TabsContent>

        <TabsContent value="payments" className="space-y-2 mt-3">
          {(payments ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground py-6 text-center">{t('debts.detail.noInstallments')}</p>
          ) : (payments ?? []).map((p) => (
            <div key={p.id} className="flex justify-between gap-3 rounded-lg border p-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold flex items-center gap-1"><HandCoins className="w-3 h-3" /> {methodName(p.paymentMethodId)}</p>
                <p className="text-[10px] text-muted-foreground">{format(new Date(p.date), 'dd MMM yyyy, HH:mm', { locale: dateLocale })}{p.notes ? ` · ${p.notes}` : ''}</p>
              </div>
              <p className="text-sm font-bold text-success shrink-0">{rp(p.amount)}</p>
            </div>
          ))}
        </TabsContent>
      </Tabs>

      <CustomerFormDialog open={editOpen} onOpenChange={setEditOpen} customer={customer} />

      <Dialog open={paymentOpen} onOpenChange={setPaymentOpen}>
        <DialogContent className="max-w-[95vw] rounded-xl">
          <DialogHeader>
            <DialogTitle>{t('debts.recordPayment')} · {customer.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="rounded-lg bg-warning/10 p-3 flex justify-between items-center">
              <span className="text-sm">{t('debtsAccount.owes')}</span>
              <span className="font-bold text-warning">{rp(owed)}</span>
            </div>
            <div className="space-y-1.5">
              <Label>{t('debts.paymentDialog.amountLabel')}</Label>
              <Input type="number" inputMode="numeric" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} className="h-11 text-lg font-bold" />
              <p className="text-[11px] text-muted-foreground">{owed > 0 ? t('debtsAccount.paymentHint') : t('customerProfile.paymentNoDebtHint')}</p>
            </div>
            <div className="space-y-1.5">
              <Label>{t('debts.paymentDialog.methodLabel')}</Label>
              <Select value={paymentMethodId} onValueChange={setPaymentMethodId}>
                <SelectTrigger className="h-11"><SelectValue placeholder={t('debts.paymentDialog.methodPlaceholder')} /></SelectTrigger>
                <SelectContent>
                  {cashMethods.map((m) => <SelectItem key={m.id} value={String(m.id)}>{m.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{t('debts.paymentDialog.notesLabel')}</Label>
              <Textarea value={paymentNotes} onChange={(e) => setPaymentNotes(e.target.value)} placeholder={t('debts.paymentDialog.notesPlaceholder')} rows={2} />
            </div>
            <Button className="w-full h-11" onClick={savePayment} disabled={saving || !paymentMethodId || Number(paymentAmount) <= 0}>
              {saving ? t('debts.paymentDialog.saving') : t('debts.paymentDialog.save')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={creditMode !== null} onOpenChange={(open) => { if (!open) setCreditMode(null); }}>
        <DialogContent className="max-w-[95vw] sm:max-w-sm rounded-xl">
          <DialogHeader>
            <DialogTitle>
              {creditMode === 'refund' ? t('customerProfile.actions.refundCredit') : t('debtsAccount.addCredit')} · {customer.name}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {creditMode === 'refund' ? t('customerProfile.refund.help', { amount: rp(credit) }) : t('debtsAccount.credit.help')}
            </p>
            <Input type="number" inputMode="numeric" placeholder={t('debtsAccount.credit.amount')} value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} className="h-11" />
            <Input placeholder={t('debtsAccount.credit.note')} value={creditNote} onChange={(e) => setCreditNote(e.target.value)} className="h-11" />
            <Button className="w-full h-11" onClick={saveCredit} disabled={saving || Number(creditAmount) <= 0}>
              {creditMode === 'refund' ? t('customerProfile.refund.save') : t('debtsAccount.credit.save')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <CustomerStatement
        open={statementOpen}
        onOpenChange={setStatementOpen}
        storeName={storeSettings?.storeName || 'EasyDrink'}
        customerName={customer.name}
        phone={customer.phone}
        whatsappUser={customer.whatsappUser}
        lines={statementLines}
        credit={Math.max(0, credit)}
      />
    </div>
  );
}
