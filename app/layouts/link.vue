<template>
  <!-- A page opened by the link of an email, without an account (the release of who signs their own): the logo, the
       page and the privacy notice. Nothing else of the gestionale, and no way into it. -->
  <div class="flex min-h-dvh flex-col">
    <header class="border-b border-default bg-elevated">
      <div class="mx-auto flex max-w-3xl items-center px-5 py-3 sm:px-8">
        <IcLogo :subtitle="false" :link="false" />
      </div>
    </header>
    <main class="mx-auto w-full max-w-3xl grow px-5 py-8 sm:px-8 sm:py-10">
      <slot />
    </main>
    <!-- In a new tab: leaving the signature half done would lose it. -->
    <footer class="mx-auto flex w-full max-w-3xl justify-end px-5 pb-5 sm:px-8">
      <UButton
        to="/privacy"
        target="_blank"
        color="neutral"
        variant="link"
        label="Informativa privacy"
        trailing-icon="i-lucide-arrow-up-right"
        class="px-0 pointer-coarse:min-h-11"
      />
    </footer>
  </div>
</template>
