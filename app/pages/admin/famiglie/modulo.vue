<script setup lang="ts">
// The old addresses of the forms, now a section of the menu.
definePageMeta({
  path: '/admin/famiglie/:old(moduli|modulo)/:key?',
  redirect: ({ params: { key } }) => (key ? `/admin/moduli/${String(key)}` : '/admin/moduli'),
})
</script>

<template><div /></template>
