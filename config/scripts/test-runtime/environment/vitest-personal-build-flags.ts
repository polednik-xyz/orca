import { vi } from 'vitest'

// Upstream tests cover the agy account features the personal build turns off; the personal
// build's own test unmocks this to check the shipped value.
vi.mock(
  '../../../../src/shared/agent-accounts/antigravity/personal-build-no-agy-credentials',
  () => ({
    PERSONAL_BUILD_NO_AGY_CREDENTIALS: false
  })
)
