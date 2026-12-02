export type ShellBackend = 'unkernel'

export type ShellLoadPhase = 'idle' | 'loading' | 'ready' | 'error' | 'unsupported'

export type ShellRuntimeInfo = {
  backend: ShellBackend | null
  phase: ShellLoadPhase
  message: string
}

export const UNKERNEL_LOAD_TIMEOUT_MS = 180_000

export const SHELL_BACKEND_LABEL = {
  short: 'Linux',
  title: 'unkernel',
  blurb: 'Alpine Linux with Podman, running a real kernel compiled to WebAssembly.',
}
