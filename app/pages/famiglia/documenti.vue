<script setup lang="ts">
import type { FamilyMembersResponse, PersonalDocumentDto } from '#shared/types/families'

// The family's documents: the ones to sign (A4's PendingSignatures), the releases the adults without an account sign
// by themselves, and the identity documents it uploads, visible only to the family and the administration (with what
// was uploaded before, certificates included).
const api = useApi()
const confirm = useConfirm()
const { data: documents, refresh } = await useApiFetch<PersonalDocumentDto[]>('/api/family/documents')
const { data: members } = await useApiFetch<FamilyMembersResponse>('/api/family/members')

async function remove(document: PersonalDocumentDto) {
  const ok = await confirm({
    title: `Eliminare «${document.title}»?`,
    description: 'Il file verrà cancellato e non lo vedremo più.',
    confirmLabel: 'Elimina',
    danger: true,
  })
  if (!ok) return
  try {
    await api(`/api/family/documents/${document.id}`, { method: 'DELETE' })
    notifySuccess('Documento eliminato', document.title)
    await refresh()
  } catch (error) {
    notifyError(error, 'Documento non eliminato')
  }
}
</script>

<template>
  <IcPage title="Documenti" width="narrow">
    <IcSection title="Da firmare" description="I documenti che il camp ti chiede di leggere e firmare.">
      <DocumentsPendingSignatures />
    </IcSection>

    <FamiliesSelfSignedReleases />

    <IcSection
      title="I tuoi documenti"
      description="Il documento d’identità di ogni persona della famiglia: carta d’identità o patente. Nel gestionale lo vedete solo voi e chi organizza il camp."
    >
      <FamiliesDocumentsList v-if="documents?.length" :documents="documents" removable @remove="remove" />
      <UEmpty
        v-else
        icon="i-lucide-folder-open"
        title="Nessun documento caricato"
        description="Carica qui sotto il documento d’identità di ogni persona della famiglia."
      />
    </IcSection>

    <IcSection title="Carica un documento d’identità" description="Scegli il documento e la persona, poi il file.">
      <FamiliesDocumentUploadForm :members="members?.members ?? []" @uploaded="refresh" />
    </IcSection>
  </IcPage>
</template>
