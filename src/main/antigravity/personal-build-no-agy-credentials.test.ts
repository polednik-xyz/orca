import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

vi.unmock('../../shared/agent-accounts/antigravity/personal-build-no-agy-credentials')

const { calls, spied } = vi.hoisted(() => {
  const calls: string[] = []
  // Every read, write, presence check or backend of agy's login store records itself.
  const spied = (module: Record<string, unknown>, label: string) =>
    Object.fromEntries(
      Object.entries(module).map(([name, value]) => [
        name,
        typeof value === 'function' && /^(read|write|has|create|reconcile)/.test(name)
          ? (...args: unknown[]) => {
              calls.push(`${label}.${name}`)
              return Reflect.apply(value, undefined, args)
            }
          : value
      ])
    )
  return { calls, spied }
})

vi.mock('./native-windows-credentials', async (original) => spied(await original(), 'windows'))
vi.mock('./native-macos-credentials', async (original) => spied(await original(), 'macos'))
vi.mock('./native-linux-credentials', async (original) => spied(await original(), 'linux'))
vi.mock('./native-file-credentials', async (original) => spied(await original(), 'file'))
vi.mock('./native-wsl-credentials', async (original) => spied(await original(), 'wsl'))
vi.mock('./native-credential-backend', async (original) => spied(await original(), 'backend'))
const fetch = vi.fn()
vi.mock('../network/http-client', () => ({ getMainHttpClient: () => ({ fetch }) }))

let dir: string | undefined
afterEach(() => {
  if (dir) {
    rmSync(dir, { recursive: true, force: true })
  }
})

it("never touches agy's login store or sends its token to Google", async () => {
  dir = mkdtempSync(join(tmpdir(), 'orca-no-agy-credentials-'))
  const home = join(dir, 'home')
  const agyData = join(home, '.gemini', 'antigravity-cli')
  mkdirSync(agyData, { recursive: true })
  const login = JSON.stringify({ access_token: 'a', refresh_token: 'r', auth_method: 'consumer' })
  writeFileSync(join(agyData, 'antigravity-oauth-token'), login)
  const chatData = join(dir, 'chat')
  mkdirSync(chatData)
  writeFileSync(join(chatData, 'antigravity-oauth-token'), login)

  const { getAntigravityAccountService } = await import('./native-account-host')
  const service = await getAntigravityAccountService({ runtime: 'host' })
  expect((await service.listAccounts()).accounts).toEqual([])
  await expect(service.addCurrentAccount()).rejects.toThrow()
  await expect(service.selectAccount('saved')).rejects.toThrow()
  expect(await service.prepareForLaunch()).toBe('')

  const { agyCredentialPresence } = await import('./agy-credential-presence')
  expect(await agyCredentialPresence(home)).toBe('present')
  const snapshot = await import('./agy-login-store-snapshot')
  for (const store of snapshot.agyLoginStores(home)) {
    expect((await snapshot.readAgyLoginStoreSnapshot(store)).readable).toBe(false)
  }
  const { copyAgyLoginIntoAppDataDir } = await import('./agy-login-copy')
  expect(await copyAgyLoginIntoAppDataDir(chatData, home, true)).toBe(true)
  expect(existsSync(join(chatData, 'antigravity-oauth-token'))).toBe(false)
  const { agyDiscoveryHomeArgs } = await import('./agy-discovery-home')
  await agyDiscoveryHomeArgs(join(dir, 'discovery'), join(home, '.gemini'))
  expect(
    existsSync(join(dir, 'discovery', 'agy-home', 'antigravity-cli', 'antigravity-oauth-token'))
  ).toBe(false)

  const { fetchGoogleIdentity } = await import('./google-userinfo-identity')
  await expect(fetchGoogleIdentity('access')).rejects.toThrow()
  const run = vi.fn()
  const usage = await import('../rate-limits/providers/antigravity/antigravity-usage-fetcher')
  expect((await usage.fetchAntigravityRateLimits({ runCommand: run })).status).toBe('unavailable')
  const inactive =
    await import('../rate-limits/providers/antigravity/antigravity-inactive-account-usage')
  const runner = { homePath: home, env: {}, platform: 'linux' as const, run, verifyVersion: run }
  const usageRoot = join(dir, 'usage')
  expect(
    await inactive.fetchInactiveAntigravityAccountUsage(
      { id: 'saved', credentials: login },
      runner,
      {
        usageRootDir: usageRoot
      }
    )
  ).toEqual({ kind: 'skipped' })
  expect(existsSync(usageRoot)).toBe(false)

  expect(run).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
  expect(calls).toEqual([])
})
