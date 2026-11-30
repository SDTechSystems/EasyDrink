import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Customer } from '@/lib/db';
import { useMemo, useState } from 'react';
import { Users as UsersIcon, Plus, Edit2, Trash2, Phone, Search, ArrowLeft, MessageCircle, Contact, AtSign, ChevronRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/use-auth';
import LockedPage from '@/components/LockedPage';
import CustomerFormDialog from '@/components/CustomerFormDialog';
import { creditBalance, whatsappNumber, whatsappUserUrl } from '@/lib/customer-account';
import { canPickContacts, pickContacts, planContactMerge } from '@/lib/contacts-import';
import { useTranslation } from 'react-i18next';
import { CURRENCY_SYMBOL, NUMBER_LOCALE } from '@/lib/currency';
import { cn } from '@/lib/utils';

type CustomerFilter = 'all' | 'debt' | 'credit';

export default function CustomersPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation('settings');
  const rp = (n: number) => `${CURRENCY_SYMBOL} ${Math.round(n).toLocaleString(NUMBER_LOCALE)}`;

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CustomerFilter>('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [editCustomer, setEditCustomer] = useState<Customer | null>(null);

  const customers = useLiveQuery(() => db.customers.where('isDeleted').equals(0).toArray());
  const debts = useLiveQuery(() => db.debts.toArray());

  const owedByCustomer = useMemo(() => {
    const map = new Map<number, number>();
    for (const d of debts ?? []) {
      if (!d.customerId || d.status === 'paid') continue;
      map.set(d.customerId, (map.get(d.customerId) ?? 0) + d.remainingAmount);
    }
    return map;
  }, [debts]);

  if (!can('manage_customers')) {
    return <LockedPage title={t('customers.locked.title')} permissionLabel={t('customers.locked.permissionLabel')} />;
  }

  const q = search.trim().toLowerCase();
  const filtered = (customers ?? [])
    .filter(c =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.phone.includes(search.trim()) ||
      (c.whatsappUser ?? '').includes(q.replace(/^@/, '')) ||
      c.email.toLowerCase().includes(q),
    )
    .filter(c => {
      if (filter === 'debt') return (owedByCustomer.get(c.id!) ?? 0) > 0;
      if (filter === 'credit') return creditBalance(c) > 0;
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const totalOwed = [...owedByCustomer.values()].reduce((s, v) => s + v, 0);
  const totalCredit = (customers ?? []).reduce((s, c) => s + Math.max(0, creditBalance(c)), 0);

  const openAdd = () => { setEditCustomer(null); setDialogOpen(true); };
  const openEdit = (c: Customer) => { setEditCustomer(c); setDialogOpen(true); };

  const importContacts = async () => {
    try {
      const picked = await pickContacts();
      if (!picked.length) return;
      const plan = planContactMerge(customers ?? [], picked);
      await db.transaction('rw', db.customers, async () => {
        for (const u of plan.updates) await db.customers.update(u.id, { phone: u.phone, updatedAt: new Date() });
        for (const n of plan.creates) {
          await db.customers.add({ name: n.name, phone: n.phone, email: '', address: '', notes: '', createdAt: new Date(), isDeleted: 0, deletedAt: null });
        }
      });
      toast.success(t('customers.contacts.result', { updated: plan.updates.length, created: plan.creates.length }));
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') toast.error(t('customers.contacts.error'));
    }
  };

  const handleDelete = async () => {
    if (deleteId) {
      await db.customers.update(deleteId, { isDeleted: 1, deletedAt: new Date() });
      setDeleteId(null);
      toast.success(t('customers.toast.deleted'));
    }
  };

  return (
    <div className="px-4 pt-6 pb-4 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate('/settings')}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <UsersIcon className="w-5 h-5 text-primary" />
            {t('customers.title')}
          </h1>
        </div>
        <Button size="sm" onClick={openAdd} className="h-9 gap-1.5">
          <Plus className="w-4 h-4" /> {t('customers.add')}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="bg-warning/10 p-3 rounded-lg">
          <p className="text-[10px] text-muted-foreground">{t('customers.summary.owed')}</p>
          <p className="text-lg font-bold text-warning">{rp(totalOwed)}</p>
        </div>
        <div className="bg-success/10 p-3 rounded-lg">
          <p className="text-[10px] text-muted-foreground">{t('customers.summary.credit')}</p>
          <p className="text-lg font-bold text-success">{rp(totalCredit)}</p>
        </div>
      </div>

      {canPickContacts() ? (
        <Button variant="outline" className="w-full h-10 gap-2 text-sm" onClick={importContacts}>
          <Contact className="w-4 h-4" /> {t('customers.contacts.button')}
        </Button>
      ) : (
        <p className="text-[11px] text-muted-foreground">{t('customers.contacts.unsupported')}</p>
      )}

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input placeholder={t('customers.searchPlaceholder')} value={search} onChange={e => setSearch(e.target.value)} className="pl-9 h-10" />
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {([
          ['all', t('customers.filters.all')],
          ['debt', t('customers.filters.debt')],
          ['credit', t('customers.filters.credit')],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            className={cn('h-9 rounded-md text-xs font-semibold transition-colors', filter === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground')}
          >
            {label}
          </button>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">{t('customers.count', { count: filtered.length })}</p>

      {filtered.length === 0 ? (
        <div className="text-center py-12">
          <UsersIcon className="w-12 h-12 mx-auto text-muted-foreground/30 mb-3" />
          <p className="text-sm text-muted-foreground">{t('customers.empty.title')}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={openAdd}>
            <Plus className="w-4 h-4 mr-1" /> {t('customers.empty.add')}
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map(c => {
            const owed = owedByCustomer.get(c.id!) ?? 0;
            const credit = creditBalance(c);
            const wa = whatsappNumber(c.phone);
            return (
              <Card key={c.id} className="border-0 shadow-sm">
                <CardContent className="p-3">
                  <div className="flex items-start justify-between gap-2">
                    <button type="button" className="flex-1 min-w-0 text-left" onClick={() => navigate(`/customers/${c.id}`)}>
                      <h3 className="text-sm font-semibold truncate">{c.name}</h3>
                      {c.phone && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                          <Phone className="w-3 h-3" /> {c.phone}
                        </p>
                      )}
                      {c.whatsappUser && (
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 min-w-0">
                          <AtSign className="w-3 h-3 shrink-0" /> <span className="truncate">{c.whatsappUser}</span>
                        </p>
                      )}
                      {(owed > 0 || credit > 0) && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {owed > 0 && <Badge variant="secondary" className="text-[10px] text-warning">{t('customers.badges.owes', { amount: rp(owed) })}</Badge>}
                          {credit > 0 && <Badge variant="secondary" className="text-[10px] text-success">{t('customers.badges.credit', { amount: rp(credit) })}</Badge>}
                        </div>
                      )}
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {(wa || c.whatsappUser) && (
                        <Button asChild variant="ghost" size="icon" className="h-8 w-8 text-success">
                          <a href={wa ? `https://wa.me/${wa}` : whatsappUserUrl(c.whatsappUser!)} target="_blank" rel="noreferrer" aria-label="WhatsApp">
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(c)} aria-label={t('customers.dialog.editTitle')}><Edit2 className="w-3.5 h-3.5" /></Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setDeleteId(c.id!)} aria-label={t('customers.deleteDialog.confirm')}><Trash2 className="w-3.5 h-3.5" /></Button>
                      <button type="button" onClick={() => navigate(`/customers/${c.id}`)} aria-label={t('customers.openProfile')}>
                        <ChevronRight className="w-4 h-4 text-muted-foreground" />
                      </button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <CustomerFormDialog open={dialogOpen} onOpenChange={setDialogOpen} customer={editCustomer} />

      <AlertDialog open={!!deleteId} onOpenChange={() => setDeleteId(null)}>
        <AlertDialogContent className="max-w-[90vw] rounded-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('customers.deleteDialog.title')}</AlertDialogTitle>
            <AlertDialogDescription>{t('customers.deleteDialog.description')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('customers.deleteDialog.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground">{t('customers.deleteDialog.confirm')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
