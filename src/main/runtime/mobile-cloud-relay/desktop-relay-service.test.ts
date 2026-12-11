import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DeviceRegistry } from '../rpc/server/pairing/device-registry'
import { RuntimeRpcPairing } from '../rpc/server/runtime-rpc-pairing'
import { DesktopRelayService } from './desktop-relay-service'

describe('relay-disabled device grants', () => {
  const userDataPaths: string[] = []

  afterEach(() => {
    for (const path of userDataPaths.splice(0)) {
      rmSync(path, { recursive: true, force: true })
    }
  })

  function serviceFor(registry: DeviceRegistry): DesktopRelayService {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the refusal path reads only runtimeRpc, defined below
    const service = Object.create(DesktopRelayService.prototype) as DesktopRelayService
    // The real admission predicate, read against this registry.
    const rpc = { deviceRegistry: registry, botShareDevices: null }
    Object.defineProperty(service, 'runtimeRpc', {
      value: {
        getDeviceRegistry: () => registry,
        isRelayClientDevice: (deviceId: string) =>
          RuntimeRpcPairing.prototype.isRelayClientDevice.call(rpc, deviceId)
      }
    })
    return service
  }

  function createRegistry(): DeviceRegistry {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-relay-disabled-'))
    userDataPaths.push(userDataPath)
    return new DeviceRegistry(userDataPath)
  }

  function directContext(deviceId: string) {
    return {
      deviceId,
      connectionId: 'e2ee-connection-1',
      transport: { transport: 'direct' as const }
    }
  }
  const install = { reqId: 'install-1', newResumeTokenHash: 'A'.repeat(43) }

  it('refuses endpoint discovery and provisioning for a local-only mobile grant', async () => {
    const registry = createRegistry()
    const device = registry.addDevice('Phone', 'mobile')
    registry.setMobilePairingConnectionMode(device.deviceId, 'local-only')

    const service = serviceFor(registry)
    await expect(service.getEndpoints(directContext(device.deviceId), {})).resolves.toEqual({
      v: 1,
      relay: null
    })
    await expect(service.provisionRelay(directContext(device.deviceId), install)).rejects.toThrow(
      'relay_disabled_for_device'
    )
  })

  it('refuses endpoint discovery and provisioning for a runtime grant minted without a Relay invite', async () => {
    const registry = createRegistry()
    const device = registry.addDevice('Laptop', 'runtime')
    const service = serviceFor(registry)

    await expect(service.getEndpoints(directContext(device.deviceId), {})).rejects.toThrow(
      'mobile_device_not_found'
    )
    await expect(service.provisionRelay(directContext(device.deviceId), install)).rejects.toThrow(
      'mobile_device_not_found'
    )
  })
})
