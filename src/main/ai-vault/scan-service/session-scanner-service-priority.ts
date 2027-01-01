import type { ChildProcess } from 'node:child_process'
import { constants, setPriority } from 'node:os'
import type { AiVaultServiceLane } from './session-scanner-service-protocol'

export function lowerAiVaultServicePriority(pid: number | undefined): boolean {
  return setAiVaultServicePriority(pid, constants.priority.PRIORITY_BELOW_NORMAL)
}

/**
 * The client's active calls by lane. While the interactive lane is held someone is waiting, so the
 * child runs at normal priority: below normal, a CPU full of agents starves searches.
 * macOS/Linux refuse the raise without privileges, so the child stays low there.
 */
export class AiVaultServiceLanes<T> extends Map<AiVaultServiceLane, T> {
  private raised: ChildProcess | null = null
  private refused: ChildProcess | null = null

  constructor(private readonly child: () => ChildProcess | null) {
    super()
  }

  override set(lane: AiVaultServiceLane, call: T): this {
    super.set(lane, call)
    this.syncPriority()
    return this
  }

  override delete(lane: AiVaultServiceLane): boolean {
    const deleted = super.delete(lane)
    this.syncPriority()
    return deleted
  }

  override clear(): void {
    super.clear()
    this.syncPriority()
  }

  /** Also call when the child changes under a held lane. */
  syncPriority(): void {
    const waiting = this.has('interactive')
    const child = this.child()
    if (this.raised && (!waiting || this.raised !== child)) {
      // An exited child's pid may already belong to another process.
      if (this.raised.exitCode === null && this.raised.signalCode === null) {
        lowerAiVaultServicePriority(this.raised.pid)
      }
      this.raised = null
    }
    if (!waiting || !child || child === this.raised || child === this.refused) {
      return
    }
    if (setAiVaultServicePriority(child.pid, constants.priority.PRIORITY_NORMAL)) {
      this.raised = child
    } else {
      this.refused = child
    }
  }
}

function setAiVaultServicePriority(pid: number | undefined, priority: number): boolean {
  if (pid === undefined || !Number.isSafeInteger(pid) || pid <= 0) {
    return false
  }
  try {
    setPriority(pid, priority)
    return true
  } catch {
    return false
  }
}
