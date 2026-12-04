import { getCrossOriginIsolated } from '../lib/crossOriginIsolation.ts'
import { bootCpuCount } from '../lib/unkernelShell.ts'
import {
  DISK_OPTIONS,
  LAB_LIB_OPTIONS,
  RAM_OPTIONS,
  VCPU_OPTIONS,
  diskUsedGiB,
  formatUsageRatio,
  memoryUsedMiB,
  type LabBootConfig,
  type LabLibId,
  type LabMachineView,
} from '../lib/labMachine.ts'

export function LabMachineSpec({
  machine,
  draft,
  dirty,
  booting,
  onDraft,
  onBoot,
  onReset,
}: {
  machine: LabMachineView
  draft: LabBootConfig
  dirty: boolean
  booting: boolean
  onDraft: (next: LabBootConfig) => void
  onBoot: () => void
  onReset: () => void
}) {
  const isolated = machine.booted ? machine.isolated : getCrossOriginIsolated()
  const cpuCap = bootCpuCount(4)
  const items = [
    ['Distro', `${machine.distro} ${machine.arch}`],
    ['vCPU', String(machine.vcpus)],
    [
      'RAM',
      formatUsageRatio(memoryUsedMiB(machine.memoryMiB, machine.memoryFreeMiB), machine.memoryMiB, 'MB'),
    ],
    ['Disk', formatUsageRatio(diskUsedGiB(machine.diskBrowserBytes), machine.diskGiB, 'GB')],
    ['Memory mode', isolated ? 'shared' : 'messages'],
  ]

  const setLib = (id: LabLibId, checked: boolean) => {
    onDraft({ ...draft, libs: { ...draft.libs, [id]: checked } })
  }

  return (
    <div className="lab-boot">
      <div className="lab-boot__row">
        <label className="lab-boot__field">
          vCPU
          <select
            value={Math.min(draft.vcpus, cpuCap)}
            onChange={(event) => onDraft({ ...draft, vcpus: Number(event.target.value) })}
          >
            {VCPU_OPTIONS.map((cpus) => (
              <option key={cpus} value={cpus} disabled={cpus > cpuCap}>
                {cpus}
              </option>
            ))}
          </select>
        </label>
        <label className="lab-boot__field">
          RAM
          <select
            value={draft.memoryMiB}
            onChange={(event) => onDraft({ ...draft, memoryMiB: Number(event.target.value) })}
          >
            {RAM_OPTIONS.map((mb) => (
              <option key={mb} value={mb}>
                {mb} MB
              </option>
            ))}
          </select>
        </label>
        <label className="lab-boot__field">
          Disk
          <select
            value={draft.diskGiB}
            onChange={(event) => onDraft({ ...draft, diskGiB: Number(event.target.value) })}
          >
            {DISK_OPTIONS.map((gb) => (
              <option key={gb} value={gb}>
                {gb} GB
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn--sm" disabled={booting} onClick={onBoot}>
          {booting ? 'Booting…' : dirty ? 'Boot with these settings' : 'Reboot'}
        </button>
        <button type="button" className="btn btn--sm btn--ghost" disabled={booting} onClick={onReset}>
          Reset storage
        </button>
      </div>
      <div className="lab-boot__libs" role="group" aria-label="Optional packages">
        {LAB_LIB_OPTIONS.map((option) => (
          <label key={option.id} className="lab-boot__lib">
            <input
              type="checkbox"
              checked={draft.libs[option.id]}
              onChange={(event) => setLib(option.id, event.target.checked)}
            />
            {option.label}
          </label>
        ))}
      </div>
      <p className="lab-boot__note">
        The shell installs git, zsh, tree, and fastfetch. vim, Python, Podman, Node, Bun, and the
        databases stay off until checked. The disk starts at 8 GB; a different size starts an empty
        volume. Files in /data stay on this disk. Reset storage deletes the browser copy of the
        selected size. The disk figure is that browser copy.
        {draft.libs.postgres ? ' PostgreSQL: pg-start, then psql -U postgres.' : ''}
        {draft.libs.valkey ? ' Valkey: valkey-start, then valkey-cli.' : ''}
        {cpuCap === 1 ? ' This page can start one vCPU. Localhost and HTTPS can start more.' : ''}
        {' '}
        curl and docker pull reach the internet through a proxy, which can see each host name.
      </p>
      <dl className="lab-machine" aria-label="Linux machine now running">
        {items.map(([label, value]) => (
          <div key={label} className="lab-machine__item">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
