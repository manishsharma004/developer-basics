import { useEffect, useRef, useState, type RefObject } from 'react'
import { requestedLabMachine, type LabBootConfig, type LabMachineView } from './labMachine.ts'
import { UNKERNEL_LOAD_TIMEOUT_MS, type ShellBackend, type ShellLoadPhase } from './shellRuntime.ts'
import { onUnkernelProgress, runUnkernelTerminal } from './unkernelShell.ts'

export interface UseShellRuntimeResult {
  phase: ShellLoadPhase
  backend: ShellBackend | null
  message: string
  error: string | null
  machine: LabMachineView
}

export function useShellRuntime(
  hostRef: RefObject<HTMLElement | null>,
  cwd: string | undefined,
  config: LabBootConfig,
): UseShellRuntimeResult {
  const [phase, setPhase] = useState<ShellLoadPhase>('loading')
  const [backend, setBackend] = useState<ShellBackend | null>(null)
  const [message, setMessage] = useState('Checking shell runtime…')
  const [error, setError] = useState<string | null>(null)
  const [machine, setMachine] = useState<LabMachineView>(() => requestedLabMachine(config))
  const cleanupRef = useRef<(() => void) | undefined>(undefined)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    const unsubscribe = onUnkernelProgress((msg) => {
      if (mounted.current) setMessage(msg)
    })
    let cancelled = false
    let timer = 0
    setMachine(requestedLabMachine(config))

    void (async () => {
      setPhase('loading')
      setError(null)
      setMessage('Loading Linux…')

      const host = hostRef.current
      if (!host) {
        setPhase('error')
        setError('Terminal mount failed.')
        return
      }

      try {
        await Promise.race([
          (async () => {
            const cleanup = await runUnkernelTerminal(
              host,
              (msg) => mounted.current && setMessage(msg),
              cwd,
              (next) => mounted.current && setMachine(next),
              config,
            )
            cleanupRef.current = cleanup
            if (!cancelled && mounted.current) {
              setBackend('unkernel')
              setPhase('ready')
              setMessage('Linux shell ready.')
            }
          })(),
          new Promise<never>((_, reject) => {
            timer = window.setTimeout(
              () => reject(new Error(`Linux timed out after ${Math.round(UNKERNEL_LOAD_TIMEOUT_MS / 1000)}s`)),
              UNKERNEL_LOAD_TIMEOUT_MS,
            )
          }),
        ])
      } catch (e) {
        cleanupRef.current?.()
        cleanupRef.current = undefined
        if (!cancelled && mounted.current) {
          setPhase('error')
          setError(e instanceof Error ? e.message : String(e))
        }
      } finally {
        window.clearTimeout(timer)
      }
    })()

    return () => {
      cancelled = true
      mounted.current = false
      window.clearTimeout(timer)
      cleanupRef.current?.()
      cleanupRef.current = undefined
      unsubscribe()
    }
  }, [config, cwd, hostRef])

  return { phase, backend, message, error, machine }
}
