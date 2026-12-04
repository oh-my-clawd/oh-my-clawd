import type { DrawingHold } from './draw/role-art.ts'
import { profile } from './default/profile.ts'

/** An optional role profile that a pack may add. Without one, the stub exports none, so it is undefined and every chat draws as the public mod does. */
export type ExtraProfile = { id: string; label: string; owns: (role: string) => boolean; frames: Record<string, readonly DrawingHold[]>; moveFor: (action: string) => string | undefined }
export const extraProfile: ExtraProfile | undefined = profile as ExtraProfile | undefined

/** The profile's drawings for a look and an action, when the profile is present and owns that look. */
export const profileMove = (look: string | undefined, action: string | undefined): readonly DrawingHold[] | undefined => {
  const key = extraProfile !== undefined && look === extraProfile.id && action !== undefined ? extraProfile.moveFor(action) : undefined
  return key === undefined ? undefined : extraProfile!.frames[key]
}
