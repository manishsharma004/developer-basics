import type { ReactNode } from 'react'
import { useRef } from 'react'
import { LabMachineSpec } from '../../../components/LabMachineSpec.tsx'
import { ShellRuntimeBanner } from '../../../components/ShellRuntimeBanner.tsx'
import { useLabBoot } from '../../../lib/useLabBoot.ts'
import { useShellRuntime } from '../../../lib/useShellRuntime.ts'
import { DockerCliSim } from './DockerCliSim.tsx'

export function ShellTerminal({ fallback }: { fallback?: ReactNode }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const lab = useLabBoot()
  const { phase, backend, message, error, machine } = useShellRuntime(hostRef, undefined, lab.applied)

  const showFallback = phase !== 'ready'

  return (
    <div className="wasmer-shell container-shell-terminal">
      <LabMachineSpec
        machine={machine}
        draft={lab.draft}
        dirty={lab.dirty}
        booting={phase === 'loading'}
        onDraft={lab.setDraft}
        onBoot={lab.boot}
        onReset={lab.resetStorage}
      />
      <ShellRuntimeBanner phase={phase} backend={backend} message={message} error={error} onRetry={lab.boot} />
      <div
        ref={hostRef}
        className={`wasmer-terminal${phase === 'ready' ? '' : ' wasmer-terminal--booting'}`}
        data-shell-backend={phase === 'ready' ? (backend ?? 'unkernel') : 'unkernel'}
        aria-hidden={phase !== 'ready'}
      />
      {showFallback && (
        <div className="wasmer-fallback">
          <p className="panel-hint runtime-fallback-label">
            {phase === 'loading'
              ? 'Built-in simulator available while Linux boots:'
              : 'Built-in simulator:'}
          </p>
          {fallback ?? <DockerCliSim />}
        </div>
      )}
    </div>
  )
}

/** @deprecated Use ShellTerminal */
export const WasmerShell = ShellTerminal
