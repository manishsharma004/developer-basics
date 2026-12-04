import { useRef } from 'react'
import { LabMachineSpec } from './LabMachineSpec.tsx'
import { ShellRuntimeBanner } from './ShellRuntimeBanner.tsx'
import { useLabBoot } from '../lib/useLabBoot.ts'
import { useShellRuntime } from '../lib/useShellRuntime.ts'

export function LinuxTerminal({
  cwd,
  hint,
}: {
  cwd: string
  hint?: string
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const lab = useLabBoot()
  const { phase, backend, message, error, machine } = useShellRuntime(hostRef, cwd, lab.applied)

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
      {hint ? <p className="panel-hint">{hint}</p> : null}
      <ShellRuntimeBanner phase={phase} backend={backend} message={message} error={error} onRetry={lab.boot} />
      <div
        ref={hostRef}
        className={`wasmer-terminal${phase === 'ready' ? '' : ' wasmer-terminal--booting'}`}
        data-shell-backend={phase === 'ready' ? (backend ?? 'unkernel') : 'unkernel'}
        aria-hidden={phase !== 'ready'}
      />
    </div>
  )
}
