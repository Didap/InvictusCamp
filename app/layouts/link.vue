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
    <footer class="mx-auto flex w-full max-w-3xl justify-end px-5 pb-5 sm:px-8">
      <IcPrivacyLink />
    </footer>
  </div>
</template>
