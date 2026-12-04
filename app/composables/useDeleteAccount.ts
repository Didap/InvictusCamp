import type { AccountDeletion, DeletionKeep } from '#shared/types/users'
import { andList } from '#shared/utils/format'

/** What keeps the data of the account, as the confirmation says it. */
const KEEPS: Record<DeletionKeep, string> = {
  sessions: 'sessioni',
  signatures: 'firme',
  documents: 'documenti',
  actions: 'azioni nel registro',
}

/** What «Elimina l’account» does, said before it is done: the server decides (docs/spec.md 3.1). */
function deletionText({ erase, keeps, openSessions }: AccountDeletion): string {
  if (erase) {
    return 'Non ci sono sessioni, firme o documenti a suo nome: l’account si cancella del tutto, con i suoi dati, e non si può annullare. Non parte nessuna email.'
  }
  const sessions = openSessions.length
    ? ` Esce dalle sessioni ancora aperte: ${andList(openSessions.map(title => `«${title}»`))}.`
    : ''
  return `Non potrà più accedere e sparisce da elenchi, scelte e destinatari.${sessions}\n\nA suo nome ci sono ${andList(keeps.map(keep => KEEPS[keep]))}: i dati restano per i cinque anni previsti dall’informativa privacy. Li ritrovi in Utenti con «Mostra gli eliminati», dove puoi anche ripristinare l’account. Non parte nessuna email.`
}

/**
 * «Elimina l’account» of a person (Utenti, the page of a family or of the staff): asks the server what happens to the
 * data, says it in the confirmation, then deletes. Resolves true once the account is deleted.
 */
export function useDeleteAccount() {
  const api = useApi()
  const confirm = useConfirm()
  return async (userId: string, name: string): Promise<boolean> => {
    const base: string = `/api/admin/users/${userId}`
    try {
      const deletion = await api<AccountDeletion>(`${base}/deletion`)
      const ok = await confirm({
        title: `Elimini l’account di ${name}?`,
        description: deletionText(deletion),
        confirmLabel: 'Elimina l’account',
        danger: true,
      })
      if (!ok) return false
      const url: string = `${base}/delete`
      const { erased } = await api<{ erased: boolean }>(url, { method: 'POST', body: { erase: deletion.erase } })
      notifySuccess(
        'Account eliminato',
        erased ? `${name} e i suoi dati non ci sono più.` : 'Lo ritrovi in Utenti con «Mostra gli eliminati».',
      )
      return true
    } catch (error) {
      notifyError(error, 'Account non eliminato')
      return false
    }
  }
}
