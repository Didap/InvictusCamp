<template>
  <!-- Public pages to read (the privacy notice): the logo and the way to the sign-in, then one column of text. -->
  <div>
    <header class="border-b border-default bg-elevated">
      <div class="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-3 sm:px-8">
        <IcLogo :subtitle="false" />
        <UButton to="/accedi" prefetch-on="interaction" color="neutral" variant="outline" label="Accedi" />
      </div>
    </header>
    <main class="mx-auto max-w-3xl px-5 py-10 sm:px-8">
      <slot />
    </main>
  </div>
</template>
