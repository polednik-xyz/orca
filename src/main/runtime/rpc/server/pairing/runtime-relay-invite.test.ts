// A Relay provider that fails to install must read as unavailable, so callers revoke the grant.
import { expect, it } from 'vitest'
import { mintRuntimeRelayInvite } from './runtime-relay-invite'

it('reports a rejected provider install as a failed invite instead of throwing', async () => {
  const invite = await mintRuntimeRelayInvite('device-1', {
    provider: () => Promise.reject(new Error('install failed')),
    bind: () => {
      throw new Error('must not bind')
    },
    retain: () => {
      throw new Error('must not retain')
    }
  })
  expect(invite).toMatchObject({ kind: 'failed', failure: { code: 'relay_provider_unavailable' } })
})
