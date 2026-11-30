<template>
  <!-- Public pages to read (the privacy notice): the logo and the way to the sign-in, then one column of text. -->
  <div class="min-h-dvh">
    <header class="border-b border-default bg-elevated">
      <div class="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <IcLogo :subtitle="false" />
        <UButton to="/accedi" color="neutral" variant="outline" label="Accedi" class="pointer-coarse:min-h-11" />
      </div>
    </header>
    <main class="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8">
      <slot />
    </main>
  </div>
</template>
