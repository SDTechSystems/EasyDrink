import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { db, type Customer } from '@/lib/db';
import { normalizeWhatsappUser } from '@/lib/customer-account';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Cliente a editar; sin cliente, el formulario crea uno nuevo. */
  customer?: Customer | null;
  onSaved?: (id: number) => void;
}

/** Formulario para crear o editar un cliente. */
export default function CustomerFormDialog({ open, onOpenChange, customer, onSaved }: Props) {
  const { t } = useTranslation('settings');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [waUser, setWaUser] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    setName(customer?.name ?? '');
    setPhone(customer?.phone ?? '');
    setWaUser(customer?.whatsappUser ? `@${customer.whatsappUser}` : '');
    setEmail(customer?.email ?? '');
    setAddress(customer?.address ?? '');
    setNotes(customer?.notes ?? '');
  }, [open, customer]);

  const handleSave = async () => {
    if (!name.trim()) return;
    const user = normalizeWhatsappUser(waUser);
    if (user === null) {
      toast.error(t('customers.dialog.waUserInvalid'));
      return;
    }
    const data = {
      name: name.trim(),
      phone: phone.trim(),
      whatsappUser: user || undefined,
      email: email.trim(),
      address: address.trim(),
      notes: notes.trim(),
    };
    let id = customer?.id;
    if (id) {
      await db.customers.update(id, data);
      toast.success(t('customers.toast.updated'));
    } else {
      id = (await db.customers.add({ ...data, createdAt: new Date(), isDeleted: 0, deletedAt: null })) as number;
      toast.success(t('customers.toast.added'));
    }
    onOpenChange(false);
    onSaved?.(id);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[95vw] rounded-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{customer ? t('customers.dialog.editTitle') : t('customers.dialog.addTitle')}</DialogTitle></DialogHeader>
        <div className="space-y-4 mt-2">
          <div className="space-y-1.5"><Label>{t('customers.dialog.nameLabel')}</Label><Input value={name} onChange={e => setName(e.target.value)} placeholder={t('customers.dialog.namePlaceholder')} className="h-11" /></div>
          <div className="space-y-1.5"><Label>{t('customers.dialog.phoneLabel')}</Label><Input value={phone} onChange={e => setPhone(e.target.value)} placeholder={t('customers.dialog.phonePlaceholder')} className="h-11" type="tel" /></div>
          <div className="space-y-1.5">
            <Label>{t('customers.dialog.waUserLabel')}</Label>
            <Input value={waUser} onChange={e => setWaUser(e.target.value)} placeholder={t('customers.dialog.waUserPlaceholder')} className="h-11" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            <p className="text-[11px] text-muted-foreground">{t('customers.dialog.waUserHint')}</p>
          </div>
          <div className="space-y-1.5"><Label>{t('customers.dialog.emailLabel')}</Label><Input value={email} onChange={e => setEmail(e.target.value)} placeholder={t('customers.dialog.emailPlaceholder')} className="h-11" type="email" /></div>
          <div className="space-y-1.5"><Label>{t('customers.dialog.addressLabel')}</Label><Input value={address} onChange={e => setAddress(e.target.value)} placeholder={t('customers.dialog.addressPlaceholder')} className="h-11" /></div>
          <div className="space-y-1.5"><Label>{t('customers.dialog.notesLabel')}</Label><Textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('customers.dialog.notesPlaceholder')} rows={2} /></div>
          <Button className="w-full h-11" onClick={handleSave} disabled={!name.trim()}>{t('customers.dialog.save')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
