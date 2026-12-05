<template>
  <!-- The privacy notice from the public pages, in a new tab: leaving a form or a signature half done would lose it.
       Only technical cookies: no banner, the notice says so (Nicola, 04/12/2026). -->
  <UButton
    to="/privacy#cookie"
    target="_blank"
    color="neutral"
    variant="link"
    label="Privacy e cookie"
    trailing-icon="i-lucide-arrow-up-right"
    class="px-0 pointer-coarse:min-h-11"
  />
</template>
