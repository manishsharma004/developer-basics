import { createKernel, resetDataDisk, webCpuBlocker, type KernelHandle } from 'unkernel/web'
import { base } from './assetBase.ts'
import { getCrossOriginIsolated } from './crossOriginIsolation.ts'
import { LAB_HOME, labMounts } from './labFiles.ts'
import {
  defaultLabBoot,
  LAB_MACHINE,
  GUEST_USAGE_SCRIPT,
  labDiskName,
  memoryFallbacks,
  parseGuestUsage,
  sanitizeLabBoot,
  type LabBootConfig,
  type LabMachineView,
} from './labMachine.ts'
import { ALPINE_IMAGE_ID, ALPINE_IMAGE_SHA } from './alpineImage.ts'
import { buildLabSetupScript } from './labSetup.ts'

export type UnkernelLoadPhase = 'idle' | 'loading' | 'ready' | 'error' | 'unsupported'

type ProgressListener = (message: string) => void

const listeners = new Set<ProgressListener>()

let pendingDiskWipe = false
let diskTurn: Promise<void> = Promise.resolve()

/** The next boot deletes the browser copy of the selected disk after the current guest releases it. */
export function requestLabDiskWipe(): void {
  pendingDiskWipe = true
}

function afterDiskTurn(task: () => Promise<void>): Promise<void> {
  const run = diskTurn.then(task, task)
  diskTurn = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

function emit(message: string) {
  for (const listener of listeners) listener(message)
}

export function onUnkernelProgress(listener: ProgressListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function resetUnkernelLoad(): void {
  /* each visit boots its own kernel; the data disk keeps installed packages */
}

function asset(path: string): string {
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}${path.replace(/^\//, '')}`
}

/** The distro URL includes the image digest so a cached older erofs is not reused. */
export function alpineDistroUrl(): string {
  return `${asset('distros/alpine.erofs')}?v=${ALPINE_IMAGE_SHA}`
}

export async function assertCurrentAlpineImage(url = alpineDistroUrl()): Promise<void> {
  const response = await fetch(url, {
    cache: 'no-store',
    headers: { Range: 'bytes=0-127' },
  })
  if (!response.ok && response.status !== 206) {
    throw new Error('The Alpine image is missing. Run the lab fetch and reload.')
  }
  const header = new TextDecoder('iso-8859-1').decode(await response.arrayBuffer())
  if (!header.includes(ALPINE_IMAGE_ID)) {
    throw new Error('The Alpine image on this page is stale. Reload so the current image is fetched.')
  }
}

/** Extra CPUs need shared memory, which this page only has on localhost or HTTPS. */
export function bootCpuCount(requested: number): number {
  const asked = Math.max(1, Math.floor(requested))
  if (asked === 1) return 1
  return webCpuBlocker({ worker: true }) ? 1 : asked
}

function pageUrl(path: string): string {
  return new URL(asset(path), window.location.href).href.replace(/\/$/, '')
}

/**
 * TCP and DNS for the guest. The first server that completes a Wisp handshake
 * is used. unkernel's own proxy accepts localhost; the others accept the
 * GitHub Pages origin. `?wisp=wss://a/,wss://b/` replaces the list.
 */
const LAB_WISP_SERVERS = [
  'wss://wisp.unkernel.dev:6680/',
  'wss://wisp.mercurywork.shop/',
  'wss://anura.pro/wisp/',
]

export function labWispServers(search = window.location.search): string[] {
  const requested = new URLSearchParams(search).get('wisp')
  if (!requested) return [...LAB_WISP_SERVERS]
  const servers = requested
    .split(',')
    .map((server) => server.trim())
    .filter((server) => /^wss?:\/\//i.test(server))
  return servers.length > 0 ? servers : [...LAB_WISP_SERVERS]
}

function waitForLayout(container: HTMLElement): Promise<void> {
  if (container.clientWidth >= 200 && container.clientHeight >= 120) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const ro = new ResizeObserver(() => {
      if (container.clientWidth >= 200 && container.clientHeight >= 120) {
        ro.disconnect()
        resolve()
      }
    })
    ro.observe(container)
    requestAnimationFrame(() => {
      if (container.clientWidth >= 200 && container.clientHeight >= 120) {
        ro.disconnect()
        resolve()
      }
    })
  })
}

async function pumpOutput(
  output: ReadableStream<Uint8Array>,
  write: (chunk: Uint8Array) => void,
): Promise<void> {
  const reader = output.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      if (value) write(value)
    }
  } catch {
    /* session closed */
  }
}

