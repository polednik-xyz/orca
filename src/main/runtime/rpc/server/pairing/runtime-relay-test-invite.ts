import {
  encodePairingOffer,
  parsePairingCode
} from '../../../../../shared/remote-runtime/pairing/pairing'
import { runtimeRelayPairingTestSwitchOn } from '../../../../../shared/remote-runtime/pairing/runtime-relay-endpoint'
import { pairingUnavailable, type PairingOfferUnavailable } from '../runtime-rpc-pairing-types'
import { mintRuntimeRelayInvite, type RuntimeRelayInviteHost } from './runtime-relay-invite'

/**
 * Test-only, dev builds (runtime-relay-endpoint.ts): adds a Relay invite to a paired-desktop offer,
 * as a phone offer carries one, and binds the device to it. Off, the offer is returned as is.
 */
export async function withTestRelayInvite<T extends { pairingUrl: string; deviceId: string }>(
  offer: T,
  host: RuntimeRelayInviteHost
): Promise<T | PairingOfferUnavailable> {
  if (!runtimeRelayPairingTestSwitchOn()) {
    return offer
  }
  const direct = parsePairingCode(offer.pairingUrl)
  if (!direct) {
    return pairingUnavailable('relay_mint_failed', 'Orca Relay is not available on this host.')
  }
  const minted = await mintRuntimeRelayInvite(offer.deviceId, host)
  if (minted.kind === 'failed') {
    return pairingUnavailable('relay_mint_failed', minted.failure.message)
  }
  // The test pairing stays scopeless, as its Relay-only client expects.
  const { scope: _scope, ...rest } = direct
  return { ...offer, pairingUrl: encodePairingOffer({ ...rest, relay: minted.relay }) }
}
