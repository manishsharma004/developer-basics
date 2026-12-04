import { useEffect, useState } from 'react'
import {
  labBootKey,
  loadLabBoot,
  saveLabBoot,
  sanitizeLabBoot,
  type LabBootConfig,
} from './labMachine.ts'
import { requestLabDiskWipe } from './unkernelShell.ts'

export function useLabBoot() {
  const [applied, setApplied] = useState<LabBootConfig>(loadLabBoot)
  const [draft, setDraft] = useState<LabBootConfig>(applied)

  useEffect(() => {
    const clean = sanitizeLabBoot(applied)
    if (labBootKey(clean) === labBootKey(applied)) return
    saveLabBoot(clean)
    setDraft(clean)
    setApplied(clean)
  }, [applied])

  const boot = () => {
    const next = sanitizeLabBoot(draft)
    saveLabBoot(next)
    setDraft(next)
    setApplied(next)
  }

  const resetStorage = () => {
    const next = sanitizeLabBoot(draft)
    const ok = window.confirm(
      `Delete the browser copy of the ${next.diskGiB} GB disk and boot empty? Packages and files in /data on this size are removed.`,
    )
    if (!ok) return
    requestLabDiskWipe()
    saveLabBoot(next)
    setDraft(next)
    setApplied({ ...next })
  }

  return {
    applied,
    draft,
    setDraft,
    boot,
    resetStorage,
    dirty: labBootKey(draft) !== labBootKey(applied),
  }
}
