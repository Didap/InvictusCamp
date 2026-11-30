<template>
  <!-- Public pages: sign-in, registration, application, password, invitation. -->
  <div class="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
    <aside class="hidden flex-col justify-between border-e border-default bg-elevated p-12 lg:flex">
      <IcLogo size="lg" :subtitle="false" />
      <div class="max-w-sm">
        <p class="text-3xl leading-tight font-bold text-highlighted">Il “dietro le quinte” di Invictus Camp</p>
        <p class="mt-4 text-lg text-muted">
          Famiglie, staff, volontari e volontarie: la vostra esperienza inizia da qui!
        </p>
      </div>
      <div class="space-y-4">
        <IcBrandStripe />
        <p class="text-sm text-muted">Invictus Camp · Maruggio (TA), Puglia</p>
      </div>
    </aside>
    <div class="flex flex-col">
      <main class="flex grow items-start justify-center px-5 pt-10 pb-6 sm:items-center sm:px-10">
        <div class="w-full max-w-md">
          <IcLogo class="mb-10 lg:hidden" :subtitle="false" />
          <slot />
        </div>
      </main>
      <!-- In a new tab, as in the forms: leaving one half filled would lose it. -->
      <footer class="flex justify-end px-5 pb-5 sm:px-10">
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
  </div>
</template>
