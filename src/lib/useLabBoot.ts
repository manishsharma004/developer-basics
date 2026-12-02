import { useState } from 'react'
import {
  labBootKey,
  loadLabBoot,
  saveLabBoot,
  sanitizeLabBoot,
  type LabBootConfig,
} from './labMachine.ts'

export function useLabBoot() {
  const [applied, setApplied] = useState<LabBootConfig>(loadLabBoot)
  const [draft, setDraft] = useState<LabBootConfig>(applied)

  const boot = () => {
    const next = sanitizeLabBoot(draft)
    saveLabBoot(next)
    setDraft(next)
    setApplied(next)
  }

  return {
    applied,
    draft,
    setDraft,
    boot,
    dirty: labBootKey(draft) !== labBootKey(applied),
  }
}
