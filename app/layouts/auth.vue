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
        <IcFoundationNotice />
      </div>
    </aside>
    <div class="flex flex-col px-5 sm:px-10">
      <main class="flex grow items-start justify-center pt-10 pb-6 sm:items-center">
        <div class="w-full max-w-md">
          <IcLogo class="mb-10 lg:hidden" :subtitle="false" />
          <slot />
        </div>
      </main>
      <!-- On a phone the side panel is hidden: the Fondazione's notice comes here, above the link. -->
      <footer class="flex flex-col gap-3 pb-5 sm:flex-row sm:items-end sm:justify-between lg:justify-end">
        <IcFoundationNotice class="lg:hidden" />
        <IcPrivacyLink class="shrink-0 self-start sm:self-auto" />
      </footer>
    </div>
  </div>
</template>
