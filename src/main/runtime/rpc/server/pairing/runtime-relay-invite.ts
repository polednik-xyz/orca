import type { PairingRelay } from '../../../../../shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import {
  mobileRelayMintFailureFromUnknown,
  type MobileRelayMintFailure
} from '../../../../../shared/remote-runtime/relay/mobile-relay-mint-failure'
import type { RelayDeviceBinding } from '../../../mobile-cloud-relay/pairing/relay-revoke-outbox'
import type { MobileRelayPairingProvider } from '../runtime-rpc-pairing-types'

export type RuntimeRelayInviteHost = {
  provider: () => Promise<MobileRelayPairingProvider | null>
  bind: (deviceId: string, binding: RelayDeviceBinding) => Promise<boolean>
  retain: (deviceId: string, binding: RelayDeviceBinding) => void
}

export type RuntimeRelayInvite =
  | { kind: 'minted'; relay: PairingRelay }
  | { kind: 'failed'; failure: MobileRelayMintFailure }

/** Mints a Relay invite for a paired-desktop grant and binds the grant to it before the link can leave. */
export async function mintRuntimeRelayInvite(
  deviceId: string,
  host: RuntimeRelayInviteHost
): Promise<RuntimeRelayInvite> {
  // A provider that failed to install is unavailable, so callers still revoke the grant.
  const provider = await host.provider().catch(() => null)
  if (!provider) {
    return {
      kind: 'failed',
      failure: {
        code: 'relay_provider_unavailable',
        stage: 'provider_missing',
        message: 'Orca Relay is not available on this host.'
      }
    }
  }
  let minted: Awaited<ReturnType<MobileRelayPairingProvider['createPairingRelay']>>
  try {
    minted = await provider.createPairingRelay(deviceId)
  } catch (error) {
    // Provider errors may carry credentials: keep only a validated relay_* code.
    const failure = mobileRelayMintFailureFromUnknown({
      stage: 'create_pairing_relay',
      error,
      fallbackCode: 'relay_mint_failed',
      fallbackMessage: 'Could not create a Relay invite.'
    })
    console.warn(`[runtime] Failed to create a runtime Relay invite: ${failure.code}`)
    return { kind: 'failed', failure }
  }
  let bound = false
  try {
    bound = await host.bind(deviceId, minted.binding)
  } catch (error) {
    console.warn('[runtime] Failed to persist a runtime Relay binding:', error)
  }
  if (!bound) {
    host.retain(deviceId, minted.binding)
    return {
      kind: 'failed',
      failure: {
        code: 'relay_binding_failed',
        stage: 'binding_failed',
        message: 'Could not store the Relay binding.'
      }
    }
  }
  return { kind: 'minted', relay: minted.relay }
}
