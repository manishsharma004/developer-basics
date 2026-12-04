/** Distro identity and the boot the form starts from. Packages stay off until checked. */
export const LAB_MACHINE = {
  distro: 'Alpine 3.24',
  arch: 'aarch64',
  memoryFallbackMiB: [512, 384, 256] as const,
}

export const VCPU_OPTIONS = [1, 2, 4] as const
export const RAM_OPTIONS = [256, 384, 512, 768, 1024, 2048] as const
export const DISK_OPTIONS = [8, 16] as const

export const LAB_LIB_OPTIONS = [
  { id: 'vim', label: 'vim' },
  { id: 'python', label: 'Python' },
  { id: 'sqlite', label: 'SQLite' },
  { id: 'postgres', label: 'PostgreSQL' },
  { id: 'valkey', label: 'Valkey' },
  { id: 'node', label: 'Node.js' },
  { id: 'bun', label: 'Bun' },
  { id: 'podman', label: 'Podman' },
] as const

export type LabLibId = (typeof LAB_LIB_OPTIONS)[number]['id']
export type LabLibs = Record<LabLibId, boolean>

export type LabBootConfig = {
  vcpus: number
  memoryMiB: number
  diskGiB: number
  libs: LabLibs
}

const STORAGE_KEY = 'developer-basics:lab-boot'

export function emptyLabLibs(): LabLibs {
  return {
    vim: false,
    python: false,
    sqlite: false,
    postgres: false,
    valkey: false,
    node: false,
    bun: false,
    podman: false,
  }
}

export function defaultLabBoot(): LabBootConfig {
  return {
    vcpus: 1,
    memoryMiB: 768,
    diskGiB: 8,
    libs: emptyLabLibs(),
  }
}

function oneOf<T extends number>(value: unknown, options: readonly T[], fallback: T): T {
  return options.find((option) => option === value) ?? fallback
}

export function sanitizeLabBoot(value: unknown): LabBootConfig {
  const fallback = defaultLabBoot()
  if (!value || typeof value !== 'object') return fallback
  const raw = value as Partial<LabBootConfig>
  const libs = emptyLabLibs()
  const rawLibs = raw.libs
  if (rawLibs && typeof rawLibs === 'object') {
    for (const option of LAB_LIB_OPTIONS) {
      libs[option.id] = Boolean((rawLibs as Partial<LabLibs>)[option.id])
    }
  }
  return {
    vcpus: oneOf(raw.vcpus, VCPU_OPTIONS, fallback.vcpus),
    memoryMiB: oneOf(raw.memoryMiB, RAM_OPTIONS, fallback.memoryMiB),
    diskGiB: oneOf(raw.diskGiB, DISK_OPTIONS, fallback.diskGiB),
    libs,
  }
}

export function loadLabBoot(): LabBootConfig {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (!saved) return defaultLabBoot()
    return sanitizeLabBoot(JSON.parse(saved))
  } catch {
    return defaultLabBoot()
  }
}

export function saveLabBoot(config: LabBootConfig): void {
  const clean = sanitizeLabBoot(config)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(clean))
}

/** Disks never shrink. A guest does not finish booting below 8 GB, so each size is its own volume. */
export function labDiskName(diskGiB: number): string {
  return `developer-basics-lab-${diskGiB}g-v3`
}

export function memoryFallbacks(requestedMiB: number): number[] {
  return LAB_MACHINE.memoryFallbackMiB.filter((size) => size < requestedMiB)
}

export function labBootKey(config: LabBootConfig): string {
  const libs = LAB_LIB_OPTIONS.filter((option) => config.libs[option.id])
    .map((option) => option.id)
    .join(',')
  return `${config.vcpus}:${config.memoryMiB}:${config.diskGiB}:${libs}`
}

export type LabMachineView = {
  distro: string
  arch: string
  vcpus: number
  memoryMiB: number
  memoryRequestedMiB: number
  /** MemAvailable, in MiB. Null until the guest reports it. */
  memoryFreeMiB: number | null
  diskGiB: number
  /** Bytes this disk occupies in browser storage. Null until IndexedDB is read. */
  diskBrowserBytes: number | null
  isolated: boolean
  booted: boolean
}

export type GuestUsage = {
  memoryFreeMiB: number
}

/** Parse `mem <kib>` and `disk <bytes>` lines from the guest capacity probe. */
export function parseGuestUsage(stdout: string): Partial<GuestUsage> {
  const usage: Partial<GuestUsage> = {}
  for (const line of stdout.split('\n')) {
    const [kind, raw] = line.trim().split(/\s+/)
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 0) continue
    if (kind === 'mem') usage.memoryFreeMiB = Math.round(value / 1024)
  }
  return usage
}

function amountLabel(value: number, unit: 'MB' | 'GB'): string {
  const safe = Math.max(0, value)
  if (unit === 'MB') return String(Math.round(safe))
  if (safe >= 10) return String(Math.round(safe))
  const rounded = Math.round(safe * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/** `70/768 MB (9%)`. A missing used value stays an em dash. */
export function formatUsageRatio(used: number | null, total: number, unit: 'MB' | 'GB'): string {
  const totalLabel = amountLabel(total, unit)
  if (used == null || !Number.isFinite(total) || total <= 0) return `—/${totalLabel} ${unit}`
  const safeUsed = Math.max(0, used)
  const pct = Math.min(100, Math.round((safeUsed / total) * 100))
  return `${amountLabel(safeUsed, unit)}/${totalLabel} ${unit} (${pct}%)`
}

export function memoryUsedMiB(totalMiB: number, freeMiB: number | null): number | null {
  if (freeMiB == null) return null
  return Math.max(0, totalMiB - freeMiB)
}

export function diskUsedGiB(browserBytes: number | null): number | null {
  if (browserBytes == null) return null
  return browserBytes / (1024 * 1024 * 1024)
}

export const GUEST_USAGE_SCRIPT = `
awk '/^MemAvailable:/ { printf "mem %s\\n", $2 }' /proc/meminfo
`

export function requestedLabMachine(config: LabBootConfig = defaultLabBoot()): LabMachineView {
  return {
    distro: LAB_MACHINE.distro,
    arch: LAB_MACHINE.arch,
    vcpus: config.vcpus,
    memoryMiB: config.memoryMiB,
    memoryRequestedMiB: config.memoryMiB,
    memoryFreeMiB: null,
    diskGiB: config.diskGiB,
    diskBrowserBytes: null,
    isolated: false,
    booted: false,
  }
}