export async function runUnkernelTerminal(
  container: HTMLElement,
  onProgress?: (msg: string) => void,
  cwd = LAB_HOME,
  onMachine?: (machine: LabMachineView) => void,
  config: LabBootConfig = defaultLabBoot(),
): Promise<() => void> {
  config = sanitizeLabBoot(config)
  const report = (msg: string) => {
    emit(msg)
    onProgress?.(msg)
  }

  report('Loading terminal…')
  const [{ Terminal }, { FitAddon }] = await Promise.all([import('xterm'), import('xterm-addon-fit')])
  await import('xterm/css/xterm.css')
  await waitForLayout(container)
  container.replaceChildren()

  const term = new Terminal({
    cursorBlink: true,
    fontSize: 14,
    lineHeight: 1.15,
    convertEol: true,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
    theme: { background: '#0d1117', foreground: '#e6edf3', cursor: '#58a6ff' },
    scrollback: 800,
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.open(container)
  fit.fit()

  report('Booting Linux…')
  await afterDiskTurn(async () => {
    if (!pendingDiskWipe) return
    pendingDiskWipe = false
    await resetDataDisk({ name: labDiskName(config.diskGiB), backend: 'idb' })
  })
  await assertCurrentAlpineImage()
  const cpus = bootCpuCount(config.vcpus)
  const vm: KernelHandle = await createKernel({
    distro: alpineDistroUrl(),
    worker: true,
    cpus,
    // A LAN address over http is not a trustworthy origin, so the browser
    // ignores COOP and SharedArrayBuffer is unavailable. Messages still work.
    shared: getCrossOriginIsolated(),
    memoryMiB: config.memoryMiB,
    memoryFallbackMiB: memoryFallbacks(config.memoryMiB),
    disks: [
      {
        kind: 'data',
        template: 'bundled',
        backend: 'idb',
        name: labDiskName(config.diskGiB),
        size: config.diskGiB * 1024 * 1024 * 1024,
      },
    ],
    mounts: labMounts,
    net: {
      kind: 'net',
      backend: {
        kind: 'wisp',
        servers: labWispServers(),
        routes: {
          'dl-cdn.alpinelinux.org': pageUrl('alpine-mirror'),
          'lab.local': pageUrl(''),
        },
      },
    },
  })

  let view: LabMachineView = {
    distro: LAB_MACHINE.distro,
    arch: LAB_MACHINE.arch,
    vcpus: vm.stats().cpus || cpus,
    memoryMiB: vm.memoryMiB,
    memoryRequestedMiB: config.memoryMiB,
    memoryFreeMiB: null,
    diskGiB: config.diskGiB,
    diskBrowserBytes: null,
    isolated: getCrossOriginIsolated(),
    booted: true,
  }
  const publish = (patch: Partial<LabMachineView>) => {
    view = { ...view, ...patch }
    onMachine?.(view)
  }
  onMachine?.(view)

  report('Preparing the shell…')
  const setup = await vm.exec('sh', ['-c', buildLabSetupScript(config.libs)], { user: 'root' })
  if (setup.exitCode !== 0) {
    await vm.stop()
    throw new Error(setup.stderr || setup.stdout || 'Lab setup failed')
  }
  const nproc = await vm.exec('nproc', [], { user: 'root' })
  const guestCpus = Number.parseInt(nproc.stdout.trim(), 10)
  if (Number.isFinite(guestCpus) && guestCpus > 0) publish({ vcpus: guestCpus })

  const readUsage = async () => {
    try {
      const usage = await vm.exec('sh', ['-c', GUEST_USAGE_SCRIPT], { user: 'root' })
      const parsed = parseGuestUsage(usage.stdout)
      if (parsed.memoryFreeMiB != null) publish(parsed)
    } catch {
      /* the kernel is shutting down */
    }
  }
  await readUsage()
  const usageTimer = window.setInterval(() => void readUsage(), 5000)

  report('Starting shell…')
  const shell = await vm.spawn('zsh', ['-i'], {
    user: 'root',
    cwd,
    cols: term.cols,
    rows: term.rows,
  })

  const onData = term.onData((data) => {
    void shell.write(data)
  })
  void pumpOutput(shell.output, (chunk) => term.write(chunk))

  const onResize = () => {
    try {
      fit.fit()
      shell.resize(term.cols, term.rows)
    } catch {
      /* container may be hidden during layout */
    }
  }
  window.addEventListener('resize', onResize)
  const ro = new ResizeObserver(onResize)
  ro.observe(container)
  term.focus()
  container.dataset.shellBackend = 'unkernel'
  container.dataset.shellBootstrapped = 'true'

  return () => {
    window.clearInterval(usageTimer)
    window.removeEventListener('resize', onResize)
    ro.disconnect()
    onData.dispose()
    term.dispose()
    void shell.close()
    void afterDiskTurn(async () => {
      try {
        await vm.sync()
      } catch {
        /* the disk may already be closed */
      }
      await vm.stop()
    })
  }
}
