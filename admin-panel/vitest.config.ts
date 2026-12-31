import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Test udogodnień czyta `Amenity.kt` z modułu Android, czyli spoza katalogu panelu.
  server: { fs: { allow: ['..'] } },
});
