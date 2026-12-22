<template>
  <svg :width="size" :height="size" viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <rect x="1" y="1" width="46" height="46" rx="14" fill="currentColor" />
    <rect x="1" y="1" width="46" height="46" rx="14" stroke="rgba(255,255,255,0.16)" stroke-width="1.5" />
    <path d="M13 17.5H35" stroke="var(--brand-bar, #9CF2E4)" stroke-width="3.2" stroke-linecap="round" />
    <path d="M13 24H25.5" stroke="var(--brand-bar, #9CF2E4)" stroke-width="3.2" stroke-linecap="round" />
    <path d="M13 30.5H22" stroke="var(--brand-bar, #9CF2E4)" stroke-width="3.2" stroke-linecap="round" />
    <circle cx="33.5" cy="30.5" r="4.5" fill="var(--brand-dot, #FFDEA6)" />
  </svg>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 40 })
</script>
