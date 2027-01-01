import { constants } from 'node:os'
import type * as NodeOs from 'node:os'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiVaultScannerServiceClient } from './session-scanner-service-client'
import { AI_VAULT_SERVICE_PROTOCOL_VERSION } from './session-scanner-service-protocol'
import { FakeChild, fakeProcess } from './session-scanner-service-fake-child.test-fixture'

const priorities = new Map<number, number>()

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof NodeOs>()),
  setPriority: (pid: number, priority: number) => priorities.set(pid, priority)
}))

const NORMAL = constants.priority.PRIORITY_NORMAL
const LOW = constants.priority.PRIORITY_BELOW_NORMAL

function lastSentId(child: FakeChild): number {
  const sent = child.sent.at(-1)
  if (typeof sent === 'object' && sent && 'id' in sent && typeof sent.id === 'number') {
    return sent.id
  }
  throw new Error('The child has not been sent a request.')
}

describe('session scanner priority while someone waits', () => {
  const children: FakeChild[] = []
  let client: AiVaultScannerServiceClient

  beforeEach(() => {
    vi.useFakeTimers()
    priorities.clear()
    children.length = 0
    client = new AiVaultScannerServiceClient({
      processFactory: () => {
        const child = new FakeChild()
        // A respawned process can get the dead one's pid.
        child.pid = 41
        priorities.set(child.pid, LOW)
        children.push(child)
        queueMicrotask(() =>
          child.emit('message', {
            type: 'ready',
            protocol: AI_VAULT_SERVICE_PROTOCOL_VERSION,
            pid: child.pid
          })
        )
        return fakeProcess(child)
      },
      init: () => ({ sessionParseCache: null, sessionSearch: null })
    })
  })

  afterEach(() => {
    client.dispose()
    vi.useRealTimers()
  })

  async function search(signal?: AbortSignal): Promise<{ id: number; done: Promise<unknown> }> {
    const done = client
      .request(
        { type: 'request', operation: 'searchSessions', request: { query: 'token' } },
        signal
      )
      .catch(() => undefined)
    await vi.advanceTimersByTimeAsync(0)
    return { id: lastSentId(children.at(-1)!), done }
  }

  function answer(id: number, type: 'result' | 'error'): void {
    const body =
      type === 'result'
        ? { operation: 'searchSessions', value: { kind: 'unavailable', reason: 'disabled' } }
        : { message: 'failed', retryable: true }
    children.at(-1)!.emit('message', { type, id, ...body })
  }

  it.each(['result', 'error'] as const)('lowers the child again after a %s', async (type) => {
    const call = await search()
    expect(priorities.get(41)).toBe(NORMAL)

    answer(call.id, type)
    await call.done

    expect(priorities.get(41)).toBe(LOW)
  })

  it('stays raised until the child acknowledges an abort, then lowers', async () => {
    const abort = new AbortController()
    const call = await search(abort.signal)

    abort.abort()
    await call.done
    expect(priorities.get(41)).toBe(NORMAL)
    answer(call.id, 'error')

    expect(priorities.get(41)).toBe(LOW)
  })

  it('lowers a child that timed out and is being retired', async () => {
    const call = await search()

    expect(priorities.get(41)).toBe(NORMAL)

    await vi.advanceTimersByTimeAsync(15_000 + 2_000)
    await call.done

    expect(priorities.get(41)).toBe(LOW)
  })

  it('raises a respawned child that reuses the dead one’s pid', async () => {
    const first = await search()
    children[0]!.exitCode = 1
    children[0]!.emit('exit', 1)
    children[0]!.emit('close', 1)
    await first.done

    const done = client.request({
      type: 'request',
      operation: 'searchSessions',
      request: { query: 'token' }
    })
    await vi.advanceTimersByTimeAsync(1_000)
    const secondId = lastSentId(children[1]!)

    expect(children).toHaveLength(2)
    expect(priorities.get(41)).toBe(NORMAL)
    answer(secondId, 'result')
    await done
    expect(priorities.get(41)).toBe(LOW)
  })

  it('lowers the child when disposed mid-search', async () => {
    const call = await search()

    expect(priorities.get(41)).toBe(NORMAL)

    client.dispose()
    await call.done

    expect(priorities.get(41)).toBe(LOW)
  })
})
