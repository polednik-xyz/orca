import {
  encodePairingOffer,
  parsePairingCode
} from '../../../../shared/remote-runtime/pairing/pairing'
import type { RuntimePairingReach } from '../../../../shared/remote-runtime/pairing/runtime-pairing-reach'
import { withTimeout } from '../../../../shared/concurrency/promise-timeout-fallback'
import type { RuntimeDeviceGrant } from '../callers/rpc-method-permission'
import { mintRuntimeRelayInvite, type RuntimeRelayInviteHost } from './pairing/runtime-relay-invite'
import type { MobileRelayMintFailure } from '../../../../shared/remote-runtime/relay/mobile-relay-mint-failure'
import { RuntimeRpcBotShareOffers } from './runtime-rpc-bot-share-offers'
import type { PairingOfferUnavailable, RuntimeRelayPairingOffer } from './runtime-rpc-pairing-types'

// How long a mint waits for an on-demand Relay install before reporting it missing.
const RELAY_PROVIDER_INSTALL_WAIT_MS = 15_000

const DIRECT_OFFER_UNREADABLE: MobileRelayMintFailure = {
  code: 'e2ee_key_unavailable',
  stage: 'e2ee_missing',
  message: 'E2EE public key unavailable for Relay pairing'
}

export class RuntimeRpcRelayPairing extends RuntimeRpcBotShareOffers {
  /** Runtime-scoped offer with a Relay invite; the direct offer survives a failed Relay mint. */
  async createRuntimeRelayPairingOffer(args: {
    address?: string | null
    name?: string
    rotate?: boolean
    reach?: RuntimePairingReach
    grants?: readonly RuntimeDeviceGrant[]
    offerTtlMs?: number
  }): Promise<PairingOfferUnavailable | RuntimeRelayPairingOffer> {
    this.discardExpiredRuntimeRelayOffers()
    const direct = this.createPairingOffer({ ...args, scope: 'runtime' })
    if (!direct.available) {
      return direct
    }
    const offer = parsePairingCode(direct.pairingUrl)
    if (!offer) {
      return { ...direct, relay: { available: false, failure: DIRECT_OFFER_UNREADABLE } }
    }
    const minted = await mintRuntimeRelayInvite(direct.deviceId, this.relayInviteHost())
    if (minted.kind === 'failed') {
      return { ...direct, relay: { available: false, failure: minted.failure } }
    }
    return {
      ...direct,
      relay: {
        available: true,
        pairingUrl: encodePairingOffer({ ...offer, relay: minted.relay }),
        inviteExpiresAt: minted.relay.inviteExpiresAt
      }
    }
  }

  /** Where a paired-desktop Relay invite is minted, bound, and its cloud credential kept on failure. */
  protected relayInviteHost(): RuntimeRelayInviteHost {
    return {
      provider: async () => {
        const install = this.mobileRelayPairingProviderInstaller
        if (!this.mobileRelayPairingProvider && install) {
          // Bounded: the install waits for the persisted proxy, which has no time limit of its own.
          await withTimeout(install(), RELAY_PROVIDER_INSTALL_WAIT_MS, undefined)
        }
        return this.mobileRelayPairingProvider
      },
      bind: (deviceId, binding) => this.setRelayDeviceBinding(deviceId, binding),
      retain: (deviceId, binding) => this.queueOrRetainRelayDeviceRevoke(deviceId, binding)
    }
  }

  /** The registry keeps expired Relay-bound offers until their cloud invite is revoked. */
  private discardExpiredRuntimeRelayOffers(): void {
    for (const expired of this.deviceRegistry?.listExpiredPairingOffers('runtime') ?? []) {
      if (!expired.relayBinding || !this.queueRelayDeviceRevoke(expired.relayBinding)) {
        continue
      }
      try {
        this.deviceRegistry?.removeDevice(expired.deviceId)
      } catch (error) {
        console.error('[runtime] Failed to drop an expired runtime pairing offer:', error)
      }
    }
  }
}
